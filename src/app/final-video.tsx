import { Ionicons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import VideoEncoder from '../../modules/video-encoder';

import { getSession } from '@/lib/auth';
import { setFinalVideo } from '@/lib/projects';
import { randomTrack, Track, TRACKS, trackById, trackFileUri } from '@/lib/tracks';

// Просмотр финального ролика проекта: открывается после генерации
// и по нажатию на превью «Final video» в таймлайне. Здесь же можно
// сменить музыку: ролик пересобирается из беззвучного мастер-файла.
export default function FinalVideoScreen() {
  const { uri, name, projectId, trackId } = useLocalSearchParams<{
    uri: string;
    name?: string;
    projectId?: string;
    trackId?: string;
  }>();
  const [downloading, setDownloading] = useState(false);
  const [videoUri, setVideoUri] = useState(uri);
  const [currentTrackId, setCurrentTrackId] = useState(trackId || undefined);
  const [username, setUsername] = useState<string | null>(null);
  const [picking, setPicking] = useState(false); // открыт список треков
  const [applyingId, setApplyingId] = useState<string | null>(null);

  useEffect(() => {
    getSession().then(setUsername);
  }, []);

  const player = useVideoPlayer(videoUri ? { uri: videoUri } : null, (p) => {
    p.loop = true;
    p.play();
  });

  // Сменить музыку можно только там, где лежит беззвучный мастер-файл, —
  // то есть на телефоне, с которого видео генерировали.
  const master = projectId
    ? new File(Paths.document, `filly-${projectId}-master.mp4`)
    : null;
  const poster = projectId
    ? new File(Paths.document, `filly-${projectId}-poster.jpg`)
    : null;
  const canChangeMusic = Boolean(
    projectId &&
      username &&
      VideoEncoder &&
      typeof VideoEncoder.mux === 'function' &&
      master?.exists &&
      poster?.exists
  );

  async function applyTrack(track: Track) {
    if (!projectId || !username || !master || !poster || applyingId) return;
    setApplyingId(track.id);
    try {
      // Мастер + выбранный трек -> новый ролик во временной папке.
      const audioUri = await trackFileUri(track);
      const mixedTmp = new File(
        Paths.cache,
        `filly-${projectId}-${Date.now()}-music.mp4`
      );
      const mixedPath = await VideoEncoder!.mux(master.uri, audioUri, mixedTmp.uri);
      const mixedUri = mixedPath.startsWith('file://')
        ? mixedPath
        : `file://${mixedPath}`;

      // Загружаем на сервер — участники увидят ролик с новой музыкой.
      const updated = await setFinalVideo(username, projectId, {
        uri: mixedUri,
        poster: poster.uri,
        by: username,
        createdAt: new Date().toISOString(),
        trackId: track.id,
      });
      if (!updated) throw new Error('upload failed');

      setCurrentTrackId(track.id);
      setVideoUri(mixedUri);
      await player.replaceAsync({ uri: mixedUri });
      player.play();
      setPicking(false);
    } catch {
      Alert.alert('Could not change the music', 'Check your connection and try again.');
    } finally {
      setApplyingId(null);
    }
  }

  async function handleShare() {
    if (!videoUri || downloading) return;
    if (!(await Sharing.isAvailableAsync())) return;
    try {
      let localUri = videoUri;
      // Ролик лежит на сервере (например, его сгенерировал другой
      // участник) — для шаринга сначала скачиваем во временную папку.
      if (videoUri.startsWith('http')) {
        setDownloading(true);
        const dest = new File(Paths.cache, 'filly-share.mp4');
        try {
          dest.delete();
        } catch {
          // файла ещё не было
        }
        const file = await File.downloadFileAsync(videoUri, dest);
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

  const currentTrack = trackById(currentTrackId);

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
        {canChangeMusic && (
          <Pressable
            onPress={() => setPicking(true)}
            hitSlop={10}
            style={({ pressed }) => [styles.topButton, pressed && { opacity: 0.6 }]}
            accessibilityRole="button"
            accessibilityLabel="Change music"
          >
            <Ionicons name="musical-notes-outline" size={22} color="#fff" />
          </Pressable>
        )}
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

      {picking && (
        <Modal
          visible
          transparent
          animationType="slide"
          onRequestClose={() => {
            if (!applyingId) setPicking(false);
          }}
        >
          <View style={styles.sheetBackdrop}>
            <Pressable
              style={styles.sheetDismiss}
              onPress={() => !applyingId && setPicking(false)}
              accessibilityRole="button"
              accessibilityLabel="Close track list"
            />
            <View style={styles.sheet}>
              <View style={styles.sheetHandle} />
              <Text style={styles.sheetTitle}>Soundtrack</Text>
              <ScrollView bounces={false}>
                <TrackRow
                  icon="shuffle"
                  title="Surprise me"
                  subtitle="Random track"
                  busy={false}
                  disabled={applyingId !== null}
                  onPress={() => applyTrack(randomTrack(currentTrackId))}
                />
                {TRACKS.map((track) => (
                  <TrackRow
                    key={track.id}
                    icon={track.id === currentTrackId ? 'checkmark-circle' : 'musical-note'}
                    active={track.id === currentTrackId}
                    title={track.title}
                    subtitle={track.mood}
                    busy={applyingId === track.id}
                    disabled={applyingId !== null}
                    onPress={() => applyTrack(track)}
                  />
                ))}
              </ScrollView>
              {currentTrack && (
                <Text style={styles.sheetFooter}>
                  Now playing: {currentTrack.title}
                </Text>
              )}
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

function TrackRow(props: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  busy: boolean;
  disabled: boolean;
  active?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      style={({ pressed }) => [styles.trackRow, pressed && { opacity: 0.6 }]}
      accessibilityRole="button"
      accessibilityLabel={`Use track ${props.title}`}
    >
      <Ionicons
        name={props.icon}
        size={22}
        color={props.active ? '#6FB3FF' : '#fff'}
        style={styles.trackIcon}
      />
      <View style={styles.trackTextWrap}>
        <Text style={[styles.trackTitle, props.active && { color: '#6FB3FF' }]}>
          {props.title}
        </Text>
        <Text style={styles.trackSubtitle}>{props.subtitle}</Text>
      </View>
      {props.busy && <ActivityIndicator color="#fff" />}
    </Pressable>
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
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheetDismiss: {
    flex: 1,
  },
  sheet: {
    maxHeight: '70%',
    backgroundColor: '#1C1C1E',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingBottom: 28,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.3)',
    marginTop: 8,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#fff',
    textAlign: 'center',
    marginVertical: 12,
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
  trackIcon: {
    width: 30,
  },
  trackTextWrap: {
    flex: 1,
  },
  trackTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#fff',
  },
  trackSubtitle: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.55)',
    marginTop: 1,
  },
  sheetFooter: {
    marginTop: 12,
    fontSize: 12,
    textAlign: 'center',
    color: 'rgba(255,255,255,0.55)',
  },
});
