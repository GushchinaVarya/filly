import { Ionicons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ComponentRef, useCallback, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';

import VideoEncoder from '../../../modules/video-encoder';

import { AppHeader } from '@/components/app-header';
import {
  BusyPlaceholder,
  BusyPlaceholderPicker,
  PLACEHOLDER_PX_H,
  PLACEHOLDER_PX_W,
  PlaceholderFrame,
} from '@/components/busy-placeholder';
import { PrimaryButton } from '@/components/auth-ui';
import { PhotoFeedbackPanel } from '@/components/photo-feedback';
import { getSession } from '@/lib/auth';
import {
  addComment,
  deleteComment,
  EMPTY_FEEDBACK,
  getProjectFeedback,
  photoKey,
  ProjectFeedback,
  Reaction,
  setReaction,
} from '@/lib/feedback';
import { cancelProjectReminders, syncProjectReminders } from '@/lib/notifications';
import {
  bannerText,
  deleteProject,
  fillSlot,
  getProject,
  isReady,
  Project,
  setFinalVideo,
  slotStates,
  SlotState,
  slotTimeLabel,
} from '@/lib/projects';
import { colors, palette } from '@/lib/theme';
import { randomTrack, trackFileUri } from '@/lib/tracks';
import { VideoSlide, VIDEO_H, VIDEO_W } from '@/components/video-slide';

// expo-media-library — нативный модуль. В сборках, собранных до его добавления,
// require упадёт, и сохранение в галерею просто отключится (без краша).
let MediaLibrary: typeof import('expo-media-library') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  MediaLibrary = require('expo-media-library');
} catch {
  MediaLibrary = null;
}

// Сохраняет снятое камерой фото в галерею телефона. Это необязательный бонус:
// если разрешения нет или модуль недоступен, основной поток не прерываем.
async function saveToGallery(uri: string) {
  if (!MediaLibrary) return;
  try {
    await MediaLibrary.requestPermissionsAsync(true);
    await MediaLibrary.Asset.create(uri);
  } catch {
    // пользователь отказал в доступе или сохранение не удалось — молча пропускаем
  }
}

const tileColors = [palette.blue300, palette.ochre300, palette.blue100, palette.ochre200];
const avatarBg = [palette.blue100, palette.ochre100, '#D9C6A8'];
const avatarFg = [palette.blue500, palette.ochre500, palette.ochre500];

