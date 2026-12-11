import * as Notifications from 'expo-notifications';
import {
  AndroidImportance,
  IosAuthorizationStatus,
  SchedulableTriggerInputTypes,
} from 'expo-notifications';
import { Platform } from 'react-native';

import { Project, slotDateTime, takeInvites } from '@/lib/projects';

// ЛОКАЛЬНЫЕ уведомления: планируются на этом телефоне для вошедшего
// пользователя. Push на телефоны других участников появится с сервером.

// Показывать напоминание, даже если приложение открыто.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const CHANNEL_ID = 'photo-reminders';

async function ensurePermission(): Promise<boolean> {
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

// Вызывает handler при нажатии на напоминание — и для уведомления, с
// которого приложение было открыто. Возвращает функцию отписки.
export function addNotificationTapListener(
  handler: (projectId: string, slotIndex?: number) => void
): () => void {
  const open = (response: Notifications.NotificationResponse | null) => {
    const data = response?.notification.request.content.data as
      | { projectId?: string; slotIndex?: number }
      | undefined;
    if (data?.projectId) handler(data.projectId, data.slotIndex);
  };
  Notifications.getLastNotificationResponseAsync()
    .then(open)
    .catch(() => {});
  const sub = Notifications.addNotificationResponseReceivedListener(open);
  return () => sub.remove();
}

// Доставляет пользователю накопившиеся приглашения в проекты: push на чужие
// телефоны пока нет, поэтому уведомление приходит при входе в аккаунт на этом
// телефоне. Нажатие открывает страницу проекта.
export async function notifyInvites(username: string): Promise<void> {
  try {
    const allowed = await ensurePermission();
    if (!allowed) return;
    const invites = await takeInvites(username);
    for (const invite of invites) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'filly',
          body: `${invite.from} invites you to create a video together — “${invite.projectName}”`,
          data: { projectId: invite.projectId },
        },
        // null — показать сразу; на Android мгновенный триггер несёт канал.
        trigger: Platform.OS === 'android' ? { channelId: CHANNEL_ID } : null,
      });
    }
  } catch {
    // уведомления не критичны
  }
}

// Отменяет все запланированные напоминания проекта (например, при удалении).
export async function cancelProjectReminders(projectId: string): Promise<void> {
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter(
          (n) =>
            (n.content.data as { projectId?: string } | null)?.projectId ===
            projectId
        )
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier))
    );
  } catch {
    // уведомления не критичны
  }
}

// Пересоздаёт напоминания проекта для пользователя: по одному на каждую
// будущую отсечку дня съёмки, которую он ещё не заполнил. Снятые и прошедшие
// отсечки не напоминаются; заполнил слот — напоминание отменяется.
export async function syncProjectReminders(
  project: Project,
  username: string
): Promise<void> {
  try {
    const allowed = await ensurePermission();
    if (!allowed) return;

    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter(
          (n) =>
            (n.content.data as { projectId?: string } | null)?.projectId ===
            project.id
        )
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier))
    );

    // Работает и для my day, и для countdown: slotDateTime знает момент
    // каждой отсечки (у старых countdown-демо без события он null).
    const now = new Date();
    for (let i = 0; i < project.slots.length; i++) {
      const slot = project.slots[i];
      if (slot.takes[username]) continue;
      const date = slotDateTime(project, i);
      if (!date || date <= now) continue;
      await Notifications.scheduleNotificationAsync({
        content: {
          title: project.name,
          body: `Time to take a photo! (${slot.label})`,
          data: { projectId: project.id, slotIndex: i },
        },
        trigger: {
          type: SchedulableTriggerInputTypes.DATE,
          date,
          channelId: Platform.OS === 'android' ? CHANNEL_ID : undefined,
        },
      });
    }
  } catch {
    // уведомления не критичны: без разрешения или на вебе просто молчим
  }
}
