import { ComponentRef, Ref } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, palette } from '@/lib/theme';

// Фото-заглушки: если участник был занят и не успел снять отсечку, вместо
// фото он ставит чёрный кадр с крупным эмодзи. Кадр рендерится на телефоне
// в JPEG и уходит в проект как обычное фото — его видят все участники,
// и он попадает в финальное видео.

export type BusyPlaceholder = {
  id: string;
  emoji: string;
  label: string;
};

export const BUSY_PLACEHOLDERS: BusyPlaceholder[] = [
  { id: 'sleeping', emoji: '😴', label: 'Sleeping' },
  { id: 'working', emoji: '🧑‍💻', label: 'Working' },
  { id: 'flying', emoji: '✈️', label: 'On a plane' },
  { id: 'subway', emoji: '🚇', label: 'On the subway' },
];

// Логический размер кадра (3:4); снимается view-shot'ом в 1080×1440.
// Эмодзи — около трети ширины: в любой раскладке видео (contentFit cover)
// он остаётся целиком в кадре.
export const PLACEHOLDER_W = 270;
export const PLACEHOLDER_H = 360;
export const PLACEHOLDER_PX_W = 1080;
export const PLACEHOLDER_PX_H = 1440;

export function PlaceholderFrame({
  emoji,
  ref,
}: {
  emoji: string;
  ref: Ref<ComponentRef<typeof View>>;
}) {
  return (
    <View ref={ref} collapsable={false} style={styles.frame}>
      <Text style={styles.frameEmoji} allowFontScaling={false}>
        {emoji}
      </Text>
    </View>
  );
}

// Нижний лист выбора заглушки: 4 варианта плиткой 2×2.
export function BusyPlaceholderPicker({
  visible,
  title,
  saving,
  onPick,
  onClose,
}: {
  visible: boolean;
  title: string;
  saving: boolean;
  onPick: (placeholder: BusyPlaceholder) => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={saving ? undefined : onClose} />
      <SafeAreaView edges={['bottom']} style={styles.sheet}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle}>
          {saving ? 'Saving…' : 'Add a placeholder instead of a photo'}
        </Text>
        <View style={styles.grid}>
          {BUSY_PLACEHOLDERS.map((p) => (
            <Pressable
              key={p.id}
              disabled={saving}
              onPress={() => onPick(p)}
              style={({ pressed }) => [
                styles.option,
                (pressed || saving) && { opacity: 0.6 },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Placeholder: ${p.label}`}
            >
              <View style={styles.optionTile}>
                <Text style={styles.optionEmoji} allowFontScaling={false}>
                  {p.emoji}
                </Text>
              </View>
              <Text style={styles.optionLabel}>{p.label}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable
          onPress={onClose}
          disabled={saving}
          hitSlop={8}
          style={({ pressed }) => [styles.cancel, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
        >
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: PLACEHOLDER_W,
    height: PLACEHOLDER_H,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  frameEmoji: {
    fontSize: 96,
    lineHeight: 116,
    textAlign: 'center',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.text,
  },
  subtitle: {
    marginTop: 4,
    fontSize: 14,
    color: colors.textMuted,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 16,
    marginTop: 18,
  },
  option: {
    width: '48%',
    alignItems: 'center',
  },
  optionTile: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: 16,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionEmoji: {
    fontSize: 44,
    lineHeight: 54,
  },
  optionLabel: {
    marginTop: 6,
    fontSize: 14,
    fontWeight: '500',
    color: colors.text,
  },
  cancel: {
    alignSelf: 'center',
    paddingVertical: 16,
  },
  cancelText: {
    fontSize: 16,
    fontWeight: '500',
    color: palette.blue500,
  },
});
