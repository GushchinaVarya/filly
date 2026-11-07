import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { PrimaryButton } from '@/components/auth-ui';
import { getProfile, getSession, logOut } from '@/lib/auth';
import { colors, palette } from '@/lib/theme';

export default function SettingsScreen() {
  const [username, setUsername] = useState<string | null>(null);
  const [email, setEmail] = useState<string>('');

  useFocusEffect(
    useCallback(() => {
      let active = true;
      getSession().then((user) => {
        if (!user) {
          router.replace('/');
          return;
        }
        if (active) setUsername(user);
        getProfile(user).then((profile) => {
          if (active && profile) setEmail(profile.email);
        });
      });
      return () => {
        active = false;
      };
    }, [])
  );

  async function handleLogOut() {
    await logOut();
    router.replace('/');
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <AppHeader username={username} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Settings</Text>

        <View style={styles.profileCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarLetter}>
              {(username?.[0] ?? '?').toUpperCase()}
            </Text>
          </View>
          <View style={styles.profileInfo}>
            <Text style={styles.username}>{username ?? ''}</Text>
            <Text style={styles.email}>{email || 'No email on file'}</Text>
          </View>
        </View>

        <PrimaryButton title="Log out" enabled onPress={handleLogOut} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 40,
  },
  title: {
    fontSize: 30,
    fontWeight: '700',
    color: colors.text,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 24,
    backgroundColor: palette.grey50,
    borderRadius: 16,
    padding: 16,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: palette.blue100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    color: palette.blue500,
    fontSize: 22,
    fontWeight: '600',
  },
  profileInfo: {
    flex: 1,
  },
  username: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
  },
  email: {
    marginTop: 2,
    fontSize: 14,
    color: colors.textMuted,
  },
});
