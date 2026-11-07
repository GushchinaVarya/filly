import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';

// ВРЕМЕННАЯ реализация: проекты хранятся локально. Друзья, приглашения и
// настоящая синхронизация появятся с сервером.

export type ProjectType = 'myday' | 'countdown';

export type Take = {
  type: 'photo' | 'video';
  uri?: string; // локальный путь к снимку; у демо-снимков его нет
};

export type Slot = {
  label: string; // «14:00» для my day, «2 hours before» для countdown
  takes: Record<string, Take>; // username -> снимок этого участника
};

// Готовый финальный ролик проекта: виден всем участникам в таймлайне.
export type FinalVideo = {
  uri: string; // mp4 в постоянной папке приложения
  poster: string; // jpg первого кадра для превью
  by: string; // кто сгенерировал
  createdAt: string; // ISO-время генерации
};

export type Project = {
  id: string;
  name: string;
  type: ProjectType;
  owner: string; // создатель проекта
  participants: string[]; // usernames, owner — первый
  date?: string; // день съёмки «YYYY-MM-DD»; нет — считается сегодняшним
  slots: Slot[];
  countdownLabel?: string; // для countdown: «in 2 days»
  finalVideo?: FinalVideo;
};

// Приглашение co-creator'у: доставляется уведомлением при входе в аккаунт.
export type Invite = {
  projectId: string;
  projectName: string;
  from: string; // username владельца
};

const key = (username: string) => `filly_projects_${username.toLowerCase()}`;
const inviteKey = (username: string) => `filly_invites_${username.toLowerCase()}`;

const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function toISODate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

