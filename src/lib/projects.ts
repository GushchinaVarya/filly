import { File } from 'expo-file-system';

import { getUserId } from '@/lib/auth';
import { sendPushToUsernames } from '@/lib/push';
import { mediaUrl, supabase } from '@/lib/supabase';

// Проекты хранятся в Supabase: участники видят общий проект с любых
// телефонов, снимки и финальное видео лежат в облачном хранилище.

export type ProjectType = 'myday' | 'countdown';

export type Take = {
  type: 'photo' | 'video';
  uri?: string; // ссылка на снимок в хранилище
};

export type Slot = {
  label: string; // «14:00» для my day, «2 hours before» для countdown
  takes: Record<string, Take>; // username -> снимок этого участника
};

// Готовый финальный ролик проекта: виден всем участникам в таймлайне.
export type FinalVideo = {
  uri: string; // mp4 (при генерации — локальный файл, после — ссылка)
  poster: string; // jpg первого кадра для превью
  by: string; // кто сгенерировал
  createdAt: string; // ISO-время генерации
  trackId?: string; // музыка ролика (id из lib/tracks); нет — без музыки
};

export type Project = {
  id: string;
  name: string;
  type: ProjectType;
  owner: string; // создатель проекта
  participants: string[]; // принявшие участие usernames, owner — первый
  pending: string[]; // приглашённые, ещё не ответившие на приглашение
  date?: string; // день съёмки «YYYY-MM-DD»; нет — считается сегодняшним
  // my day: IANA-пояс создателя («Europe/Moscow»), если отсечки синхронны
  // по его часам; нет — каждый участник снимает по своему местному времени.
  timeZone?: string;
  slots: Slot[];
  countdownLabel?: string; // для countdown: «in 2 days»
  eventAt?: string; // countdown: ISO-момент события
  slotOffsets?: number[]; // countdown: минуты отсечек от события (до — минус)
  finalVideo?: FinalVideo;
};

// Приглашение co-creator'у: доставляется уведомлением при входе в аккаунт.
export type Invite = {
  projectId: string;
  projectName: string;
  from: string; // username владельца
};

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

// ---------------------------------------------------------------------------
// Часовые пояса
// ---------------------------------------------------------------------------

// IANA-пояс телефона, например «Europe/Moscow».
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

// «Europe/Moscow» -> «Moscow», «America/New_York» -> «New York».
export function timeZoneCity(tz: string): string {
  return (tz.split('/').pop() ?? tz).replace(/_/g, ' ');
}

// Смещение пояса от UTC в момент ts, в миллисекундах.
function timeZoneOffset(ts: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(ts));
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second')
  );
  return asUtc - Math.floor(ts / 1000) * 1000;
}

// Момент, когда в поясе tz на часах y-m-d h:00.
function zonedDate(y: number, m: number, d: number, hour: number, tz: string): Date {
  const wall = Date.UTC(y, m - 1, d, hour, 0, 0, 0);
  try {
    let ts = wall - timeZoneOffset(wall, tz);
    // Переход на летнее/зимнее время: уточняем смещение в найденный момент.
    ts = wall - timeZoneOffset(ts, tz);
    return new Date(ts);
  } catch {
    return new Date(y, m - 1, d, hour, 0, 0, 0); // неизвестный пояс
  }
}

// Сегодняшняя дата «YYYY-MM-DD» по часам проекта: в синхронном my day —
// в поясе создателя, иначе — по телефону.
function projectToday(project: Project): string {
  if (project.type === 'myday' && project.timeZone) {
    try {
      // en-CA форматирует дату как YYYY-MM-DD
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: project.timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
    } catch {
      // неизвестный пояс — по телефону
    }
  }
  return toISODate(new Date());
}

// «7:00» — время на часах телефона; с датой, если день другой: «23:00, Nov 6».
function localTime(date: Date, project: Project): string {
  const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
  const day = toISODate(date);
  return project.date && day !== project.date ? `${time}, ${formatDay(day)}` : time;
}

export type SlotTimeLabel = {
  title: string; // «10:00» или «10:00 anna's time»
  local?: string; // «7:00 your time», если на часах зрителя другое время
};

