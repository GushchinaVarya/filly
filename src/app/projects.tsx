import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { getSession } from '@/lib/auth';
import { cancelProjectReminders, notifyInvites } from '@/lib/notifications';
import {
  deleteProject,
  filledCount,
  formatWait,
  getProjects,
  inviteDeadline,
  inviteExpired,
  isReady,
  minutesToNextPhoto,
  previewPhotos,
  Project,
  respondToInvite,
  statusLine,
  totalCount,
} from '@/lib/projects';
import { registerPushToken } from '@/lib/push';
import { colors, palette } from '@/lib/theme';

const collageColors = [
  palette.blue200,
  palette.ochre200,
  palette.blue400,
  palette.ochre400,
];

// Мини-коллаж карточки: если в проекте есть настоящие снимки — случайные
// фото (чем полнее проект, тем больше), иначе цветные квадраты по прогрессу.
function Collage({ project, photos }: { project: Project; photos: string[] | null }) {
  if (photos) {
    return (
      <View style={styles.collage}>
        {[0, 1, 2, 3].map((i) =>
          photos[i] ? (
            <Image
              key={i}
              source={{ uri: photos[i] }}
              style={styles.collageSquare}
              contentFit="cover"
            />
          ) : (
            <View key={i} style={[styles.collageSquare, styles.collageEmpty]} />
          )
        )}
      </View>
    );
  }
  const ratio = filledCount(project) / totalCount(project);
  const filled = ratio === 0 ? 0 : Math.max(1, Math.round(ratio * 4));
  return (
    <View style={styles.collage}>
      {[0, 1, 2, 3].map((i) =>
        i < filled ? (
          <View
            key={i}
            style={[styles.collageSquare, { backgroundColor: collageColors[i] }]}
          />
        ) : (
          <View key={i} style={[styles.collageSquare, styles.collageEmpty]} />
        )
      )}
    </View>
  );
}

function TypeBadge({ type }: { type: Project['type'] }) {
  const myday = type === 'myday';
  return (
    <View style={[styles.badge, { backgroundColor: myday ? '#DDEDFB' : '#F9E7C8' }]}>
      <Text style={[styles.badgeText, { color: myday ? palette.blue500 : palette.ochre500 }]}>
        {myday ? 'My day your day' : 'Countdown'}
      </Text>
    </View>
  );
}

