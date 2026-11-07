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
} from '@/components/auth-ui';
import { emailExists, isValidEmail, resetPassword } from '@/lib/auth';

// ВРЕМЕННО: письмо не отправляется (нет сервера). Если почта найдена,
// новый пароль задаётся прямо здесь. С подключением Supabase этот экран
// будет отправлять настоящее письмо со ссылкой для сброса.
export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState<'email' | 'newPassword' | 'done'>('email');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const canCheckEmail = isValidEmail(email) && !busy;
  const canSave = newPassword.length > 0 && !busy;

  async function handleCheckEmail() {
    setBusy(true);
    setError('');
    const found = await emailExists(email);
    if (found) {
      setStep('newPassword');
    } else {
      setError('No account found with this email');
    }
    setBusy(false);
  }

  async function handleSave() {
    setBusy(true);
    setError('');
    const result = await resetPassword(email, newPassword);
    if (result.ok) {
      setStep('done');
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
        <Text style={styles.title}>Forgot password</Text>

        {step === 'email' && (
          <>
            <FieldLabel>Email</FieldLabel>
            <FormInput
              value={email}
              onChangeText={(t) => {
                setEmail(t);
                if (error) setError('');
              }}
              placeholder="email@gmail.com"
              keyboardType="email-address"
              autoComplete="email"
              hasError={!!error}
            />

            <PrimaryButton
              title="Reset password"
              enabled={canCheckEmail}
              onPress={handleCheckEmail}
            />

            <FooterLink
              prompt="Don't have an account?"
              action="Sign up"
              onPress={() => router.replace('/signup')}
            />
          </>
        )}

        {step === 'newPassword' && (
          <>
            <Text style={styles.hint}>
              Account found for {email.trim().toLowerCase()}. Create a new
              password below.
            </Text>

            <FieldLabel>New password</FieldLabel>
            <PasswordInput
              value={newPassword}
              onChangeText={(t) => {
                setNewPassword(t);
                if (error) setError('');
              }}
              hasError={!!error}
            />

            <PrimaryButton
              title="Save new password"
              enabled={canSave}
              onPress={handleSave}
            />
          </>
        )}

        {step === 'done' && (
          <>
            <Text style={styles.hint}>
              Your password has been updated. You can now log in.
            </Text>
            <PrimaryButton
              title="Log in"
              enabled
              onPress={() => router.replace('/login')}
            />
          </>
        )}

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
  hint: {
    marginTop: 16,
    fontSize: 14,
    color: '#6f6f6f',
    lineHeight: 20,
  },
});