// Подпись отсечки в ленте. В синхронном my day участники видят время
// создателя и своё местное; сам создатель — просто время (своё местное —
// только если он сейчас в другом поясе).
export function slotTimeLabel(
  project: Project,
  slotIndex: number,
  viewer: string | null
): SlotTimeLabel {
  const label = project.slots[slotIndex]?.label ?? '';
  if (project.type !== 'myday' || !project.timeZone) return { title: label };
  const isOwner = viewer === project.owner;
  const title = isOwner ? label : `${label} ${project.owner}'s time`;
  const moment = slotDateTime(project, slotIndex);
  if (!moment) return { title };
  const local = localTime(moment, project);
  return local === label ? { title } : { title, local: `${local} your time` };
}

// Момент отсечки: для my day — час дня съёмки (по часам создателя, если
// проект синхронный, иначе по часам телефона), для countdown — событие
// плюс смещение отсечки. null, если момент вычислить нельзя.
export function slotDateTime(project: Project, slotIndex: number): Date | null {
  const slot = project.slots[slotIndex];
  if (!slot) return null;
  if (project.type === 'countdown') {
    if (!project.eventAt || !project.slotOffsets) return null;
    const offset = project.slotOffsets[slotIndex];
    if (offset === undefined) return null;
    return new Date(new Date(project.eventAt).getTime() + offset * 60000);
  }
  const hour = parseInt(slot.label, 10);
  if (Number.isNaN(hour)) return null;
  const iso = project.date ?? projectToday(project);
  const [y, m, d] = iso.split('-').map(Number);
  if (project.timeZone) return zonedDate(y, m, d, hour, project.timeZone);
  return new Date(y, m - 1, d, hour, 0, 0, 0);
}

// Есть ли у отсечек проекта реальные моменты времени (напоминания, open/future
// по часам). Старые countdown-проекты без события живут по порядку отсечек.
function hasTimedSlots(project: Project): boolean {
  if (project.type === 'myday') return true;
  return Boolean(project.eventAt && project.slotOffsets);
}

// ---------------------------------------------------------------------------
// Чтение проектов с сервера
// ---------------------------------------------------------------------------

type MemberRow = {
  user_id: string;
  position: number;
  status: 'pending' | 'accepted';
  profiles: { username: string } | null;
};

type TakeRow = {
  slot_index: number;
  user_id: string;
  type: 'photo' | 'video';
  storage_path: string | null;
};

type StoredFinalVideo = {
  path: string;
  posterPath: string;
  by: string;
  createdAt: string;
  trackId?: string;
};

type ProjectRow = {
  id: string;
  name: string;
  type: ProjectType;
  date: string | null;
  time_zone: string | null;
  countdown_label: string | null;
  event_at: string | null;
  slot_labels: string[];
  slot_offsets: number[] | null;
  final_video: StoredFinalVideo | null;
  owner: { username: string } | null;
  project_members: MemberRow[];
  takes: TakeRow[];
};

const PROJECT_SELECT = `
  id, name, type, date, time_zone, countdown_label, event_at, slot_labels, slot_offsets,
  final_video,
  owner:profiles!projects_owner_id_fkey (username),
  project_members (user_id, position, status, profiles (username)),
  takes (slot_index, user_id, type, storage_path)
`;

function rowToProject(row: ProjectRow): Project {
  const members = [...row.project_members].sort((a, b) => a.position - b.position);
  const idToName = new Map(
    members.map((m) => [m.user_id, m.profiles?.username ?? ''])
  );
  // Приглашённые, но не принявшие участники в проекте не участвуют:
  // ни квадратиков в таймлайне, ни учёта в прогрессе — только после accept.
  const participants = members
    .filter((m) => m.status !== 'pending')
    .map((m) => m.profiles?.username ?? '')
    .filter(Boolean);
  const pending = members
    .filter((m) => m.status === 'pending')
    .map((m) => m.profiles?.username ?? '')
    .filter(Boolean);

  const slots: Slot[] = row.slot_labels.map((label) => ({ label, takes: {} }));
  for (const take of row.takes) {
    const username = idToName.get(take.user_id);
    const slot = slots[take.slot_index];
    if (!username || !slot) continue;
    slot.takes[username] = {
      type: take.type,
      uri: take.storage_path ? mediaUrl(take.storage_path) : undefined,
    };
  }

  const fv = row.final_video;
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    owner: row.owner?.username ?? participants[0] ?? '',
    participants,
    pending,
    date: row.date ?? undefined,
    timeZone: row.time_zone ?? undefined,
    slots,
    countdownLabel: row.countdown_label ?? undefined,
    eventAt: row.event_at ?? undefined,
    slotOffsets: row.slot_offsets ?? undefined,
    finalVideo: fv
      ? {
          uri: mediaUrl(fv.path),
          poster: mediaUrl(fv.posterPath),
          by: fv.by,
          createdAt: fv.createdAt,
          trackId: fv.trackId,
        }
      : undefined,
  };
}