// «2026-11-07» -> «Nov 7»
export function formatDay(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${MONTHS_SHORT[m - 1]} ${d}`;
}

// Момент отсечки с учётом дня съёмки проекта; null для countdown.
export function slotDateTime(project: Project, slotIndex: number): Date | null {
  if (project.type !== 'myday') return null;
  const slot = project.slots[slotIndex];
  if (!slot) return null;
  const hour = parseInt(slot.label, 10);
  if (Number.isNaN(hour)) return null;
  const iso = project.date ?? toISODate(new Date());
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, hour, 0, 0, 0);
}

function hourLabels(from: number, count: number): string[] {
  return Array.from({ length: count }, (_, i) => `${from + i}:00`);
}

// Демо-проекты, которые видит пользователь при первом входе.
function demoProjects(username: string): Project[] {
  const take = (i: number): Record<string, Take> => ({
    [username]: { type: i % 3 === 1 ? 'video' : 'photo' },
  });
  return [
    {
      id: 'summer-trip',
      name: 'Summer trip',
      type: 'myday',
      owner: username,
      participants: [username],
      slots: hourLabels(9, 12).map((label, i) => ({
        label,
        takes: i < 9 ? take(i) : {},
      })),
    },
    {
      id: 'anyas-wedding',
      name: "Anya's wedding",
      type: 'countdown',
      owner: username,
      participants: [username],
      countdownLabel: 'in 2 days',
      slots: [
        '5 days before',
        '3 days before',
        '1 day before',
        '2 hours before',
        '1 hour before',
        '30 min before',
        'after',
      ].map((label, i) => ({
        label,
        takes: i < 2 ? { [username]: { type: 'photo' } } : {},
      })),
    },
    {
      id: 'study-day',
      name: 'Study day',
      type: 'myday',
      owner: username,
      participants: [username],
      slots: hourLabels(8, 6).map((label, i) => ({ label, takes: take(i) })),
    },
  ];
}

// Старый формат слота: одно фото на отсечку, без привязки к участнику.
type LegacySlot = { label: string; media: 'photo' | 'video' | null; uri?: string };

function migrateProject(project: Project & { slots: (Slot | LegacySlot)[] }): boolean {
  let changed = false;
  if (!project.owner) {
    project.owner = project.participants[0];
    changed = true;
  }
  project.slots = project.slots.map((slot) => {
    if ('takes' in slot) return slot;
    changed = true;
    const legacy = slot as LegacySlot;
    const takes: Record<string, Take> = legacy.media
      ? { [project.participants[0]]: { type: legacy.media, uri: legacy.uri } }
      : {};
    return { label: legacy.label, takes };
  });

  // iOS перемещает песочницу приложения при каждом обновлении/переустановке,
  // поэтому сохранённые абсолютные file://-пути протухают. Все наши файлы
  // лежат в папке документов — чиним путь по имени файла.
  try {
    const base = Paths.document.uri;
    const docBase = base.endsWith('/') ? base : `${base}/`;
    const reanchor = (uri: string): string => {
      const name = uri.split('/').pop();
      if (!name) return uri;
      const fixed = `${docBase}${name}`;
      if (fixed !== uri) changed = true;
      return fixed;
    };
    for (const slot of project.slots as Slot[]) {
      for (const take of Object.values(slot.takes)) {
        if (take.uri) take.uri = reanchor(take.uri);
      }
    }
    if (project.finalVideo) {
      project.finalVideo.uri = reanchor(project.finalVideo.uri);
      project.finalVideo.poster = reanchor(project.finalVideo.poster);
    }
  } catch {
    // Paths недоступен (например, веб) — оставляем как есть
  }

  return changed;
}

// Создаёт проект my day your day с почасовыми отсечками от startHour до
// endHour включительно и записывает его всем участникам: со-авторы увидят
// проект, когда войдут в свой аккаунт, и получат приглашение-уведомление.
export async function createProject(opts: {
  owner: string;
  name: string;
  coCreators: string[];
  date: string; // «YYYY-MM-DD»
  startHour: number;
  endHour: number;
}): Promise<Project> {
  const participants = [opts.owner, ...opts.coCreators];
  const slots: Slot[] = [];
  for (let h = opts.startHour; h <= opts.endHour; h++) {
    slots.push({ label: `${h}:00`, takes: {} });
  }
  const project: Project = {
    id: `p-${Date.now()}`,
    name: opts.name.trim(),
    type: 'myday',
    owner: opts.owner,
    participants,
    date: opts.date,
    slots,
  };
  for (const user of participants) {
    const list = await getProjects(user);
    list.unshift(project);
    await AsyncStorage.setItem(key(user), JSON.stringify(list));
  }
  for (const user of opts.coCreators) {
    await addInvite(user, {
      projectId: project.id,
      projectName: project.name,
      from: opts.owner,
    });
  }
  return project;
}

async function addInvite(username: string, invite: Invite): Promise<void> {
  const raw = await AsyncStorage.getItem(inviteKey(username));
  let list: Invite[] = [];
  try {
    if (raw) list = JSON.parse(raw) as Invite[];
  } catch {
    // повреждённые данные — начинаем заново
  }
  list.push(invite);
  await AsyncStorage.setItem(inviteKey(username), JSON.stringify(list));
}

// Забирает (и очищает) недоставленные приглашения пользователя.
export async function takeInvites(username: string): Promise<Invite[]> {
  const raw = await AsyncStorage.getItem(inviteKey(username));
  if (!raw) return [];
  await AsyncStorage.removeItem(inviteKey(username));
  try {
    return JSON.parse(raw) as Invite[];
  } catch {
    return [];
  }
}

async function removeInvite(username: string, projectId: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(inviteKey(username));
    if (!raw) return;
    const rest = (JSON.parse(raw) as Invite[]).filter(
      (i) => i.projectId !== projectId
    );
    if (rest.length > 0) {
      await AsyncStorage.setItem(inviteKey(username), JSON.stringify(rest));
    } else {
      await AsyncStorage.removeItem(inviteKey(username));
    }
  } catch {
    // приглашения не критичны
  }
}

export async function getProjects(username: string): Promise<Project[]> {
  try {
    const raw = await AsyncStorage.getItem(key(username));
    if (raw) {
      const list = JSON.parse(raw) as Project[];
      const migrated = list.map((p) => migrateProject(p)).some(Boolean);
      if (migrated) await AsyncStorage.setItem(key(username), JSON.stringify(list));
      return list;
    }
  } catch {
    // повреждённые данные — пересоздаём демо
  }
  const demo = demoProjects(username);
  await AsyncStorage.setItem(key(username), JSON.stringify(demo));
  return demo;
}

export async function getProject(
  username: string,
  id: string
): Promise<Project | null> {
  const projects = await getProjects(username);
  return projects.find((p) => p.id === id) ?? null;
}

// Записывает снимок участника в слот — во все копии проекта, чтобы
// остальные участники увидели фото из своих аккаунтов.
export async function fillSlot(
  username: string,
  id: string,
  slotIndex: number,
  uri: string
): Promise<Project | null> {
  let result: Project | null = null;
  const own = await getProject(username, id);
  const holders = own ? own.participants : [username];
  for (const user of holders) {
    const projects = await getProjects(user);
    const project = projects.find((p) => p.id === id);
    if (!project || !project.slots[slotIndex]) continue;
    project.slots[slotIndex].takes[username] = { type: 'photo', uri };
    await AsyncStorage.setItem(key(user), JSON.stringify(projects));
    if (user === username) result = project;
  }
  return result;
}

// Записывает финальный ролик во все копии проекта, чтобы его увидели
// все участники. Возвращает копию проекта самого пользователя.
export async function setFinalVideo(
  username: string,
  id: string,
  video: FinalVideo
): Promise<Project | null> {
  let result: Project | null = null;
  const own = await getProject(username, id);
  const holders = own ? own.participants : [username];
  for (const user of holders) {
    const projects = await getProjects(user);
    const project = projects.find((p) => p.id === id);
    if (!project) continue;
    project.finalVideo = video;
    await AsyncStorage.setItem(key(user), JSON.stringify(projects));
    if (user === username) result = project;
  }
  return result;
}

// Удаляет проект у всех участников вместе с файлами снимков.
export async function deleteProject(username: string, id: string): Promise<void> {
  const own = await getProject(username, id);
  const holders = own ? own.participants : [username];

  if (own) {
    for (const slot of own.slots) {
      for (const take of Object.values(slot.takes)) {
        if (!take.uri) continue;
        try {
          new File(take.uri).delete();
        } catch {
          // файла уже нет — не страшно
        }
      }
    }
    for (const uri of [own.finalVideo?.uri, own.finalVideo?.poster]) {
      if (!uri) continue;
      try {
        new File(uri).delete();
      } catch {
        // файла уже нет — не страшно
      }
    }
  }

  for (const user of holders) {
    const projects = await getProjects(user);
    const rest = projects.filter((p) => p.id !== id);
    if (rest.length !== projects.length) {
      await AsyncStorage.setItem(key(user), JSON.stringify(rest));
    }
    await removeInvite(user, id);
  }
}

export function totalCount(project: Project): number {
  return project.slots.length * project.participants.length;
}

export function filledCount(project: Project): number {
  return project.slots.reduce(
    (sum, slot) =>
      sum + project.participants.filter((p) => slot.takes[p]).length,
    0
  );
}

export function isReady(project: Project): boolean {
  return filledCount(project) === totalCount(project);
}

// Индекс ближайшей отсечки, где снялись ещё не все участники, либо -1.
export function nextSlotIndex(project: Project): number {
  return project.slots.findIndex((slot) =>
    project.participants.some((p) => !slot.takes[p])
  );
}

export type SlotState = 'done' | 'open' | 'future';

// Состояние каждой отсечки: done — снялись все; open — время пришло (или
// пропущено — доснять можно); future — время ещё не наступило.
// Учитывает день съёмки: до него все отсечки future, после — open.
export function slotStates(project: Project): SlotState[] {
  const now = new Date();
  if (project.type === 'myday') {
    return project.slots.map((slot, i) => {
      if (project.participants.every((p) => slot.takes[p])) return 'done';
      const target = slotDateTime(project, i);
      if (target) return target <= now ? 'open' : 'future';
      return 'open';
    });
  }
  // countdown: отсечки идут по порядку, открыта первая незаполненная
  const next = nextSlotIndex(project);
  return project.slots.map((slot, i) => {
    if (project.participants.every((p) => slot.takes[p])) return 'done';
    return i === next ? 'open' : 'future';
  });
}

// Текст баннера: ближайшая БУДУЩАЯ отсечка, а не первая незаполненная.
export function bannerText(project: Project): string {
  if (isReady(project)) return '';
  if (project.type !== 'myday') {
    const next = nextSlotIndex(project);
    return next >= 0 ? `Next photo: ${project.slots[next].label}` : '';
  }
  // День съёмки ещё не наступил — просто говорим, когда начнётся.
  const today = toISODate(new Date());
  if (project.date && project.date > today) {
    return `Starts on ${formatDay(project.date)}`;
  }
  const now = new Date();
  let best: { label: string; mins: number } | null = null;
  let missed = false;
  for (let i = 0; i < project.slots.length; i++) {
    const slot = project.slots[i];
    if (!project.participants.some((p) => !slot.takes[p])) continue;
    const target = slotDateTime(project, i);
    if (!target) continue;
    const mins = Math.round((target.getTime() - now.getTime()) / 60000);
    if (mins > 0) {
      if (!best || mins < best.mins) best = { label: slot.label, mins };
    } else {
      missed = true;
    }
  }
  if (best) {
    const time =
      best.mins < 60
        ? `${best.mins} min`
        : `${Math.floor(best.mins / 60)} h ${best.mins % 60} min`;
    return `Next photo at ${best.label}, in ${time}`;
  }
  if (missed) return 'You can still add missed photos';
  return '';
}

// Минуты до ближайшей сегодняшней отсечки, которую пользователь ещё не снял,
// по всем проектам my day; null, если таких нет.
export function minutesToNextPhoto(
  projects: Project[],
  username: string
): number | null {
  let best: number | null = null;
  const now = new Date();
  const today = toISODate(now);
  for (const project of projects) {
    if (project.type !== 'myday') continue;
    if (project.date && project.date !== today) continue;
    for (let i = 0; i < project.slots.length; i++) {
      if (project.slots[i].takes[username]) continue;
      const target = slotDateTime(project, i);
      if (!target) continue;
      const mins = Math.round((target.getTime() - now.getTime()) / 60000);
      if (mins > 0 && (best === null || mins < best)) best = mins;
    }
  }
  return best;
}

// Случайные фото для превью-коллажа: чем полнее проект, тем больше квадратов
// с фото (>90% — 4, >60% — 3, >=40% — 2, >=10% — 1, меньше — ни одного).
// null — в проекте нет ни одного настоящего снимка (демо или пустой):
// превью рисуется по старой цветной схеме.
export function previewPhotos(project: Project): string[] | null {
  const uris: string[] = [];
  for (const slot of project.slots) {
    for (const take of Object.values(slot.takes)) {
      if (take.uri) uris.push(take.uri);
    }
  }
  if (uris.length === 0) return null;

  const ratio = filledCount(project) / totalCount(project);
  const want =
    ratio > 0.9 ? 4 : ratio > 0.6 ? 3 : ratio >= 0.4 ? 2 : ratio >= 0.1 ? 1 : 0;

  // Перемешиваем (Fisher–Yates) и берём нужное количество.
  for (let i = uris.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [uris[i], uris[j]] = [uris[j], uris[i]];
  }
  return uris.slice(0, Math.min(want, uris.length));
}

export function statusLine(project: Project): string {
  if (isReady(project)) return 'Ready to generate';
  if (project.type === 'countdown') return project.countdownLabel ?? 'upcoming';
  if (project.date && project.date > toISODate(new Date())) {
    return `Starts ${formatDay(project.date)}`;
  }
  return `${filledCount(project)} of ${totalCount(project)} photos`;
}
