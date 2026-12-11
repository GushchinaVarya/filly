import { Image } from 'expo-image';
import { ReactNode, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Logo } from './logo';

// Кадр итогового видео my day your day (вертикальный 9:16).
// Рендерится в логическом размере 360×640 и снимается view-shot'ом в 1080×1920.
export const SLIDE_W = 360;
export const SLIDE_H = 640;
export const VIDEO_W = 1080;
export const VIDEO_H = 1920;

type PhotoProps = {
  uri: string | null;
  style: object;
  onLoad: () => void;
};

function Photo({ uri, style, onLoad }: PhotoProps) {
  if (!uri) return <View style={[style, styles.blank]} />;
  return (
    <Image
      source={{ uri }}
      style={style}
      contentFit="cover"
      onLoad={onLoad}
      onError={onLoad}
    />
  );
}

function Pill({ label }: { label: string }) {
  return (
    <View style={styles.pill}>
      <Text
        style={styles.pillText}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
      >
        {label}
      </Text>
    </View>
  );
}

// Раскладки по числу участников (owner — первый в списке):
// 1 — фото во весь экран, время внизу по центру;
// 2 — owner сверху, второй снизу, время в центре экрана;
// 3 — owner сверху слева, второй снизу слева, третий снизу справа,
//     время в пустом правом верхнем квадрате;
// 4 — owner сверху справа, второй сверху слева, третий снизу справа,
//     четвёртый снизу слева, время в центре экрана.
export function VideoSlide({
  label,
  photos,
  onReady,
}: {
  label: string;
  photos: (string | null)[];
  onReady: () => void;
}) {
  const expected = photos.filter(Boolean).length;
  const loaded = useRef(0);
  const handleLoad = () => {
    loaded.current += 1;
    if (loaded.current >= expected) onReady();
  };

  // Время дня выравниваем до «09:00»; подписи countdown идут как есть
  // («5 days before», подпись события).
  const time = /^\d{1,2}:\d{2}$/.test(label) ? label.padStart(5, '0') : label;
  const n = photos.length;

  let body: ReactNode;
  if (n === 1) {
    body = (
      <>
        <Photo uri={photos[0]} style={StyleSheet.absoluteFill} onLoad={handleLoad} />
        <View style={styles.bottomCenter}>
          <Pill label={time} />
        </View>
      </>
    );
  } else if (n === 2) {
    body = (
      <>
        <Photo uri={photos[0]} style={styles.half} onLoad={handleLoad} />
        <Photo uri={photos[1]} style={styles.half} onLoad={handleLoad} />
        <View style={styles.centerOverlay}>
          <Pill label={time} />
        </View>
      </>
    );
  } else if (n === 3) {
    body = (
      <>
        <View style={styles.row}>
          <Photo uri={photos[0]} style={styles.quarter} onLoad={handleLoad} />
          <View style={[styles.quarter, styles.blank, styles.centerContent]}>
            <Pill label={time} />
          </View>
        </View>
        <View style={styles.row}>
          <Photo uri={photos[1]} style={styles.quarter} onLoad={handleLoad} />
          <Photo uri={photos[2]} style={styles.quarter} onLoad={handleLoad} />
        </View>
      </>
    );
  } else {
    body = (
      <>
        <View style={styles.row}>
          <Photo uri={photos[1]} style={styles.quarter} onLoad={handleLoad} />
          <Photo uri={photos[0]} style={styles.quarter} onLoad={handleLoad} />
        </View>
        <View style={styles.row}>
          <Photo uri={photos[3]} style={styles.quarter} onLoad={handleLoad} />
          <Photo uri={photos[2]} style={styles.quarter} onLoad={handleLoad} />
        </View>
        <View style={styles.centerOverlay}>
          <Pill label={time} />
        </View>
      </>
    );
  }

  return (
    <View style={styles.slide}>
      {body}
      <View style={styles.watermark}>
        <Logo scale={0.4} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  slide: {
    width: SLIDE_W,
    height: SLIDE_H,
    backgroundColor: '#000',
    overflow: 'hidden',
  },
  half: {
    width: '100%',
    height: '50%',
  },
  row: {
    flex: 1,
    flexDirection: 'row',
  },
  quarter: {
    flex: 1,
    height: '100%',
  },
  blank: {
    backgroundColor: '#000',
  },
  centerContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomCenter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 100,
    alignItems: 'center',
  },
  pill: {
    backgroundColor: '#fff',
    borderRadius: 18,
    paddingHorizontal: 22,
    paddingVertical: 13,
    maxWidth: '90%', // длинные подписи countdown ужимаются по ширине
  },
  pillText: {
    fontSize: 32,
    fontWeight: '600',
    color: '#000',
    letterSpacing: 1,
  },
  // Маленький логотип filly в правом верхнем углу кадра.
  watermark: {
    position: 'absolute',
    top: 14,
    right: 14,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
});