export async function getProjects(_username: string): Promise<Project[]> {
  const { data, error } = await supabase
    .from('projects')
    .select(PROJECT_SELECT)
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return (data as unknown as ProjectRow[]).map(rowToProject);
}

export async function getProject(
  _username: string,
  id: string
): Promise<Project | null> {
  const { data, error } = await supabase
    .from('projects')
    .select(PROJECT_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error || !data) return null;
  return rowToProject(data as unknown as ProjectRow);
}

// ---------------------------------------------------------------------------
// Создание и изменение
// ---------------------------------------------------------------------------

// Общая часть создания проекта: запись проекта, участники, приглашения.
// Со-авторы добавляются со статусом pending: в проекте они появятся только
// после accept. Приглашение уходит push-уведомлением сразу; кому push не
// дошёл — получит локальное уведомление при следующем входе в приложение.
async function insertProject(
  opts: { owner: string; name: string; coCreators: string[] },
  fields: Record<string, unknown>
): Promise<Project> {
  const userId = await getUserId();
  if (!userId) throw new Error('Not signed in');

  const { data: created, error } = await supabase
    .from('projects')
    .insert({ name: opts.name.trim(), owner_id: userId, ...fields })
    .select('id')
    .single();
  if (error || !created) throw new Error('Could not create the project');

  // username'ы со-авторов -> id профилей
  let coProfiles: { id: string; username: string }[] = [];
  if (opts.coCreators.length > 0) {
    const { data: found } = await supabase
      .from('profiles')
      .select('id, username')
      .in('username', opts.coCreators);
    coProfiles = found ?? [];
  }

  const memberRows = [
    { project_id: created.id, user_id: userId, position: 0, status: 'accepted' },
    ...coProfiles.map((p, i) => ({
      project_id: created.id,
      user_id: p.id,
      position: i + 1,
      status: 'pending',
    })),
  ];
  const { error: memberError } = await supabase
    .from('project_members')
    .insert(memberRows);
  if (memberError) {
    await supabase.from('projects').delete().eq('id', created.id);
    throw new Error('Could not add participants');
  }

  if (coProfiles.length > 0) {
    await supabase.from('invites').insert(
      coProfiles.map((p) => ({
        project_id: created.id,
        to_user: p.id,
        from_username: opts.owner,
        project_name: opts.name.trim(),
      }))
    );

    // Push приглашённым; доставленные приглашения помечаем, чтобы не
    // дублировать их локальным уведомлением при входе.
    const sentTo = await sendPushToUsernames(
      coProfiles.map((p) => p.username),
      {
        title: 'filly',
        body: `${opts.owner} invites you to create a video together — “${opts.name.trim()}”`,
        data: { invite: true, projectId: created.id },
      }
    );
    if (sentTo.length > 0) {
      await supabase
        .from('invites')
        .update({ pushed_at: new Date().toISOString() })
        .eq('project_id', created.id)
        .in('to_user', sentTo);
    }
  }

  const project = await getProject(opts.owner, created.id);
  if (!project) throw new Error('Could not load the project');
  return project;
}

// Создаёт проект my day your day с почасовыми отсечками от startHour до
// endHour включительно. timeZone — пояс создателя для синхронного режима.
export async function createProject(opts: {
  owner: string;
  name: string;
  coCreators: string[];
  date: string; // «YYYY-MM-DD»
  startHour: number;
  endHour: number;
  timeZone?: string;
}): Promise<Project> {
  const labels: string[] = [];
  for (let h = opts.startHour; h <= opts.endHour; h++) {
    labels.push(`${h}:00`);
  }
  return insertProject(opts, {
    type: 'myday',
    date: opts.date,
    slot_labels: labels,
    ...(opts.timeZone ? { time_zone: opts.timeZone } : {}),
  });
}

