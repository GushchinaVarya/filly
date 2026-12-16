import { StyleSheet, Text, View } from 'react-native';

import { colors, palette } from '@/lib/theme';

// Логотип FILLY: сетка 2×2 — три заполненных квадрата и один пунктирный
// («ещё не заполненный» — отсылка к fill), рядом строчная надпись filly.
// onPhoto — вариант для наложения поверх фото без плашки: белая надпись
// и белый пунктир с тенью, чтобы читалось и на светлом, и на тёмном фоне.
export function Logo({
  scale = 1,
  showWordmark = true,
  onPhoto = false,
}: {
  scale?: number;
  showWordmark?: boolean;
  onPhoto?: boolean;
}) {
  const sq = 26 * scale;
  const gap = 6 * scale;
  const radius = 7 * scale;

  const square = {
    width: sq,
    height: sq,
    borderRadius: radius,
    ...(onPhoto ? styles.squareShadow : null),
  };

  return (
    <View style={[styles.row, { gap: 12 * scale }]}>
      <View style={{ gap }}>
        <View style={[styles.gridRow, { gap }]}>
          <View style={[square, { backgroundColor: palette.blue200 }]} />
          <View style={[square, { backgroundColor: palette.ochre200 }]} />
        </View>
        <View style={[styles.gridRow, { gap }]}>
          <View style={[square, { backgroundColor: palette.ochre400 }]} />
          <View
            style={[
              square,
              {
                borderWidth: 2 * scale,
                borderStyle: 'dashed',
                borderColor: onPhoto ? 'rgba(255,255,255,0.95)' : palette.blue500,
                backgroundColor: 'transparent',
              },
            ]}
          />
        </View>
      </View>
      {showWordmark && (
        <Text
          style={[
            styles.wordmark,
            { fontSize: 34 * scale },
            onPhoto && styles.wordmarkOnPhoto,
          ]}
        >
          filly
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  gridRow: {
    flexDirection: 'row',
  },
  wordmark: {
    fontWeight: '500',
    color: colors.logoWordmark,
    letterSpacing: 0.5,
  },
  wordmarkOnPhoto: {
    color: '#fff',
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  squareShadow: {
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 2,
  },
});
