import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { addNotificationTapListener } from '@/lib/notifications';

export default function RootLayout() {
  // Нажатие на напоминание открывает проект (и сразу камеру нужной отсечки);
  // приглашение ведёт в список проектов — там карточка Accept / Decline.
  useEffect(() => {
    return addNotificationTapListener(({ projectId, slotIndex, invite, photoSlot, photoUser }) => {
      if (invite || !projectId) {
        router.push('/projects');
        return;
      }
      router.push({
        pathname: '/project/[id]',
        params: {
          id: projectId,
          ...(slotIndex !== undefined ? { shot: String(slotIndex) } : {}),
          // реакция или комментарий — сразу открываем то фото
          ...(photoSlot !== undefined && photoUser
            ? { photo: `${photoSlot}:${photoUser}` }
            : {}),
        },
      });
    });
  }, []);

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: '#ffffff' },
        }}
      />
    </>
  );
}
