import { StyleSheet, Text, View } from 'react-native';

import { colors, palette } from '@/lib/theme';

// Логотип FILLY: сетка 2×2 — три заполненных квадрата и один пунктирный
// («ещё не заполненный» — отсылка к fill), рядом строчная надпись filly.
export function Logo({ scale = 1, showWordmark = true }: { scale?: number; showWordmark?: boolean }) {
  const sq = 26 * scale;
  const gap = 6 * scale;
  const radius = 7 * scale;

  const square = { width: sq, height: sq, borderRadius: radius };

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
                borderColor: palette.blue500,
                backgroundColor: 'transparent',
              },
            ]}
          />
        </View>
      </View>
      {showWordmark && (
        <Text style={[styles.wordmark, { fontSize: 34 * scale }]}>filly</Text>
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
});