// Отсечка countdown-проекта, выбранная в мастере: «5 days» до/после события.
export type CountdownUnit = 'minutes' | 'hours' | 'days' | 'months';
export type CountdownMark = { value: number; unit: CountdownUnit };

export const MAX_COUNTDOWN_MARKS = 10; // отдельно до и после события

const UNIT_SINGULAR: Record<CountdownUnit, string> = {
  minutes: 'minute',
  hours: 'hour',
  days: 'day',
  months: 'month',
};

// «5 days before», «1 hour after» — подписи отсечек в таймлайне и на видео.
export function markLabel(
  mark: CountdownMark,
  direction: 'before' | 'after'
): string {
  const unit = mark.value === 1 ? UNIT_SINGULAR[mark.unit] : mark.unit;
  return `${mark.value} ${unit} ${direction}`;
}

// Момент отсечки: месяцы считаются по календарю, остальное — точным сдвигом.
function markDate(
  event: Date,
  mark: CountdownMark,
  direction: 'before' | 'after'
): Date {
  const sign = direction === 'before' ? -1 : 1;
  if (mark.unit === 'months') {
    const d = new Date(event);
    d.setMonth(d.getMonth() + sign * mark.value);
    return d;
  }
  const minutes =
    mark.unit === 'minutes'
      ? mark.value
      : mark.unit === 'hours'
        ? mark.value * 60
        : mark.value * 1440;
  return new Date(event.getTime() + sign * minutes * 60000);
}

// Создаёт countdown-проект: отсечки до события, кадр самого события с подписью
// пользователя и отсечки после. Слоты хранятся по возрастанию времени, их
// моменты — как смещения в минутах от события.
export async function createCountdownProject(opts: {
  owner: string;
  name: string;
  coCreators: string[];
  eventAt: Date;
  eventLabel: string;
  before: CountdownMark[];
  after: CountdownMark[];
}): Promise<Project> {
  type Entry = { label: string; offset: number };
  const entries: Entry[] = [{ label: opts.eventLabel.trim(), offset: 0 }];
  const add = (mark: CountdownMark, direction: 'before' | 'after') => {
    const offset = Math.round(
      (markDate(opts.eventAt, mark, direction).getTime() -
        opts.eventAt.getTime()) /
        60000
    );
    // Совпавшие моменты (например, «60 minutes» и «1 hour») не дублируем.
    if (entries.some((e) => e.offset === offset)) return;
    entries.push({ label: markLabel(mark, direction), offset });
  };
  opts.before.slice(0, MAX_COUNTDOWN_MARKS).forEach((m) => add(m, 'before'));
  opts.after.slice(0, MAX_COUNTDOWN_MARKS).forEach((m) => add(m, 'after'));
  entries.sort((a, b) => a.offset - b.offset);

  return insertProject(opts, {
    type: 'countdown',
    event_at: opts.eventAt.toISOString(),
    slot_labels: entries.map((e) => e.label),
    slot_offsets: entries.map((e) => e.offset),
  });
}

// Забирает (и очищает) приглашения пользователя, до которых push не дошёл:
// они показываются локальным уведомлением при входе в приложение.
export async function takeInvites(_username: string): Promise<Invite[]> {
  const { data } = await supabase
    .from('invites')
    .select('id, project_id, project_name, from_username')
    .is('pushed_at', null);
  if (!data || data.length === 0) return [];
  await supabase
    .from('invites')
    .delete()
    .in('id', data.map((i) => i.id));
  return data.map((i) => ({
    projectId: i.project_id,
    projectName: i.project_name,
    from: i.from_username,
  }));
}

// ---------------------------------------------------------------------------
// Приглашения: дедлайн и ответ
// ---------------------------------------------------------------------------

// До какого момента приглашение можно принять: для my day — последняя
// временная отсечка, для countdown — момент события. null — без дедлайна
// (старые countdown-проекты без события).
export function inviteDeadline(project: Project): Date | null {
  if (project.type === 'countdown') {
    return project.eventAt ? new Date(project.eventAt) : null;
  }
  return slotDateTime(project, project.slots.length - 1);
}

export function inviteExpired(project: Project): boolean {
  const deadline = inviteDeadline(project);
  return deadline !== null && deadline.getTime() <= Date.now();
}

