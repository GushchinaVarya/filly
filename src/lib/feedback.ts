import { getSession, getUserId } from '@/lib/auth';
import { sendPushToUsernames } from '@/lib/push';
import { supabase } from '@/lib/supabase';

// Реакции и комментарии к фото проекта. Оставлять и видеть их могут только
// участники, принявшие приглашение, — это проверяет сервер (RLS в schema.sql).

export const REACTIONS = ['😍', '😀', '😢', '👍', '❤️'] as const;
export type Reaction = (typeof REACTIONS)[number];

export const COMMENT_MAX = 256;

export type PhotoComment = {
  id: string;
  author: string; // username автора комментария
  body: string;
  createdAt: string;
};

export type PhotoFeedback = {
  reactions: Record<string, Reaction>; // username -> его реакция
  comments: PhotoComment[]; // от старых к новым
};

// Ключ фото: отсечка + автор фото.
export function photoKey(slotIndex: number, takeUser: string): string {
  return `${slotIndex}:${takeUser}`;
}

export type ProjectFeedback = Record<string, PhotoFeedback>;

export const EMPTY_FEEDBACK: PhotoFeedback = { reactions: {}, comments: [] };

type ReactionRow = {
  slot_index: number;
  take_user_id: string;
  emoji: Reaction;
  user: { username: string } | null;
};

type CommentRow = {
  id: string;
  slot_index: number;
  take_user_id: string;
  body: string;
  created_at: string;
  user: { username: string } | null;
};

// id профилей участников проекта -> username (для автора фото).
async function memberNames(projectId: string): Promise<Map<string, string>> {
  const { data } = await supabase
    .from('project_members')
    .select('user_id, profiles (username)')
    .eq('project_id', projectId);
  const rows = (data ?? []) as unknown as {
    user_id: string;
    profiles: { username: string } | null;
  }[];
  return new Map(rows.map((r) => [r.user_id, r.profiles?.username ?? '']));
}

async function userIdFor(username: string): Promise<string | null> {
  const { data } = await supabase
    .from('profiles')
    .select('id')
    .eq('username', username)
    .maybeSingle();
  return data?.id ?? null;
}

function bucket(map: ProjectFeedback, key: string): PhotoFeedback {
  if (!map[key]) map[key] = { reactions: {}, comments: [] };
  return map[key];
}

// Все реакции и комментарии проекта одним заходом.
export async function getProjectFeedback(projectId: string): Promise<ProjectFeedback> {
  const [names, reactionsRes, commentsRes] = await Promise.all([
    memberNames(projectId),
    supabase
      .from('take_reactions')
      .select('slot_index, take_user_id, emoji, user:profiles!take_reactions_user_fkey (username)')
      .eq('project_id', projectId),
    supabase
      .from('take_comments')
      .select(
        'id, slot_index, take_user_id, body, created_at, user:profiles!take_comments_user_fkey (username)'
      )
      .eq('project_id', projectId)
      .order('created_at', { ascending: true }),
  ]);

  const result: ProjectFeedback = {};
  for (const r of (reactionsRes.data ?? []) as unknown as ReactionRow[]) {
    const takeUser = names.get(r.take_user_id);
    const by = r.user?.username;
    if (!takeUser || !by) continue;
    bucket(result, photoKey(r.slot_index, takeUser)).reactions[by] = r.emoji;
  }
  for (const c of (commentsRes.data ?? []) as unknown as CommentRow[]) {
    const takeUser = names.get(c.take_user_id);
    if (!takeUser) continue;
    bucket(result, photoKey(c.slot_index, takeUser)).comments.push({
      id: c.id,
      author: c.user?.username ?? '',
      body: c.body,
      createdAt: c.created_at,
    });
  }
  return result;
}

// Push автору фото о новой реакции или комментарии. Себе не шлём.
// Нажатие на уведомление откроет это фото в проекте.
async function notifyPhotoAuthor(
  projectId: string,
  projectName: string,
  slotIndex: number,
  takeUser: string,
  body: (me: string) => string
): Promise<void> {
  try {
    const me = await getSession();
    if (!me || me.toLowerCase() === takeUser.toLowerCase()) return;
    await sendPushToUsernames([takeUser], {
      title: projectName,
      body: body(me),
      data: { projectId, photoSlot: slotIndex, photoUser: takeUser },
    });
  } catch {
    // push — бонус, реакция или комментарий уже сохранены
  }
}

// Ставит реакцию на фото (заменяет прежнюю); null — снимает реакцию.
export async function setReaction(
  projectId: string,
  projectName: string,
  slotIndex: number,
  takeUser: string,
  emoji: Reaction | null
): Promise<boolean> {
  const [me, takeUserId] = await Promise.all([getUserId(), userIdFor(takeUser)]);
  if (!me || !takeUserId) return false;
  const match = {
    project_id: projectId,
    slot_index: slotIndex,
    take_user_id: takeUserId,
    user_id: me,
  };
  if (emoji === null) {
    const { error } = await supabase.from('take_reactions').delete().match(match);
    return !error;
  }
  const { error } = await supabase
    .from('take_reactions')
    .upsert({ ...match, emoji, created_at: new Date().toISOString() });
  if (error) return false;
  notifyPhotoAuthor(projectId, projectName, slotIndex, takeUser, (me) =>
    `${me} reacted ${emoji} to your photo`
  );
  return true;
}

export async function addComment(
  projectId: string,
  projectName: string,
  slotIndex: number,
  takeUser: string,
  body: string
): Promise<boolean> {
  const text = body.trim().slice(0, COMMENT_MAX);
  if (!text) return false;
  const [me, takeUserId] = await Promise.all([getUserId(), userIdFor(takeUser)]);
  if (!me || !takeUserId) return false;
  const { error } = await supabase.from('take_comments').insert({
    project_id: projectId,
    slot_index: slotIndex,
    take_user_id: takeUserId,
    user_id: me,
    body: text,
  });
  if (error) return false;
  notifyPhotoAuthor(projectId, projectName, slotIndex, takeUser, (me) =>
    `${me} commented on your photo: “${text}”`
  );
  return true;
}

// Удалить можно только свой комментарий (проверяет сервер).
export async function deleteComment(id: string): Promise<boolean> {
  const { error } = await supabase.from('take_comments').delete().eq('id', id);
  return !error;
}
