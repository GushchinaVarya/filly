import { Ionicons } from '@expo/vector-icons';
import { ReactNode, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
} from 'react-native';

import { colors } from '@/lib/theme';

export { colors };

type InputProps = TextInputProps & { hasError?: boolean };

// Цвет рамки по стайлгайду: серая по умолчанию, синяя при фокусе
// или когда есть текст, красная при ошибке.
function borderColor(focused: boolean, value: string | undefined, hasError?: boolean) {
  if (hasError) return colors.inputBorderError;
  if (focused || (value && value.length > 0)) return colors.inputBorderActive;
  return colors.inputBorder;
}

export function FieldLabel({ children }: { children: ReactNode }) {
  return <Text style={styles.label}>{children}</Text>;
}

export function FormInput({ hasError, ...props }: InputProps) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor={colors.placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      style={[styles.input, { borderColor: borderColor(focused, props.value, hasError) }]}
      onFocus={(e) => {
        setFocused(true);
        props.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        props.onBlur?.(e);
      }}
      {...props}
    />
  );
}

// Поле пароля с «глазиком»: по нажатию показывает/скрывает введённый пароль.
export function PasswordInput({ hasError, ...props }: InputProps) {
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.passwordWrap}>
      <TextInput
        placeholderTextColor={colors.placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={!visible}
        style={[
          styles.input,
          styles.passwordInput,
          { borderColor: borderColor(focused, props.value, hasError) },
        ]}
        onFocus={(e) => {
          setFocused(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          props.onBlur?.(e);
        }}
        {...props}
      />
      <Pressable
        onPress={() => setVisible((v) => !v)}
        hitSlop={10}
        style={styles.eyeButton}
        accessibilityRole="button"
        accessibilityLabel={visible ? 'Hide password' : 'Show password'}
      >
        <Ionicons
          name={visible ? 'eye-off-outline' : 'eye-outline'}
          size={20}
          color={colors.textMuted}
        />
      </Pressable>
    </View>
  );
}

export function PrimaryButton({
  title,
  enabled,
  onPress,
}: {
  title: string;
  enabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      disabled={!enabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: !enabled
            ? colors.buttonDisabled
            : pressed
              ? colors.buttonPressed
              : colors.buttonActive,
        },
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          { color: enabled ? colors.buttonText : colors.buttonTextDisabled },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function RememberMe({
  value,
  onToggle,
}: {
  value: boolean;
  onToggle: () => void;
}) {
  return (
    <Pressable style={styles.rememberRow} onPress={onToggle} hitSlop={8}>
      <View style={[styles.checkbox, value && styles.checkboxChecked]}>
        {value && <Text style={styles.checkmark}>✓</Text>}
      </View>
      <Text style={styles.rememberText}>Remember me</Text>
    </Pressable>
  );
}

// Небольшая ссылка в одну строку, например «Forgot password?».
export function TextLink({
  title,
  onPress,
  align = 'left',
}: {
  title: string;
  onPress: () => void;
  align?: 'left' | 'right';
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={{ alignSelf: align === 'right' ? 'flex-end' : 'flex-start' }}
    >
      <Text style={styles.link}>{title}</Text>
    </Pressable>
  );
}

// Строка-переход вида «Don't have an account? Sign up».
export function FooterLink({
  prompt,
  action,
  onPress,
}: {
  prompt: string;
  action: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={styles.footerRow}>
      <Text style={styles.footerPrompt}>
        {prompt} <Text style={styles.footerAction}>{action}</Text>
      </Text>
    </Pressable>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <Text style={styles.error}>{children}</Text>;
}

const styles = StyleSheet.create({
  label: {
    fontSize: 15,
    color: colors.text,
    marginBottom: 8,
    marginTop: 18,
  },
  input: {
    backgroundColor: colors.inputBg,
    borderWidth: 1.5,
    borderColor: colors.inputBorder,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.text,
  },
  passwordWrap: {
    justifyContent: 'center',
  },
  passwordInput: {
    paddingRight: 44,
  },
  eyeButton: {
    position: 'absolute',
    right: 12,
  },
  button: {
    marginTop: 20,
    borderRadius: 8,
    paddingVertical: 13,
    alignItems: 'center',
  },
  buttonText: {
    fontSize: 16,
    fontWeight: '500',
  },
  rememberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  checkboxChecked: {
    backgroundColor: colors.buttonActive,
    borderColor: colors.buttonActive,
  },
  checkmark: {
    color: '#fff',
    fontSize: 12,
    lineHeight: 14,
  },
  rememberText: {
    marginLeft: 8,
    fontSize: 13,
    color: colors.text,
  },
  error: {
    marginTop: 14,
    color: colors.error,
    fontSize: 14,
  },
  link: {
    marginTop: 10,
    fontSize: 13,
    color: colors.text,
  },
  footerRow: {
    marginTop: 14,
  },
  footerPrompt: {
    fontSize: 13,
    color: colors.text,
  },
  footerAction: {
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
});
