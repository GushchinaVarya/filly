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
import {
  confirmPasswordReset,
  emailExists,
  isValidEmail,
  requestPasswordReset,
} from '@/lib/auth';

// Сброс пароля: Supabase отправляет на почту 6-значный код, пользователь
// вводит его вместе с новым паролем — всё внутри приложения, без ссылок.
export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState<'email' | 'code' | 'done'>('email');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const canSendCode = isValidEmail(email) && !busy;
  const canSave = code.trim().length > 0 && newPassword.length > 0 && !busy;

  async function handleSendCode() {
    setBusy(true);
    setError('');
    const found = await emailExists(email);
    if (!found) {
      setError('No account found with this email');
      setBusy(false);
      return;
    }
    const result = await requestPasswordReset(email);
    if (result.ok) {
      setStep('code');
    } else {
      setError(result.error);
    }
    setBusy(false);
  }

  async function handleSave() {
    setBusy(true);
    setError('');
    const result = await confirmPasswordReset(email, code, newPassword);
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
              title="Send reset code"
              enabled={canSendCode}
              onPress={handleSendCode}
            />

            <FooterLink
              prompt="Don't have an account?"
              action="Sign up"
              onPress={() => router.replace('/signup')}
            />
          </>
        )}

        {step === 'code' && (
          <>
            <Text style={styles.hint}>
              We sent a 6-digit code to {email.trim().toLowerCase()}. Enter it
              below with your new password.
            </Text>

            <FieldLabel>Code from email</FieldLabel>
            <FormInput
              value={code}
              onChangeText={(t) => {
                setCode(t);
                if (error) setError('');
              }}
              placeholder="123456"
              keyboardType="number-pad"
              hasError={!!error}
            />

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
