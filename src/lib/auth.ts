import AsyncStorage from '@react-native-async-storage/async-storage';

import { clearPushToken } from '@/lib/push';
import { supabase } from '@/lib/supabase';

// Авторизация через Supabase Auth. Профиль (username) создаётся на сервере
// триггером при регистрации. Интерфейс модуля сохранён — экраны не меняются.

// «Remember me»: сессию Supabase храним всегда, но без этого флага при
// холодном старте выходим из аккаунта — как вела себя локальная версия.
const REMEMBER_KEY = 'filly_remember';

let currentUsername: string | null = null;

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export type AuthResult =
  | { ok: true; username: string }
  | { ok: false; error: string };

export async function signUp(
  email: string,
  username: string,
  password: string
): Promise<AuthResult> {
  const name = username.trim();
  const mail = email.trim().toLowerCase();
  if (!isValidEmail(mail)) return { ok: false, error: 'Enter a valid email address' };
  if (!name) return { ok: false, error: 'Username cannot be empty' };
  if (name.includes('@')) {
    return { ok: false, error: 'Username cannot contain "@" — pick a name, not an email' };
  }

  try {
    const { data: taken, error: rpcError } = await supabase.rpc('username_taken', {
      name_input: name,
    });
    if (rpcError) return { ok: false, error: `Server error: ${rpcError.message}` };
    if (taken) return { ok: false, error: 'This username is already taken' };

    const { data, error } = await supabase.auth.signUp({
      email: mail,
      password,
      options: { data: { username: name } },
    });
    if (error) {
      if (/already registered/i.test(error.message)) {
        return { ok: false, error: 'An account with this email already exists' };
      }
      return { ok: false, error: error.message };
    }
    if (!data.session) {
      // Включено подтверждение почты — в проекте Filly оно должно быть
      // выключено, но на всякий случай подсказываем, что делать.
      return {
        ok: false,
        error: 'Check your inbox to confirm your email, then log in.',
      };
    }
    currentUsername = name;
    return { ok: true, username: name };
  } catch {
    return { ok: false, error: 'Network error. Please try again.' };
  }
}

// Войти можно по username или по email — что введено, то и ищем.
// «Wrong username or password» возвращаем только когда это действительно так;
// ошибки сервера и конфигурации показываем как есть, чтобы их было видно.
export async function logIn(login: string, password: string): Promise<AuthResult> {
  const query = login.trim();
  try {
    const { data: email, error: rpcError } = await supabase.rpc('email_for_login', {
      login_input: query,
    });
    if (rpcError) return { ok: false, error: `Server error: ${rpcError.message}` };
    if (!email) return { ok: false, error: 'Wrong username or password' };

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) {
      if (error.code === 'invalid_credentials') {
        return { ok: false, error: 'Wrong username or password' };
      }
      if (error.code === 'email_not_confirmed') {
        return { ok: false, error: 'Confirm your email first — check your inbox.' };
      }
      return { ok: false, error: error.message };
    }
    if (!data.user) return { ok: false, error: 'Wrong username or password' };

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('username')
      .eq('id', data.user.id)
      .single();
    if (profileError || !profile) {
      return {
        ok: false,
        error: `Couldn't load your profile: ${profileError?.message ?? 'profile not found'}`,
      };
    }

    currentUsername = profile.username;
    return { ok: true, username: profile.username };
  } catch {
    return { ok: false, error: 'Network error. Please try again.' };
  }
}

export async function emailExists(email: string): Promise<boolean> {
  const mail = email.trim().toLowerCase();
  const { data } = await supabase.rpc('email_exists', { mail_input: mail });
  return !!data;
}

// Шаг 1 сброса пароля: Supabase шлёт письмо с 6-значным кодом.
// Метод намеренно не сообщает, существует ли такая почта.
export async function requestPasswordReset(email: string): Promise<AuthResult> {
  const mail = email.trim().toLowerCase();
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(mail);
    if (error) return { ok: false, error: error.message };
    return { ok: true, username: '' };
  } catch {
    return { ok: false, error: 'Network error. Please try again.' };
  }
}

// Шаг 2: проверяем код из письма и задаём новый пароль.
export async function confirmPasswordReset(
  email: string,
  code: string,
  newPassword: string
): Promise<AuthResult> {
  const mail = email.trim().toLowerCase();
  try {
    const { error: otpError } = await supabase.auth.verifyOtp({
      email: mail,
      token: code.trim(),
      type: 'recovery',
    });
    if (otpError) {
      return { ok: false, error: 'Wrong or expired code. Please try again.' };
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) return { ok: false, error: error.message };
    return { ok: true, username: '' };
  } catch {
    return { ok: false, error: 'Network error. Please try again.' };
  }
}

// Поиск по зарегистрированным пользователям (для добавления со-авторов).
export async function searchUsernames(
  query: string,
  exclude: string[]
): Promise<string[]> {
  const q = query.trim();
  if (!q) return [];
  const escaped = q.replace(/[%_\\]/g, '\\$&');
  const { data } = await supabase
    .from('profiles')
    .select('username')
    .ilike('username', `%${escaped}%`)
    .limit(20);
  if (!data) return [];
  const excluded = exclude.map((e) => e.toLowerCase());
  return data
    .map((row) => row.username as string)
    .filter((u) => !excluded.includes(u.toLowerCase()))
    .slice(0, 6);
}

export async function getProfile(
  username: string
): Promise<{ username: string; email: string } | null> {
  const { data } = await supabase
    .from('profiles')
    .select('username, email')
    .eq('username', username)
    .maybeSingle();
  return data ?? null;
}

export async function saveSession(_username: string): Promise<void> {
  await AsyncStorage.setItem(REMEMBER_KEY, '1');
}

export async function getSession(): Promise<string | null> {
  if (currentUsername) return currentUsername;
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return null;
    // Сессия пережила перезапуск, но «Remember me» не включали — выходим.
    const remember = await AsyncStorage.getItem(REMEMBER_KEY);
    if (!remember) {
      await supabase.auth.signOut();
      return null;
    }
    const { data: profile } = await supabase
      .from('profiles')
      .select('username')
      .eq('id', data.session.user.id)
      .single();
    if (!profile) return null;
    currentUsername = profile.username;
    return currentUsername;
  } catch {
    return null;
  }
}

// id текущего пользователя в Supabase (для модуля проектов).
export async function getUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export async function logOut(): Promise<void> {
  currentUsername = null;
  // Отвязываем push-токен, пока сессия ещё действует.
  await clearPushToken();
  await AsyncStorage.removeItem(REMEMBER_KEY);
  await supabase.auth.signOut();
}
