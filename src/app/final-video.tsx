import { Ionicons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// Просмотр финального ролика проекта: открывается после генерации
// и по нажатию на превью «Final video» в таймлайне.
export default function FinalVideoScreen() {
  const { uri, name } = useLocalSearchParams<{ uri: string; name?: string }>();
  const [downloading, setDownloading] = useState(false);

  const player = useVideoPlayer(uri ? { uri } : null, (p) => {
    p.loop = true;
    p.play();
  });

  async function handleShare() {
    if (!uri || downloading) return;
    if (!(await Sharing.isAvailableAsync())) return;
    try {
      let localUri = uri;
      // Ролик лежит на сервере (например, его сгенерировал другой
      // участник) — для шаринга сначала скачиваем во временную папку.
      if (uri.startsWith('http')) {
        setDownloading(true);
        const dest = new File(Paths.cache, 'filly-share.mp4');
        try {
          dest.delete();
        } catch {
          // файла ещё не было
        }
        const file = await File.downloadFileAsync(uri, dest);
        localUri = file.uri;
      }
      await Sharing.shareAsync(localUri, {
        mimeType: 'video/mp4',
        UTI: 'public.mpeg-4',
      });
    } catch {
      Alert.alert('Could not share video', 'Check your connection and try again.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          style={({ pressed }) => [styles.topButton, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {name ?? 'Final video'}
        </Text>
        <Pressable
          onPress={handleShare}
          hitSlop={10}
          style={({ pressed }) => [styles.topButton, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
          accessibilityLabel="Share video"
        >
          <Ionicons name="share-outline" size={22} color="#fff" />
        </Pressable>
      </View>

      <VideoView
        player={player}
        style={styles.video}
        contentFit="contain"
        fullscreenOptions={{ enable: true }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#000',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  topButton: {
    padding: 4,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  video: {
    flex: 1,
  },
});