export type InviteResponse = 'accepted' | 'declined' | 'expired';

// Ответ на приглашение. Принять можно только до дедлайна; после него (а
// также при decline) пользователь убирается из проекта. Владельцу уходит
// push о принятом или отклонённом приглашении.
export async function respondToInvite(
  username: string,
  project: Project,
  accept: boolean
): Promise<InviteResponse> {
  const userId = await getUserId();
  if (!userId) throw new Error('Not signed in');

  const expired = accept && inviteExpired(project);
  if (accept && !expired) {
    const { error } = await supabase
      .from('project_members')
      .update({ status: 'accepted' })
      .eq('project_id', project.id)
      .eq('user_id', userId);
    if (error) throw new Error('Could not accept the invite');
  } else {
    await supabase
      .from('project_members')
      .delete()
      .eq('project_id', project.id)
      .eq('user_id', userId);
  }

  // Недоставленное уведомление-приглашение больше не нужно.
  await supabase.from('invites').delete().eq('project_id', project.id);

  const result: InviteResponse = expired
    ? 'expired'
    : accept
      ? 'accepted'
      : 'declined';
  if (result !== 'expired' && project.owner && project.owner !== username) {
    await sendPushToUsernames([project.owner], {
      title: 'filly',
      body:
        result === 'accepted'
          ? `${username} accepted your invitation to “${project.name}”`
          : `${username} declined your invitation to “${project.name}”`,
      data: { projectId: project.id },
    });
  }
  return result;
}

// Загружает локальный файл в хранилище и возвращает путь в бакете.
async function uploadMedia(
  localUri: string,
  path: string,
  contentType: string
): Promise<void> {
  const bytes = await new File(localUri).arrayBuffer();
  // Без upsert: пути всегда уникальны (Date.now в имени), а повторная
  // запись потребовала бы select/update-политик Storage сверх insert.
  const { error } = await supabase.storage
    .from('media')
    .upload(path, bytes, { contentType });
  if (error) throw new Error('Upload failed');
}

async function removeMedia(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  try {
    await supabase.storage.from('media').remove(paths);
  } catch {
    // старые файлы не критичны
  }
}

// Записывает снимок участника в слот: файл уходит в хранилище, и остальные
// участники увидят фото со своих телефонов.
export async function fillSlot(
  username: string,
  id: string,
  slotIndex: number,
  uri: string
): Promise<Project | null> {
  const userId = await getUserId();
  if (!userId) return null;

  const { data: existing } = await supabase
    .from('takes')
    .select('storage_path')
    .eq('project_id', id)
    .eq('slot_index', slotIndex)
    .eq('user_id', userId)
    .maybeSingle();

  const path = `${id}/slot${slotIndex}-${userId}-${Date.now()}.jpg`;
  await uploadMedia(uri, path, 'image/jpeg');

  const { error } = await supabase.from('takes').upsert({
    project_id: id,
    slot_index: slotIndex,
    user_id: userId,
    type: 'photo',
    storage_path: path,
  });
  if (error) {
    await removeMedia([path]);
    return null;
  }

  if (existing?.storage_path && existing.storage_path !== path) {
    await removeMedia([existing.storage_path]);
  }
  return getProject(username, id);
}

// Загружает финальный ролик в хранилище — его увидят все участники.
export async function setFinalVideo(
  username: string,
  id: string,
  video: FinalVideo
): Promise<Project | null> {
  const { data: current } = await supabase
    .from('projects')
    .select('final_video')
    .eq('id', id)
    .maybeSingle();
  const old = (current?.final_video ?? null) as StoredFinalVideo | null;

  const stamp = Date.now();
  const videoPath = `${id}/final-${stamp}.mp4`;
  const posterPath = `${id}/final-${stamp}-poster.jpg`;
  await uploadMedia(video.uri, videoPath, 'video/mp4');
  await uploadMedia(video.poster, posterPath, 'image/jpeg');

  const stored: StoredFinalVideo = {
    path: videoPath,
    posterPath,
    by: video.by,
    createdAt: video.createdAt,
    trackId: video.trackId,
  };
  const { error } = await supabase
    .from('projects')
    .update({ final_video: stored })
    .eq('id', id);
  if (error) {
    await removeMedia([videoPath, posterPath]);
    return null;
  }

  if (old) await removeMedia([old.path, old.posterPath]);
  return getProject(username, id);
}

