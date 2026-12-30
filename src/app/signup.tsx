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
} from '@/components/auth-ui';
import { saveSession, signUp } from '@/lib/auth';

export default function SignupScreen() {
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const canSubmit =
    email.trim().length > 0 &&
    username.trim().length > 0 &&
    password.length > 0 &&
    !busy;

  async function handleCreate() {
    setBusy(true);
    setError('');
    const result = await signUp(email, username, password);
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
        <Text style={styles.title}>Create profile</Text>

        <FieldLabel>Email</FieldLabel>
        <FormInput
          value={email}
          onChangeText={(t) => {
            setEmail(t);
            if (error) setError('');
          }}
          placeholder="e.g. myemail@gmail.com"
          keyboardType="email-address"
          autoComplete="email"
          hasError={!!error}
        />

        <FieldLabel>Create username</FieldLabel>
        <FormInput
          value={username}
          onChangeText={(t) => {
            setUsername(t);
            if (error) setError('');
          }}
          placeholder="e.g. My_name"
          autoComplete="username"
          hasError={!!error}
        />

        <FieldLabel>Create password</FieldLabel>
        <PasswordInput
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            if (error) setError('');
          }}
          hasError={!!error}
        />

        <RememberMe value={remember} onToggle={() => setRemember(!remember)} />

        <PrimaryButton title="Create" enabled={canSubmit} onPress={handleCreate} />

        <FooterLink
          prompt="Have an account?"
          action="Log in"
          onPress={() => router.replace('/login')}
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
