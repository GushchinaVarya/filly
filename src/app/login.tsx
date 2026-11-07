import { router } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  colors,
  ErrorText,
  FieldLabel,
  FooterLink,
  FormInput,
  PasswordInput,
  PrimaryButton,
  RememberMe,
  TextLink,
} from '@/components/auth-ui';
import { logIn, saveSession } from '@/lib/auth';

export default function LoginScreen() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const canSubmit = username.trim().length > 0 && password.length > 0 && !busy;

  async function handleLogin() {
    setBusy(true);
    setError('');
    const result = await logIn(username, password);
    if (result.ok) {
      if (remember) await saveSession(result.username);
      router.replace('/projects');
    } else {
      setError(result.error);
    }
    setBusy(false);
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.form}>
        <Text style={styles.title}>Welcome</Text>

        <FieldLabel>Username</FieldLabel>
        <FormInput
          value={username}
          onChangeText={(t) => {
            setUsername(t);
            if (error) setError('');
          }}
          placeholder="Username"
          hasError={!!error}
        />

        <FieldLabel>Password</FieldLabel>
        <PasswordInput
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            if (error) setError('');
          }}
          hasError={!!error}
        />

        <TextLink
          title="Forgot password?"
          align="right"
          onPress={() => router.push('/forgot-password')}
        />

        <RememberMe value={remember} onToggle={() => setRemember(!remember)} />

        <PrimaryButton title="Log in" enabled={canSubmit} onPress={handleLogin} />

        <FooterLink
          prompt="Don't have an account?"
          action="Sign up"
          onPress={() => router.replace('/signup')}
        />
        <ErrorText>{error}</ErrorText>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
  },
  form: {
    paddingHorizontal: 28,
  },
  title: {
    fontSize: 26,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 10,
  },
});
