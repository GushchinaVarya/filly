import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Logo } from '@/components/logo';
import { palette } from '@/lib/theme';

// Шапка приложения: логотип, аватар (из любого места ведёт к «моим
// проектам») и шестерёнка настроек.
export function AppHeader({ username }: { username: string | null }) {
  return (
    <View style={styles.header}>
      <Pressable onPress={() => router.push('/projects')} hitSlop={8}>
        <Logo scale={0.6} />
      </Pressable>
      <View style={styles.right}>
        <Pressable
          onPress={() => router.push('/projects')}
          style={styles.avatar}
          accessibilityRole="button"
          accessibilityLabel="Your projects"
        >
          <Text style={styles.avatarLetter}>
            {(username?.[0] ?? '?').toUpperCase()}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => router.push('/settings')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Settings"
        >
          <Ionicons name="settings-outline" size={24} color={palette.grey700} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EDEDED',
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: palette.blue100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    color: palette.blue500,
    fontSize: 16,
    fontWeight: '600',
  },
});
