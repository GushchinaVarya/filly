import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Logo } from '@/components/logo';
import { getSession } from '@/lib/auth';
import { colors } from '@/lib/theme';

export default function StartScreen() {
  // Если пользователь уже входил с галочкой "Remember me" —
  // сразу переходим к проектам, минуя авторизацию.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      getSession().then((user) => {
        if (active && user) router.replace('/projects');
      });
      return () => {
        active = false;
      };
    }, [])
  );

  return (
    <View style={styles.container}>
      <Logo scale={1.6} />

      <View style={styles.buttons}>
        <Pressable
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: pressed ? colors.buttonPressed : colors.buttonActive },
          ]}
          onPress={() => router.push('/login')}
        >
          <Text style={styles.buttonText}>Log in</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: pressed ? colors.buttonPressed : colors.buttonActive },
          ]}
          onPress={() => router.push('/signup')}
        >
          <Text style={styles.buttonText}>Sign up</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 36,
  },
  buttons: {
    alignSelf: 'stretch',
    marginTop: 56,
    gap: 14,
  },
  button: {
    borderRadius: 8,
    paddingVertical: 13,
    alignItems: 'center',
  },
  buttonText: {
    color: colors.buttonText,
    fontSize: 16,
    fontWeight: '500',
  },
});