// Удаляет проект у всех участников вместе с файлами в хранилище.
// Право на удаление проверяет сервер: это может сделать только владелец.
export async function deleteProject(_username: string, id: string): Promise<void> {
  try {
    const { data: files } = await supabase.storage.from('media').list(id);
    if (files && files.length > 0) {
      await removeMedia(files.map((f) => `${id}/${f.name}`));
    }
  } catch {
    // файлы подчистим в другой раз — главное удалить проект
  }
  await supabase.from('projects').delete().eq('id', id);
}

// ---------------------------------------------------------------------------
// Чистые помощники (не ходят в сеть)
// ---------------------------------------------------------------------------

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
  if (hasTimedSlots(project)) {
    return project.slots.map((slot, i) => {
      if (project.participants.every((p) => slot.takes[p])) return 'done';
      const target = slotDateTime(project, i);
      if (target) return target <= now ? 'open' : 'future';
      return 'open';
    });
  }
  // старый countdown без момента события: открыта первая незаполненная
  const next = nextSlotIndex(project);
  return project.slots.map((slot, i) => {
    if (project.participants.every((p) => slot.takes[p])) return 'done';
    return i === next ? 'open' : 'future';
  });
}

// «32 min» / «3 h 10 min» / «2 d 5 h» — сколько осталось до момента.
export function formatWait(mins: number): string {
  if (mins < 60) return `${mins} min`;
  if (mins < 1440) return `${Math.floor(mins / 60)} h ${mins % 60} min`;
  return `${Math.floor(mins / 1440)} d ${Math.floor((mins % 1440) / 60)} h`;
}

// Текст баннера: ближайшая БУДУЩАЯ отсечка, а не первая незаполненная.
export function bannerText(project: Project): string {
  if (isReady(project)) return '';
  if (!hasTimedSlots(project)) {
    const next = nextSlotIndex(project);
    return next >= 0 ? `Next photo: ${project.slots[next].label}` : '';
  }
  // День съёмки ещё не наступил — просто говорим, когда начнётся.
  const today = projectToday(project);
  if (project.type === 'myday' && project.date && project.date > today) {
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
      // В синхронном проекте — время на часах зрителя.
      const label = project.timeZone ? localTime(target, project) : slot.label;
      if (!best || mins < best.mins) best = { label, mins };
    } else {
      missed = true;
    }
  }
  if (best) {
    const time = formatWait(best.mins);
    return project.type === 'myday'
      ? `Next photo at ${best.label}, in ${time}`
      : `Next photo: ${best.label}, in ${time}`;
  }
  if (missed) return 'You can still add missed photos';
  return '';
}

// Минуты до ближайшей отсечки в ближайшие сутки, которую пользователь ещё
// не снял: сегодняшние my day и countdown-отсечки; null, если таких нет.
export function minutesToNextPhoto(
  projects: Project[],
  username: string
): number | null {
  let best: number | null = null;
  const now = new Date();
  const today = toISODate(now);
  for (const project of projects) {
    // Не принятые приглашения не торопят с фото.
    if (project.pending.includes(username)) continue;
    if (project.type === 'myday') {
      if (project.date && project.date !== (project.timeZone ? projectToday(project) : today)) {
        continue;
      }
    } else if (!hasTimedSlots(project)) {
      continue;
    }
    for (let i = 0; i < project.slots.length; i++) {
      if (project.slots[i].takes[username]) continue;
      const target = slotDateTime(project, i);
      if (!target) continue;
      const mins = Math.round((target.getTime() - now.getTime()) / 60000);
      if (mins <= 0 || mins >= 1440) continue; // дальние отсечки не торопят
      if (best === null || mins < best) best = mins;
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
  if (project.type === 'countdown') {
    if (!project.eventAt) return project.countdownLabel ?? 'upcoming';
    const mins = Math.round(
      (new Date(project.eventAt).getTime() - Date.now()) / 60000
    );
    if (mins > 0) return `Event in ${formatWait(mins)}`;
    return `${filledCount(project)} of ${totalCount(project)} photos`;
  }
  if (project.date && project.date > projectToday(project)) {
    return `Starts ${formatDay(project.date)}`;
  }
  return `${filledCount(project)} of ${totalCount(project)} photos`;
}