export default function ProjectScreen() {
  const { id, shot, photo } = useLocalSearchParams<{
    id: string;
    shot?: string;
    photo?: string; // «отсечка:автор» — открыть фото из push о реакции/комментарии
  }>();
  const [username, setUsername] = useState<string | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [states, setStates] = useState<SlotState[]>([]);
  const [banner, setBanner] = useState('');
  // Чтобы камера из уведомления не открывалась повторно на том же экране.
  const handledShot = useRef<string | null>(null);
  const handledPhoto = useRef<string | null>(null);

  // Полноэкранный просмотр фото: чьё фото и из какой отсечки открыто.
  // draft — выбранное на замену фото, ещё не сохранённое в проект.
  const [viewer, setViewer] = useState<{
    slot: number;
    user: string;
    draft?: string;
  } | null>(null);

  // Выбор нового фото в просмотрщике: показываем как черновик,
  // в проект сохраняем только после подтверждения при выходе.
  const pickDraft = useCallback(async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
    });
    if (result.canceled) return;
    const uri = result.assets[0].uri;
    setViewer((v) => (v ? { ...v, draft: uri } : v));
  }, []);

  // Реакции и комментарии к фото проекта: ключ — photoKey(отсечка, автор).
  const [feedback, setFeedback] = useState<ProjectFeedback>({});

  const reloadFeedback = useCallback(async (projectId: string) => {
    try {
      setFeedback(await getProjectFeedback(projectId));
    } catch {
      // без сети просто остаются прежние данные
    }
  }, []);

  // Своя реакция появляется сразу, затем сверяемся с сервером.
  const react = useCallback(
    async (slotIndex: number, takeUser: string, emoji: Reaction | null) => {
      if (!project || !username) return;
      const key = photoKey(slotIndex, takeUser);
      setFeedback((f) => {
        const cur = f[key] ?? EMPTY_FEEDBACK;
        const reactions = { ...cur.reactions };
        if (emoji) reactions[username] = emoji;
        else delete reactions[username];
        return { ...f, [key]: { ...cur, reactions } };
      });
      const ok = await setReaction(project.id, project.name, slotIndex, takeUser, emoji);
      if (!ok) Alert.alert('Could not save reaction', 'Check your connection and try again.');
      reloadFeedback(project.id);
    },
    [project, username, reloadFeedback]
  );

  const comment = useCallback(
    async (slotIndex: number, takeUser: string, text: string) => {
      if (!project) return false;
      const ok = await addComment(project.id, project.name, slotIndex, takeUser, text);
      if (ok) await reloadFeedback(project.id);
      return ok;
    },
    [project, reloadFeedback]
  );

  const removeComment = useCallback(
    async (id: string) => {
      if (!project) return;
      const ok = await deleteComment(id);
      if (!ok) Alert.alert('Could not delete comment', 'Check your connection and try again.');
      reloadFeedback(project.id);
    },
    [project, reloadFeedback]
  );

  // Генерация видео: какой кадр сейчас отрисован для съёмки view-shot'ом.
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState('');
  const [slideIndex, setSlideIndex] = useState<number | null>(null);
  const slideRef = useRef<ComponentRef<typeof View>>(null);
  const slideReadyRef = useRef<(() => void) | null>(null);

  const applyProject = useCallback((p: Project) => {
    setProject({ ...p });
    setStates(slotStates(p));
    setBanner(bannerText(p));
  }, []);

  const savePhoto = useCallback(
    async (proj: Project, user: string, slotIndex: number, uri: string) => {
      try {
        // Снимок загружается в облачное хранилище — участники проекта
        // увидят его со своих телефонов; старый файл сервер подчищает сам.
        const updated = await fillSlot(user, proj.id, slotIndex, uri);
        if (updated) {
          applyProject(updated);
          syncProjectReminders(updated, user);
        } else {
          Alert.alert('Could not save photo', 'Check your connection and try again.');
        }
      } catch {
        Alert.alert('Could not save photo', 'Check your connection and try again.');
      }
    },
    [applyProject]
  );

  const takePhoto = useCallback(
    async (proj: Project, user: string, slotIndex: number) => {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Camera access needed',
          'Allow camera access in system settings to take photos for this project.'
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.8,
      });
      if (result.canceled) return;
      // Снимок остаётся и в галерее телефона, не только в проекте.
      await saveToGallery(result.assets[0].uri);
      await savePhoto(proj, user, slotIndex, result.assets[0].uri);
    },
    [savePhoto]
  );

  const pickFromLibrary = useCallback(
    async (proj: Project, user: string, slotIndex: number) => {
      // Системный пикер фото не требует разрешений.
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
      });
      if (result.canceled) return;
      await savePhoto(proj, user, slotIndex, result.assets[0].uri);
    },
    [savePhoto]
  );

  // Заглушка «был занят»: для какой отсечки открыт выбор и что с ней
  // делать (add — сразу сохранить в пустую отсечку, replace — показать
  // черновиком в просмотрщике), и какой кадр сейчас отрисован вне экрана
  // для съёмки view-shot'ом.
  const [busy, setBusy] = useState<{ slot: number; mode: 'add' | 'replace' } | null>(
    null
  );
  const [busySaving, setBusySaving] = useState(false);
  const [busyEmoji, setBusyEmoji] = useState<string | null>(null);
  const busyFrameRef = useRef<ComponentRef<typeof View>>(null);

  // Рисует чёрный кадр с эмодзи и снимает его в JPEG
  // (в галерею телефона заглушка не попадает).
  async function renderBusyPlaceholder(emoji: string): Promise<string> {
    setBusyEmoji(emoji);
    // Даём кадру отрисоваться перед съёмкой.
    await new Promise((r) => setTimeout(r, 120));
    const frame = await captureRef(busyFrameRef, {
      format: 'jpg',
      quality: 0.9,
      width: PLACEHOLDER_PX_W,
      height: PLACEHOLDER_PX_H,
      result: 'tmpfile',
    });
    return frame.startsWith('file://') ? frame : `file://${frame}`;
  }

  async function pickBusyPlaceholder(placeholder: BusyPlaceholder) {
    if (busy === null || !project || !username) return;
    setBusySaving(true);
    try {
      const uri = await renderBusyPlaceholder(placeholder.emoji);
      setBusy(null);
      if (busy.mode === 'replace') {
        setViewer((v) => (v ? { ...v, draft: uri } : v));
      } else {
        await savePhoto(project, username, busy.slot, uri);
      }
    } catch {
      Alert.alert('Could not create placeholder', 'Please try again.');
    } finally {
      setBusyEmoji(null);
      setBusySaving(false);
    }
  }

  // Замена своего фото в просмотрщике: из фотоплёнки или заглушкой.
  function changePhoto() {
    if (!viewer) return;
    const slot = viewer.slot;
    Alert.alert('Change photo', undefined, [
      { text: 'Choose from library', onPress: pickDraft },
      { text: 'I was busy', onPress: () => setBusy({ slot, mode: 'replace' }) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  // Спрашивает, откуда взять фото: снять сейчас, выбрать из фотоплёнки
  // или поставить заглушку, если был занят.
  const addPhoto = useCallback(
    (proj: Project, user: string, slotIndex: number) => {
      Alert.alert(`Photo for ${slotTimeLabel(proj, slotIndex, user).title}`, undefined, [
        { text: 'Take photo', onPress: () => takePhoto(proj, user, slotIndex) },
        {
          text: 'Choose from library',
          onPress: () => pickFromLibrary(proj, user, slotIndex),
        },
        { text: 'I was busy', onPress: () => setBusy({ slot: slotIndex, mode: 'add' }) },
        { text: 'Cancel', style: 'cancel' },
      ]);
    },
    [takePhoto, pickFromLibrary]
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      getSession().then((user) => {
        if (!user) {
          router.replace('/');
          return;
        }
        if (active) setUsername(user);
        if (id) {
          getProject(user, id).then((p) => {
            if (!active || !p) return;
            // Приглашение ещё не принято — проект не открывается, в списке
            // проектов ждёт карточка Accept / Decline.
            if (p.pending.includes(user)) {
              router.replace('/projects');
              return;
            }
            applyProject(p);
            reloadFeedback(p.id);
            // Планируем локальные напоминания на незаполненные отсечки.
            syncProjectReminders(p, user);

            // Push о реакции или комментарии — открываем это фото.
            const photoKeyParam = `${id}:${photo ?? ''}`;
            if (photo && handledPhoto.current !== photoKeyParam) {
              handledPhoto.current = photoKeyParam;
              const sep = photo.indexOf(':');
              const slotIdx = parseInt(photo.slice(0, sep), 10);
              const author = photo.slice(sep + 1);
              if (p.slots[slotIdx]?.takes[author]?.uri) {
                setViewer({ slot: slotIdx, user: author });
              }
            }

            // Пришли из уведомления — сразу открываем камеру нужной отсечки.
            const shotKey = `${id}:${shot ?? ''}`;
            if (shot !== undefined && handledShot.current !== shotKey) {
              handledShot.current = shotKey;
              const index = parseInt(shot, 10);
              const slot = p.slots[index];
              if (
                slot &&
                !slot.takes[user] &&
                slotStates(p)[index] === 'open'
              ) {
                takePhoto(p, user, index);
              }
            }
          });
        }
      });
      return () => {
        active = false;
      };
    }, [id, shot, photo, applyProject, takePhoto, reloadFeedback])
  );

  // Отрисовывает кадр slideIndex и ждёт, пока его фото загрузятся.
  function renderSlide(index: number): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        // Небольшая пауза, чтобы кадр точно успел отрисоваться.
        setTimeout(resolve, 60);
      };
      slideReadyRef.current = finish;
      setSlideIndex(index);
      setTimeout(finish, 1500); // страховка, если onLoad не придёт
    });
  }

  async function handleGenerate() {
    if (!project || !username) return;
    if (!VideoEncoder) {
      Alert.alert(
        'Development build needed',
        'Expo Go cannot encode video. Install the filly development build to generate the final video.'
      );
      return;
    }
    const allReal = project.slots.every((slot) =>
      project.participants.every((p) => slot.takes[p]?.uri)
    );
    if (!allReal) {
      Alert.alert(
        'No photos to use',
        'This project contains demo items without real photo files, so a video cannot be generated.'
      );
      return;
    }

    setGenerating(true);
    try {
      // 1. Собираем кадры: раскладка каждой отсечки → картинка 1080×1920.
      const frames: string[] = [];
      for (let i = 0; i < project.slots.length; i++) {
        setProgress(`Frame ${i + 1} of ${project.slots.length}…`);
        await renderSlide(i);
        const frame = await captureRef(slideRef, {
          format: 'jpg',
          quality: 0.9,
          width: VIDEO_W,
          height: VIDEO_H,
          result: 'tmpfile',
        });
        frames.push(frame);
      }
      setSlideIndex(null);

      // 2. Склеиваем в mp4 без звука, по 2 секунды на кадр.
      setProgress('Encoding video…');
      const tmpOut = new File(Paths.cache, `filly-${project.id}-${Date.now()}.mp4`);
      const resultPath = await VideoEncoder.encode(frames, 2, VIDEO_W, VIDEO_H, tmpOut.uri);
      const encodedUri = resultPath.startsWith('file://')
        ? resultPath
        : `file://${resultPath}`;

      // 3. Беззвучный мастер остаётся в постоянной папке: из него экран
      //    финального видео пересобирает ролик с другой музыкой без
      //    повторной отрисовки кадров.
      const masterDest = new File(Paths.document, `filly-${project.id}-master.mp4`);
      const videoDest = new File(Paths.document, `filly-${project.id}-final.mp4`);
      const posterDest = new File(Paths.document, `filly-${project.id}-poster.jpg`);
      for (const old of [masterDest, videoDest, posterDest]) {
        try {
          old.delete();
        } catch {
          // файла ещё не было
        }
      }
      await new File(encodedUri).copy(masterDest);

      // 4. Подкладываем случайный трек (CC0, встроены в приложение).
      //    Музыка — бонус: если наложить не удалось (или сборка старая,
      //    без mux), ролик остаётся без звука.
      setProgress('Adding music…');
      let finalSrc = masterDest.uri;
      let trackId: string | undefined;
      if (typeof VideoEncoder.mux === 'function') {
        try {
          const track = randomTrack();
          const audioUri = await trackFileUri(track);
          const mixedTmp = new File(
            Paths.cache,
            `filly-${project.id}-${Date.now()}-music.mp4`
          );
          const mixedPath = await VideoEncoder.mux(
            masterDest.uri,
            audioUri,
            mixedTmp.uri
          );
          finalSrc = mixedPath.startsWith('file://')
            ? mixedPath
            : `file://${mixedPath}`;
          trackId = track.id;
        } catch {
          trackId = undefined;
        }
      }

      // 5. Переносим ролик и постер (первый кадр) в постоянную папку
      //    и записываем в проект — отметку «Final video» увидят все участники.
      setProgress('Uploading…');
      await new File(finalSrc).copy(videoDest);
      const posterSrc = frames[0].startsWith('file://')
        ? frames[0]
        : `file://${frames[0]}`;
      await new File(posterSrc).copy(posterDest);

      const updated = await setFinalVideo(username, project.id, {
        uri: videoDest.uri,
        poster: posterDest.uri,
        by: username,
        createdAt: new Date().toISOString(),
        trackId,
      });
      if (updated) applyProject(updated);

      // 6. Сразу показываем готовое видео (там же кнопки «поделиться»
      //    и «сменить музыку»).
      router.push({
        pathname: '/final-video',
        params: {
          uri: videoDest.uri,
          name: project.name,
          projectId: project.id,
          trackId: trackId ?? '',
        },
      });
    } catch (e) {
      Alert.alert(
        'Could not generate video',
        e instanceof Error ? e.message : 'Please try again.'
      );
    } finally {
      setGenerating(false);
      setSlideIndex(null);
      setProgress('');
    }
  }

  function handleDelete() {
    if (!username || !project) return;
    Alert.alert(
      'Delete project',
      `Delete “${project.name}” for all participants? Photos will be removed too.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await cancelProjectReminders(project.id);
            await deleteProject(username, project.id);
            router.replace('/projects');
          },
        },
      ]
    );
  }

  // Сохранение выбранного черновика: фото уходит в проект,
  // просмотрщик остаётся открытым уже без пометки «не сохранено».
  function saveDraft() {
    if (!viewer?.draft || !project || !username) return;
    const { slot, draft } = viewer;
    setViewer((v) => (v ? { ...v, draft: undefined } : v));
    savePhoto(project, username, slot, draft);
  }

  // Отмена замены: черновик отбрасывается, возвращается исходное фото.
  function cancelDraft() {
    setViewer((v) => (v ? { ...v, draft: undefined } : v));
  }

  // Закрытие просмотрщика: если выбрано новое фото, сначала спрашиваем,
  // сохранить его или отменить замену.
  function closeViewer() {
    if (!viewer) return;
    if (viewer.draft && project && username && viewer.user === username) {
      const { slot, draft } = viewer;
      Alert.alert(
        'Save new photo?',
        'You picked a new photo for this moment.',
        [
          {
            text: 'Save',
            onPress: () => {
              setViewer(null);
              savePhoto(project, username, slot, draft);
            },
          },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => setViewer(null),
          },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return;
    }
    setViewer(null);
  }

  if (!project) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <AppHeader username={username} />
      </SafeAreaView>
    );
  }

  const ready = isReady(project);

  // Выбор заглушки и её кадр для съёмки: рисуются поверх того, что сейчас
  // на экране — таймлайна или открытого просмотрщика фото.
  const busyUi = (
    <>
      <BusyPlaceholderPicker
        visible={busy !== null}
        title={
          busy !== null
            ? `Busy at ${slotTimeLabel(project, busy.slot, username).title}?`
            : ''
        }
        saving={busySaving}
        onPick={pickBusyPlaceholder}
        onClose={() => setBusy(null)}
      />
      {busyEmoji !== null && (
        <View style={styles.captureHost} pointerEvents="none">
          <PlaceholderFrame ref={busyFrameRef} emoji={busyEmoji} />
        </View>
      )}
    </>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <AppHeader username={username} />
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={8}
          style={styles.backRow}
        >
          <Ionicons name="chevron-back" size={18} color={palette.blue500} />
          <Text style={styles.backText}>Your projects</Text>
        </Pressable>

        <View style={styles.titleRow}>
          <Text style={styles.title}>{project.name}</Text>
          {username === project.owner && (
            <Pressable
              onPress={handleDelete}
              hitSlop={10}
              style={({ pressed }) => [styles.deleteButton, pressed && { opacity: 0.6 }]}
              accessibilityRole="button"
              accessibilityLabel="Delete project"
            >
              <Ionicons name="trash-outline" size={22} color={colors.textMuted} />
            </Pressable>
          )}
        </View>

        <View style={styles.membersRow}>
          <View style={styles.avatarsRow}>
            {project.participants.map((p, i) => (
              <View
                key={p}
                style={[
                  styles.memberAvatar,
                  { backgroundColor: avatarBg[i % avatarBg.length] },
                  i > 0 && { marginLeft: -8 },
                ]}
              >
                <Text
                  style={[
                    styles.memberLetter,
                    { color: avatarFg[i % avatarFg.length] },
                  ]}
                >
                  {p[0].toUpperCase()}
                </Text>
              </View>
            ))}
          </View>
          <View style={styles.memberNamesWrap}>
            {project.participants.map((p, i) => (
              <View key={p} style={styles.memberNameItem}>
                <Text style={styles.memberName}>{p}</Text>
                {p === project.owner && (
                  <View style={styles.ownerBadge}>
                    <Text style={styles.ownerBadgeText}>owner</Text>
                  </View>
                )}
                {(i < project.participants.length - 1 ||
                  project.pending.length > 0) && (
                  <Text style={styles.memberName}>,</Text>
                )}
              </View>
            ))}
            {/* Приглашённые, ещё не ответившие: без квадратиков в таймлайне. */}
            {project.pending.map((p, i) => (
              <View key={p} style={styles.memberNameItem}>
                <Text style={[styles.memberName, styles.pendingName]}>{p}</Text>
                <View style={styles.pendingBadge}>
                  <Text style={styles.pendingBadgeText}>invited</Text>
                </View>
                {i < project.pending.length - 1 && (
                  <Text style={styles.memberName}>,</Text>
                )}
              </View>
            ))}
          </View>
        </View>

        {!ready && banner !== '' && (
          <View style={styles.banner}>
            <Ionicons name="notifications-outline" size={18} color={palette.ochre500} />
            <Text style={styles.bannerText}>{banner}</Text>
          </View>
        )}

        <View style={styles.timeline}>
          {project.slots.map((slot, i) => {
            const state = states[i] ?? 'future';
            const time = slotTimeLabel(project, i, username);
            return (
              <View key={`${i}-${slot.label}`} style={styles.slotRow}>
                <View style={styles.railColumn}>
                  <View
                    style={[
                      styles.dot,
                      state === 'done' && { backgroundColor: palette.blue500 },
                      state === 'open' && { backgroundColor: palette.ochre300 },
                      state === 'future' && { backgroundColor: palette.grey200 },
                    ]}
                  >
                    {state === 'done' && (
                      <Ionicons name="checkmark" size={13} color="#fff" />
                    )}
                  </View>
                  {(i < project.slots.length - 1 || !!project.finalVideo) && (
                    <View style={styles.rail} />
                  )}
                </View>

                <View style={styles.slotBody}>
                  <Text style={styles.slotLabel}>{time.title}</Text>
                  {time.local && (
                    <Text style={styles.slotLocalTime}>{time.local}</Text>
                  )}
                  <View style={styles.tilesRow}>
                    {project.participants.map((p, pi) => {
                      const take = slot.takes[p];
                      const mine = p === username;
                      return (
                        <View key={p} style={styles.tileWrap}>
                          {take?.uri ? (
                            // Любое фото открывается на весь экран; своё там же
                            // можно заменить из фотоплёнки.
                            <Pressable
                              onPress={() => {
                                setViewer({ slot: i, user: p });
                                reloadFeedback(project.id);
                              }}
                              style={({ pressed }) => [pressed && { opacity: 0.7 }]}
                              accessibilityRole="button"
                              accessibilityLabel={`View photo by ${p} for ${slot.label}`}
                            >
                              <Image
                                source={{ uri: take.uri }}
                                style={styles.tile}
                                contentFit="cover"
                              />
                              <FeedbackBadge fb={feedback[photoKey(i, p)]} />
                            </Pressable>
                          ) : take ? (
                            <View
                              style={[
                                styles.tile,
                                {
                                  backgroundColor:
                                    tileColors[(i + pi) % tileColors.length],
                                },
                              ]}
                            >
                              <Ionicons
                                name={
                                  take.type === 'video'
                                    ? 'videocam-outline'
                                    : 'image-outline'
                                }
                                size={24}
                                color="#fff"
                              />
                            </View>
                          ) : mine && state === 'open' && username ? (
                            <Pressable
                              style={({ pressed }) => [
                                styles.tile,
                                styles.tileAdd,
                                pressed && { opacity: 0.6 },
                              ]}
                              onPress={() => addPhoto(project, username, i)}
                              accessibilityRole="button"
                              accessibilityLabel={`Add photo for ${slot.label}`}
                            >
                              <Text style={styles.tileAddPlus}>+</Text>
                            </Pressable>
                          ) : (
                            <View style={[styles.tile, styles.tileEmpty]} />
                          )}
                          <Text style={styles.tileName} numberOfLines={1}>
                            {p}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
              </View>
            );
          })}

          {project.finalVideo && (
            <View style={styles.slotRow}>
              <View style={styles.railColumn}>
                <View style={[styles.dot, { backgroundColor: palette.blue500 }]}>
                  <Ionicons name="play" size={11} color="#fff" />
                </View>
              </View>
              <View style={styles.slotBody}>
                <Text style={styles.slotLabel}>Final video</Text>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/final-video',
                      params: {
                        uri: project.finalVideo!.uri,
                        name: project.name,
                        projectId: project.id,
                        trackId: project.finalVideo!.trackId ?? '',
                      },
                    })
                  }
                  style={({ pressed }) => [
                    styles.videoPreview,
                    pressed && { opacity: 0.8 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Watch final video"
                >
                  <Image
                    source={{ uri: project.finalVideo.poster }}
                    style={styles.videoPoster}
                    contentFit="cover"
                  />
                  <View style={styles.playOverlay}>
                    <View style={styles.playCircle}>
                      <Ionicons
                        name="play"
                        size={22}
                        color="#fff"
                        style={{ marginLeft: 2 }}
                      />
                    </View>
                  </View>
                </Pressable>
              </View>
            </View>
          )}
        </View>

        <PrimaryButton
          title={
            generating
              ? progress || 'Generating…'
              : project.finalVideo
                ? 'Regenerate final video'
                : 'Generate final video'
          }
          enabled={ready && !generating}
          onPress={handleGenerate}
        />
      </ScrollView>

      {viewer !== null &&
        (() => {
          const slot = project.slots[viewer.slot];
          const uri = slot?.takes[viewer.user]?.uri;
          if (!slot || !uri) return null;
          const mine = viewer.user === username;
          return (
            <Modal
              visible
              transparent
              animationType="fade"
              onRequestClose={closeViewer}
            >
              <View style={styles.viewerBackdrop}>
                <KeyboardAvoidingView
                  style={{ flex: 1 }}
                  behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                >
                <SafeAreaView style={styles.viewerSafe}>
                  <View style={styles.viewerHeader}>
                    <View style={styles.viewerTitleWrap}>
                      <Text style={styles.viewerTitle}>
                        {slotTimeLabel(project, viewer.slot, username).title}
                      </Text>
                      <Text
                        style={[
                          styles.viewerSubtitle,
                          viewer.draft != null && styles.viewerDraftNote,
                        ]}
                        numberOfLines={1}
                      >
                        {viewer.draft != null
                          ? 'New photo — not saved yet'
                          : viewer.user}
                      </Text>
                    </View>
                    <Pressable
                      onPress={closeViewer}
                      hitSlop={12}
                      style={({ pressed }) => [
                        styles.viewerClose,
                        pressed && { opacity: 0.6 },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Close photo"
                    >
                      <Ionicons name="close" size={26} color="#fff" />
                    </Pressable>
                  </View>

                  <Image
                    source={{ uri: viewer.draft ?? uri }}
                    style={styles.viewerImage}
                    contentFit="contain"
                  />

                  {/* Реакции и комментарии — у сохранённого фото, не у черновика. */}
                  {viewer.draft == null && username && (
                    <PhotoFeedbackPanel
                      feedback={feedback[photoKey(viewer.slot, viewer.user)] ?? EMPTY_FEEDBACK}
                      username={username}
                      onReact={(emoji) => react(viewer.slot, viewer.user, emoji)}
                      onComment={(text) => comment(viewer.slot, viewer.user, text)}
                      onDeleteComment={removeComment}
                    />
                  )}

                  {mine && username ? (
                    <View style={styles.viewerActions}>
                      <Pressable
                        onPress={changePhoto}
                        style={({ pressed }) => [
                          styles.viewerChangeButton,
                          pressed && { opacity: 0.8 },
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`Change photo for ${slot.label}`}
                      >
                        <Ionicons name="images-outline" size={18} color="#fff" />
                        <Text style={styles.viewerChangeText}>
                          {viewer.draft != null ? 'Choose another' : 'Change photo'}
                        </Text>
                      </Pressable>
                      {viewer.draft != null && (
                        <>
                          <Pressable
                            onPress={saveDraft}
                            style={({ pressed }) => [
                              styles.viewerChangeButton,
                              styles.viewerSaveButton,
                              pressed && { opacity: 0.8 },
                            ]}
                            accessibilityRole="button"
                            accessibilityLabel="Save new photo"
                          >
                            <Text style={styles.viewerChangeText}>Save</Text>
                          </Pressable>
                          <Pressable
                            onPress={cancelDraft}
                            style={({ pressed }) => [
                              styles.viewerChangeButton,
                              styles.viewerCancelButton,
                              pressed && { opacity: 0.8 },
                            ]}
                            accessibilityRole="button"
                            accessibilityLabel="Cancel and keep the original photo"
                          >
                            <Text style={styles.viewerChangeText}>Cancel</Text>
                          </Pressable>
                        </>
                      )}
                    </View>
                  ) : (
                    <View style={styles.viewerChangeSpacer} />
                  )}
                </SafeAreaView>
                </KeyboardAvoidingView>
              </View>
              {/* Выбор заглушки поверх просмотрщика — внутри его Modal. */}
              {busyUi}
            </Modal>
          );
        })()}

      {viewer === null && busyUi}

      {slideIndex !== null && (
        <View style={styles.captureHost} pointerEvents="none">
          <View ref={slideRef} collapsable={false}>
            <VideoSlide
              key={slideIndex}
              label={project.slots[slideIndex].label}
              photos={project.participants.map(
                (p) => project.slots[slideIndex].takes[p]?.uri ?? null
              )}
              onReady={() => slideReadyRef.current?.()}
            />
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

// Значок на превью фото: реакции (до двух разных эмодзи) и число комментариев.
function FeedbackBadge({ fb }: { fb?: { reactions: Record<string, string>; comments: unknown[] } }) {
  if (!fb) return null;
  const emojis = [...new Set(Object.values(fb.reactions))].slice(0, 2);
  const reactionCount = Object.keys(fb.reactions).length;
  const commentCount = fb.comments.length;
  if (reactionCount === 0 && commentCount === 0) return null;
  return (
    <View style={styles.feedbackBadge} pointerEvents="none">
      {reactionCount > 0 && (
        <Text style={styles.feedbackBadgeText}>
          {emojis.join('')}
          {reactionCount > 1 ? reactionCount : ''}
        </Text>
      )}
      {commentCount > 0 && (
        <>
          <Ionicons name="chatbubble" size={9} color={colors.text} />
          <Text style={styles.feedbackBadgeText}>{commentCount}</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  feedbackBadge: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#fff',
    borderRadius: 9,
    paddingHorizontal: 5,
    paddingVertical: 1,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  feedbackBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.text,
  },
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 40,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  backText: {
    fontSize: 15,
    color: palette.blue500,
    fontWeight: '500',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  title: {
    flex: 1,
    fontSize: 30,
    fontWeight: '700',
    color: colors.text,
  },
  deleteButton: {
    padding: 6,
  },
  membersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    gap: 10,
  },
  avatarsRow: {
    flexDirection: 'row',
  },
  memberAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.background,
  },
  memberLetter: {
    fontSize: 14,
    fontWeight: '600',
  },
  memberNamesWrap: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 6,
    rowGap: 4,
  },
  memberNameItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  memberName: {
    fontSize: 14,
    color: colors.text,
  },
  ownerBadge: {
    backgroundColor: '#DDEDFB',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  ownerBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: palette.blue500,
  },
  pendingName: {
    color: colors.textMuted,
  },
  pendingBadge: {
    backgroundColor: palette.grey200,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  pendingBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
    backgroundColor: '#F9EDD8',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  bannerText: {
    fontSize: 14,
    color: palette.ochre500,
    fontWeight: '500',
  },
  timeline: {
    marginTop: 24,
  },
  slotRow: {
    flexDirection: 'row',
  },
  railColumn: {
    width: 24,
    alignItems: 'center',
  },
  dot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rail: {
    flex: 1,
    width: 2,
    backgroundColor: palette.grey200,
    marginVertical: 2,
  },
  slotBody: {
    flex: 1,
    paddingLeft: 12,
    paddingBottom: 22,
  },
  slotLabel: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 10,
  },
  // Местное время зрителя под временем создателя (синхронный my day).
  slotLocalTime: {
    marginTop: -8,
    marginBottom: 10,
    fontSize: 14,
    color: colors.textMuted,
  },
  tilesRow: {
    flexDirection: 'row',
    gap: 12,
  },
  tileWrap: {
    alignItems: 'center',
    width: 64,
  },
  tile: {
    width: 64,
    height: 64,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileAdd: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: palette.blue500,
  },
  tileAddPlus: {
    fontSize: 26,
    color: palette.blue500,
    fontWeight: '300',
  },
  tileEmpty: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: palette.grey200,
  },
  tileName: {
    marginTop: 6,
    fontSize: 12,
    color: colors.textMuted,
    maxWidth: 64,
  },
  // Превью финального ролика — вертикальное 9:16, как само видео.
  videoPreview: {
    width: 120,
    height: 213,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  videoPoster: {
    width: '100%',
    height: '100%',
  },
  playOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Полноэкранный просмотр фото.
  viewerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.95)',
  },
  viewerSafe: {
    flex: 1,
    paddingHorizontal: 16,
  },
  viewerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  viewerTitleWrap: {
    flex: 1,
    paddingRight: 12,
  },
  viewerTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: '#fff',
  },
  viewerSubtitle: {
    fontSize: 13,
    color: 'rgba(255,255,255,0.7)',
    marginTop: 2,
  },
  viewerDraftNote: {
    color: palette.ochre300,
    fontWeight: '600',
  },
  viewerClose: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerImage: {
    flex: 1,
    borderRadius: 12,
  },
  viewerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginVertical: 16,
  },
  viewerChangeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: palette.blue500,
    borderRadius: 24,
    paddingHorizontal: 22,
    paddingVertical: 12,
  },
  viewerSaveButton: {
    backgroundColor: palette.ochre500,
    paddingHorizontal: 18,
  },
  viewerCancelButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    paddingHorizontal: 18,
  },
  viewerChangeText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#fff',
  },
  viewerChangeSpacer: {
    height: 16,
  },
  // Кадр для view-shot рендерится за пределами экрана.
  captureHost: {
    position: 'absolute',
    top: 0,
    left: -1200,
  },
});
