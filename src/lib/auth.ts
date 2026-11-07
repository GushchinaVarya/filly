import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

// ВРЕМЕННАЯ реализация: пользователи хранятся локально на телефоне.
// Когда подключим сервер (Supabase), этот модуль заменится на сетевые
// запросы, а экраны останутся без изменений. Сброс пароля сейчас тоже
// имитация: письмо не отправляется, новый пароль задаётся прямо в приложении.

const USERS_KEY = 'filly_users';
const SESSION_KEY = 'filly_session';

type StoredUser = { password: string; email: string };
type Users = Record<string, StoredUser>; // username -> данные

let currentUser: string | null = null;

async function getUsers(): Promise<Users> {
  try {
    const raw = await AsyncStorage.getItem(USERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string | StoredUser>;
    // Старый формат хранил username -> password строкой; переводим в новый.
    const users: Users = {};
    for (const [name, value] of Object.entries(parsed)) {
      users[name] = typeof value === 'string' ? { password: value, email: '' } : value;
    }
    return users;
  } catch {
    return {};
  }
}

async function saveUsers(users: Users): Promise<void> {
  await AsyncStorage.setItem(USERS_KEY, JSON.stringify(users));
}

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
  const users = await getUsers();
  const nameTaken = Object.keys(users).some((u) => u.toLowerCase() === name.toLowerCase());
  if (nameTaken) return { ok: false, error: 'This username is already taken' };
  const emailTaken = Object.values(users).some((u) => u.email === mail);
  if (emailTaken) return { ok: false, error: 'An account with this email already exists' };
  users[name] = { password, email: mail };
  await saveUsers(users);
  currentUser = name;
  return { ok: true, username: name };
}

// Войти можно по username или по email — что введено, то и ищем.
export async function logIn(login: string, password: string): Promise<AuthResult> {
  const query = login.trim().toLowerCase();
  const users = await getUsers();
  const match = Object.entries(users).find(
    ([u, data]) => u.toLowerCase() === query || data.email === query
  );
  if (!match || match[1].password !== password) {
    return { ok: false, error: 'Wrong username or password' };
  }
  currentUser = match[0];
  return { ok: true, username: match[0] };
}

export async function emailExists(email: string): Promise<boolean> {
  const mail = email.trim().toLowerCase();
  const users = await getUsers();
  return Object.values(users).some((u) => u.email === mail);
}

export async function resetPassword(
  email: string,
  newPassword: string
): Promise<AuthResult> {
  const mail = email.trim().toLowerCase();
  const users = await getUsers();
  const match = Object.entries(users).find(([, data]) => data.email === mail);
  if (!match) return { ok: false, error: 'No account found with this email' };
  users[match[0]].password = newPassword;
  await saveUsers(users);
  return { ok: true, username: match[0] };
}

// Поиск по зарегистрированным пользователям (для добавления со-авторов).
export async function searchUsernames(
  query: string,
  exclude: string[]
): Promise<string[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const users = await getUsers();
  const excluded = exclude.map((e) => e.toLowerCase());
  return Object.keys(users)
    .filter(
      (u) => u.toLowerCase().includes(q) && !excluded.includes(u.toLowerCase())
    )
    .slice(0, 6);
}

export async function getProfile(
  username: string
): Promise<{ username: string; email: string } | null> {
  const users = await getUsers();
  const entry = Object.entries(users).find(
    ([u]) => u.toLowerCase() === username.toLowerCase()
  );
  return entry ? { username: entry[0], email: entry[1].email } : null;
}

export async function saveSession(username: string): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, username);
}

export async function getSession(): Promise<string | null> {
  if (currentUser) return currentUser;
  try {
    const stored = await SecureStore.getItemAsync(SESSION_KEY);
    if (stored) currentUser = stored;
    return stored;
  } catch {
    return null;
  }
}

export async function logOut(): Promise<void> {
  currentUser = null;
  await SecureStore.deleteItemAsync(SESSION_KEY);
}