export default function ProjectsScreen() {
  const [username, setUsername] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [previews, setPreviews] = useState<Record<string, string[] | null>>({});
  const [nextPhotoText, setNextPhotoText] = useState('');
  // Дедлайны приглашений считаются при загрузке (рендер должен быть чистым).
  const [inviteMeta, setInviteMeta] = useState<
    Record<string, { expired: boolean; minsLeft: number | null }>
  >({});

  const loadProjects = useCallback(async (user: string) => {
    const list = await getProjects(user);
    setProjects(list);
    // Случайный набор фото для превью — новый при каждом открытии.
    setPreviews(Object.fromEntries(list.map((p) => [p.id, previewPhotos(p)])));
    const now = Date.now();
    setInviteMeta(
      Object.fromEntries(
        list.map((p) => {
          const deadline = inviteDeadline(p);
          return [
            p.id,
            {
              expired: inviteExpired(p),
              minsLeft: deadline
                ? Math.round((deadline.getTime() - now) / 60000)
                : null,
            },
          ];
        })
      )
    );
    const mins = minutesToNextPhoto(list, user);
    if (mins === null) {
      setNextPhotoText('');
    } else {
      const time =
        mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
      setNextPhotoText(` · next photo in ${time}`);
    }
  }, []);

  // Перезагружаем при каждом возврате на экран: слоты могли заполниться.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      getSession().then((user) => {
        if (!user) {
          router.replace('/');
          return;
        }
        if (active) setUsername(user);
        // Push-токен этого телефона — в профиль (для приглашений и ответов).
        registerPushToken();
        // Приглашения, до которых push не дошёл, — локальным уведомлением.
        notifyInvites(user);
        loadProjects(user);
      });
      return () => {
        active = false;
      };
    }, [loadProjects])
  );

  // Проекты, куда пользователь приглашён, но ещё не ответил, показываются
  // карточкой Accept / Decline и не считаются его проектами.
  const inviteList = username
    ? projects.filter((p) => p.pending.includes(username))
    : [];
  const myProjects = username
    ? projects.filter((p) => !p.pending.includes(username))
    : projects;

  const activeCount = myProjects.filter((p) => !isReady(p)).length;

  function handleNewProject() {
    router.push('/new-project');
  }

  async function handleInvite(project: Project, accept: boolean) {
    if (!username) return;
    try {
      const result = await respondToInvite(username, project, accept);
      if (result === 'expired') {
        Alert.alert(
          'Invitation expired',
          project.type === 'countdown'
            ? 'The event has already happened, so this invitation can no longer be accepted.'
            : 'The last photo moment has passed, so this invitation can no longer be accepted.'
        );
      }
    } catch {
      Alert.alert('Something went wrong', 'Check your connection and try again.');
    }
    loadProjects(username);
  }

  function handleDelete(project: Project) {
    if (!username) return;
    // Удалять проект может только его создатель.
    if (project.owner !== username) {
      Alert.alert(
        'Only the owner can delete',
        `“${project.name}” was created by ${project.owner}. Only they can delete it.`
      );
      return;
    }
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
            const list = await getProjects(username);
            setProjects(list);
            setPreviews(
              Object.fromEntries(list.map((p) => [p.id, previewPhotos(p)]))
            );
          },
        },
      ]
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <AppHeader username={username} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Your projects</Text>
        <Text style={styles.subtitle}>
          {activeCount} active{nextPhotoText}
        </Text>

        {inviteList.map((project) => {
          const { expired, minsLeft } = inviteMeta[project.id] ?? {
            expired: false,
            minsLeft: null,
          };
          return (
            <View key={project.id} style={styles.inviteCard}>
              <Text style={styles.inviteText}>
                <Text style={styles.inviteFrom}>{project.owner}</Text> invites
                you to create a video together — “{project.name}”
              </Text>
              <View style={styles.inviteMetaRow}>
                <TypeBadge type={project.type} />
                {expired ? (
                  <Text style={styles.inviteExpiredText}>
                    Invitation expired
                  </Text>
                ) : minsLeft !== null && minsLeft > 0 ? (
                  <Text style={styles.inviteDeadlineText}>
                    Accept within {formatWait(minsLeft)}
                  </Text>
                ) : null}
              </View>
              <View style={styles.inviteButtons}>
                {!expired && (
                  <Pressable
                    style={({ pressed }) => [
                      styles.inviteButton,
                      styles.inviteAccept,
                      pressed && { opacity: 0.8 },
                    ]}
                    onPress={() => handleInvite(project, true)}
                    accessibilityRole="button"
                    accessibilityLabel={`Accept invitation to ${project.name}`}
                  >
                    <Text style={styles.inviteAcceptText}>Accept</Text>
                  </Pressable>
                )}
                <Pressable
                  style={({ pressed }) => [
                    styles.inviteButton,
                    styles.inviteDecline,
                    pressed && { opacity: 0.8 },
                  ]}
                  onPress={() => handleInvite(project, false)}
                  accessibilityRole="button"
                  accessibilityLabel={`Decline invitation to ${project.name}`}
                >
                  <Text style={styles.inviteDeclineText}>
                    {expired ? 'Dismiss' : 'Decline'}
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        })}

        <View style={styles.grid}>
          {myProjects.map((project) => (
            <Pressable
              key={project.id}
              style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
              onPress={() => router.push(`/project/${project.id}`)}
              onLongPress={() => handleDelete(project)}
            >
              <Collage project={project} photos={previews[project.id] ?? null} />
              <Text style={styles.cardName}>{project.name}</Text>
              <Text style={styles.cardStatus}>{statusLine(project)}</Text>
              <TypeBadge type={project.type} />
            </Pressable>
          ))}

          <Pressable
            style={({ pressed }) => [styles.newCard, pressed && { opacity: 0.7 }]}
            onPress={handleNewProject}
          >
            <Text style={styles.newPlus}>+</Text>
            <Text style={styles.newText}>New project</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 40,
  },
  title: {
    fontSize: 30,
    fontWeight: '700',
    color: colors.text,
  },
  subtitle: {
    marginTop: 6,
    fontSize: 14,
    color: colors.textMuted,
  },
  inviteCard: {
    marginTop: 20,
    backgroundColor: '#F9EDD8',
    borderRadius: 16,
    padding: 16,
  },
  inviteText: {
    fontSize: 15,
    color: colors.text,
    lineHeight: 21,
  },
  inviteFrom: {
    fontWeight: '700',
  },
  inviteMetaRow: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  inviteDeadlineText: {
    fontSize: 13,
    color: palette.ochre500,
    fontWeight: '500',
  },
  inviteExpiredText: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: '500',
  },
  inviteButtons: {
    marginTop: 14,
    flexDirection: 'row',
    gap: 10,
  },
  inviteButton: {
    flex: 1,
    borderRadius: 22,
    paddingVertical: 11,
    alignItems: 'center',
  },
  inviteAccept: {
    backgroundColor: palette.blue500,
  },
  inviteAcceptText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#fff',
  },
  inviteDecline: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderColor: palette.ochre500,
  },
  inviteDeclineText: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.ochre500,
  },
  grid: {
    marginTop: 24,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 16,
  },
  card: {
    width: '48%',
    backgroundColor: palette.grey50,
    borderRadius: 16,
    padding: 14,
  },
  collage: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    width: 2 * 58 + 6,
  },
  collageSquare: {
    width: 58,
    height: 58,
    borderRadius: 10,
  },
  collageEmpty: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: palette.blue500,
    backgroundColor: 'transparent',
  },
  cardName: {
    marginTop: 12,
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  cardStatus: {
    marginTop: 2,
    fontSize: 13,
    color: colors.textMuted,
  },
  badge: {
    alignSelf: 'flex-start',
    marginTop: 8,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '500',
  },
  newCard: {
    width: '48%',
    minHeight: 180,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: palette.blue500,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  newPlus: {
    fontSize: 34,
    color: palette.blue500,
    fontWeight: '300',
  },
  newText: {
    fontSize: 15,
    color: palette.blue500,
    fontWeight: '500',
  },
});
