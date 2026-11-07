import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { addNotificationTapListener } from '@/lib/notifications';

export default function RootLayout() {
  // Нажатие на напоминание открывает проект и сразу камеру нужной отсечки.
  useEffect(() => {
    return addNotificationTapListener((projectId, slotIndex) => {
      router.push({
        pathname: '/project/[id]',
        params: {
          id: projectId,
          ...(slotIndex !== undefined ? { shot: String(slotIndex) } : {}),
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
