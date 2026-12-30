import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, IosAuthorizationStatus } from 'expo-notifications';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

// Push-уведомления между участниками: Expo-push-токен телефона хранится в
// profiles.push_token, а телефон отправителя шлёт сообщение напрямую в
// Expo Push API (серверного кода у проекта нет). Если сети нет или у
// получателя нет токена, push просто не уходит — приглашения и ответы всё
// равно видны в приложении, а недоставленные приглашения добираются
// локальным уведомлением при следующем входе (см. notifyInvites).

export const CHANNEL_ID = 'photo-reminders';

export async function ensurePermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Photo reminders',
      importance: AndroidImportance.MAX,
    });
  }
  const current = await Notifications.getPermissionsAsync();
  if (
    current.granted ||
    current.ios?.status === IosAuthorizationStatus.PROVISIONAL
  ) {
    return true;
  }
  const requested = await Notifications.requestPermissionsAsync();
  return (
    requested.granted ||
    requested.ios?.status === IosAuthorizationStatus.PROVISIONAL
  );
}

// Токен, который уже записан в профиль в этой сессии, — чтобы не дёргать
// сеть при каждом возврате на экран проектов.
let savedToken: string | null = null;

// Привязывает push-токен этого телефона к профилю вошедшего пользователя.
// Безопасно вызывать часто; молча выходит на симуляторе и без разрешения.
export async function registerPushToken(): Promise<void> {
  try {
    if (!Device.isDevice) return; // эмулятор/симулятор без push
    if (savedToken) return; // уже привязан в этой сессии
    const allowed = await ensurePermission();
    if (!allowed) return;
    const projectId: string | undefined =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId;
    if (!projectId) return;
    const token = (await Notifications.getExpoPushTokenAsync({ projectId }))
      .data;
    if (!token || token === savedToken) return;
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user.id;
    if (!uid) return;
    const { error } = await supabase
      .from('profiles')
      .update({ push_token: token })
      .eq('id', uid);
    if (!error) savedToken = token;
  } catch {
    // push — бонус: без него работают локальные уведомления при входе
  }
}

// При выходе из аккаунта токен отвязывается, чтобы push не приходил
// на телефон пользователю, который вышел.
export async function clearPushToken(): Promise<void> {
  try {
    savedToken = null;
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user.id;
    if (!uid) return;
    await supabase.from('profiles').update({ push_token: null }).eq('id', uid);
  } catch {
    // не критично
  }
}

export type PushMessage = {
  title: string;
  body: string;
  data?: Record<string, unknown>;
};

// Шлёт push пользователям по username. Возвращает id профилей, на чьи
// телефоны сообщение ушло; без токена или сети — пустой список, без ошибок.
export async function sendPushToUsernames(
  usernames: string[],
  message: PushMessage
): Promise<string[]> {
  if (usernames.length === 0) return [];
  try {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, push_token')
      .in('username', usernames);
    const targets = (profiles ?? []).filter((p) => p.push_token);
    if (targets.length === 0) return [];
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(
        targets.map((t) => ({
          to: t.push_token,
          title: message.title,
          body: message.body,
          data: message.data ?? {},
          sound: 'default',
          channelId: CHANNEL_ID,
        }))
      ),
    });
    if (!res.ok) return [];
    return targets.map((t) => t.id as string);
  } catch {
    return [];
  }
}
