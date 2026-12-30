-- Схема Filly для Supabase. Выполняется целиком в SQL Editor
-- (Dashboard → SQL Editor → New query → вставить → Run).
-- Повторный запуск безопасен: всё создаётся через if not exists / or replace.

create extension if not exists citext;

-- ---------------------------------------------------------------------------
-- Таблицы
-- ---------------------------------------------------------------------------

-- Профиль пользователя: username уникален без учёта регистра.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username citext not null unique,
  email text not null,
  push_token text, -- Expo-push-токен телефона, на котором выполнен вход
  created_at timestamptz not null default now()
);

-- Для баз, созданных до появления push-уведомлений.
alter table public.profiles add column if not exists push_token text;

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null default 'myday' check (type in ('myday', 'countdown')),
  owner_id uuid not null references public.profiles (id),
  date date,
  time_zone text,             -- my day: IANA-пояс создателя, если отсечки
                              -- синхронны по его часам; null — у каждого свои
  countdown_label text,
  event_at timestamptz,       -- countdown: момент события
  slot_labels jsonb not null, -- ["9:00", ...] или ["5 days before", ...]
  slot_offsets jsonb,         -- countdown: минуты отсечек от события, [-7200, 0, 60]
  final_video jsonb,          -- {path, posterPath, by, createdAt}
  created_at timestamptz not null default now()
);

-- Для баз, созданных до появления countdown-проектов.
alter table public.projects add column if not exists event_at timestamptz;
alter table public.projects add column if not exists slot_offsets jsonb;
-- Для баз, созданных до синхронизации по поясу создателя.
alter table public.projects add column if not exists time_zone text;

create table if not exists public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  position int not null default 0, -- порядок участников, владелец = 0
  -- pending: приглашён, но ещё не принял приглашение; accepted: участвует.
  status text not null default 'accepted'
    check (status in ('pending', 'accepted')),
  primary key (project_id, user_id)
);

-- Для баз, созданных до появления accept/decline у приглашений.
alter table public.project_members add column if not exists status text
  not null default 'accepted' check (status in ('pending', 'accepted'));

-- Снимок участника в отсечке проекта.
create table if not exists public.takes (
  project_id uuid not null references public.projects (id) on delete cascade,
  slot_index int not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null default 'photo' check (type in ('photo', 'video')),
  storage_path text, -- путь в бакете media
  created_at timestamptz not null default now(),
  primary key (project_id, slot_index, user_id)
);

-- Реакции на фото участника: один эмодзи от каждого участника на снимок
-- (повторный выбор заменяет реакцию). Строка удаляется вместе со снимком.
create table if not exists public.take_reactions (
  project_id uuid not null,
  slot_index int not null,
  take_user_id uuid not null, -- автор фото
  user_id uuid not null,      -- кто поставил реакцию
  emoji text not null check (emoji in ('😍', '😀', '😢', '👍', '❤️')),
  created_at timestamptz not null default now(),
  primary key (project_id, slot_index, take_user_id, user_id),
  constraint take_reactions_take_fkey foreign key (project_id, slot_index, take_user_id)
    references public.takes (project_id, slot_index, user_id) on delete cascade,
  constraint take_reactions_user_fkey foreign key (user_id)
    references public.profiles (id) on delete cascade
);

-- Комментарии к фото участника, до 256 символов.
create table if not exists public.take_comments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  slot_index int not null,
  take_user_id uuid not null, -- автор фото
  user_id uuid not null,      -- автор комментария
  body text not null check (char_length(btrim(body)) between 1 and 256),
  created_at timestamptz not null default now(),
  constraint take_comments_take_fkey foreign key (project_id, slot_index, take_user_id)
    references public.takes (project_id, slot_index, user_id) on delete cascade,
  constraint take_comments_user_fkey foreign key (user_id)
    references public.profiles (id) on delete cascade
);

create index if not exists take_comments_project_idx
  on public.take_comments (project_id, created_at);

-- Очередь уведомлений-приглашений: pushed_at заполняется, когда push ушёл
-- на телефон адресата; строки без pushed_at доставляются локальным
-- уведомлением при входе (и удаляются). Статус самого приглашения живёт
-- в project_members.status.
create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  to_user uuid not null references public.profiles (id) on delete cascade,
  from_username text not null,
  project_name text not null,
  pushed_at timestamptz, -- когда ушёл push; null — push не доставлен
  created_at timestamptz not null default now()
);

-- Для баз, созданных до появления push-уведомлений.
alter table public.invites add column if not exists pushed_at timestamptz;

-- ---------------------------------------------------------------------------
-- Функции
-- ---------------------------------------------------------------------------

-- Профиль создаётся автоматически при регистрации: username приходит
-- в raw_user_meta_data от supabase.auth.signUp(options.data.username).
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username, email)
  values (new.id, new.raw_user_meta_data ->> 'username', new.email);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Принявший ли участие текущий пользователь в проекте (security definer,
-- чтобы политики могли проверять членство без рекурсии RLS). Приглашённые
-- со статусом pending участниками НЕ считаются: ни фото, ни записи.
create or replace function public.is_member(p uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from project_members
    where project_id = p and user_id = auth.uid() and status = 'accepted'
  );
$$;

-- Приглашён ли текущий пользователь в проект (любой статус): даёт
-- приглашённому читать строку проекта для карточки Accept / Decline.
create or replace function public.is_invited(p uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from project_members
    where project_id = p and user_id = auth.uid()
  );
$$;

-- Вход по username: приложение получает email и логинится через Auth.
create or replace function public.email_for_login(login_input text)
returns text
language sql stable security definer set search_path = public as $$
  select email from profiles
  where username = login_input::citext or lower(email) = lower(login_input)
  limit 1;
$$;

create or replace function public.username_taken(name_input text)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where username = name_input::citext);
$$;

create or replace function public.email_exists(mail_input text)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where lower(email) = lower(mail_input));
$$;

grant execute on function public.email_for_login(text) to anon, authenticated;
grant execute on function public.username_taken(text) to anon, authenticated;
grant execute on function public.email_exists(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Гранты: PostgREST ходит в базу от ролей anon/authenticated. Без table-level
-- грантов запросы падают с "permission denied" ещё до проверки политик RLS
-- (в новых проектах Supabase гранты на свои таблицы не выдаются автоматически).
-- ---------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, update, delete on public.project_members to authenticated;
grant select, insert, update, delete on public.takes to authenticated;
grant select, insert, update, delete on public.invites to authenticated;
grant select, insert, update, delete on public.take_reactions to authenticated;
grant select, insert, delete on public.take_comments to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.takes enable row level security;
alter table public.invites enable row level security;
alter table public.take_reactions enable row level security;
alter table public.take_comments enable row level security;

-- Профили видны всем вошедшим: нужны для поиска со-авторов.
drop policy if exists "profiles select" on public.profiles;
create policy "profiles select" on public.profiles
  for select to authenticated using (true);

drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles
  for update to authenticated using (id = auth.uid());

-- Проекты: видят участники (приглашённым строка нужна для карточки
-- приглашения), создаёт владелец, финальное видео пишет любой принявший
-- участник, удаляет только владелец.
drop policy if exists "projects select" on public.projects;
create policy "projects select" on public.projects
  for select to authenticated
  using (owner_id = auth.uid() or public.is_invited(id));

drop policy if exists "projects insert" on public.projects;
create policy "projects insert" on public.projects
  for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists "projects update" on public.projects;
create policy "projects update" on public.projects
  for update to authenticated using (public.is_member(id));

drop policy if exists "projects delete" on public.projects;
create policy "projects delete" on public.projects
  for delete to authenticated using (owner_id = auth.uid());

-- Участников видят участники; добавляет владелец проекта при создании.
drop policy if exists "members select" on public.project_members;
create policy "members select" on public.project_members
  for select to authenticated
  using (user_id = auth.uid() or public.is_member(project_id));

drop policy if exists "members insert" on public.project_members;
create policy "members insert" on public.project_members
  for insert to authenticated
  with check (exists (
    select 1 from public.projects p
    where p.id = project_id and p.owner_id = auth.uid()
  ));

-- Своё членство можно изменить (accept: pending -> accepted) и удалить
-- (decline приглашения или выход из проекта).
drop policy if exists "members update own" on public.project_members;
create policy "members update own" on public.project_members
  for update to authenticated using (user_id = auth.uid());

drop policy if exists "members delete own" on public.project_members;
create policy "members delete own" on public.project_members
  for delete to authenticated using (user_id = auth.uid());

-- Снимки видят участники; каждый пишет только свои.
drop policy if exists "takes select" on public.takes;
create policy "takes select" on public.takes
  for select to authenticated using (public.is_member(project_id));

drop policy if exists "takes insert" on public.takes;
create policy "takes insert" on public.takes
  for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(project_id));

drop policy if exists "takes update" on public.takes;
create policy "takes update" on public.takes
  for update to authenticated using (user_id = auth.uid());

drop policy if exists "takes delete" on public.takes;
create policy "takes delete" on public.takes
  for delete to authenticated using (user_id = auth.uid());

-- Реакции и комментарии: видят и оставляют только принявшие участники
-- проекта (не приглашённые и не посторонние); каждый правит только свои.
drop policy if exists "reactions select" on public.take_reactions;
create policy "reactions select" on public.take_reactions
  for select to authenticated using (public.is_member(project_id));

drop policy if exists "reactions insert" on public.take_reactions;
create policy "reactions insert" on public.take_reactions
  for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(project_id));

drop policy if exists "reactions update" on public.take_reactions;
create policy "reactions update" on public.take_reactions
  for update to authenticated
  using (user_id = auth.uid() and public.is_member(project_id))
  with check (user_id = auth.uid() and public.is_member(project_id));

drop policy if exists "reactions delete" on public.take_reactions;
create policy "reactions delete" on public.take_reactions
  for delete to authenticated using (user_id = auth.uid());

drop policy if exists "comments select" on public.take_comments;
create policy "comments select" on public.take_comments
  for select to authenticated using (public.is_member(project_id));

drop policy if exists "comments insert" on public.take_comments;
create policy "comments insert" on public.take_comments
  for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(project_id));

drop policy if exists "comments delete" on public.take_comments;
create policy "comments delete" on public.take_comments
  for delete to authenticated using (user_id = auth.uid());

-- Приглашения: создаёт владелец проекта, читает и удаляет адресат.
drop policy if exists "invites select" on public.invites;
create policy "invites select" on public.invites
  for select to authenticated using (to_user = auth.uid());

drop policy if exists "invites insert" on public.invites;
create policy "invites insert" on public.invites
  for insert to authenticated
  with check (exists (
    select 1 from public.projects p
    where p.id = project_id and p.owner_id = auth.uid()
  ));

drop policy if exists "invites delete" on public.invites;
create policy "invites delete" on public.invites
  for delete to authenticated using (to_user = auth.uid());

-- Владелец проекта помечает приглашение доставленным (pushed_at),
-- когда push ушёл на телефон адресата.
drop policy if exists "invites update" on public.invites;
create policy "invites update" on public.invites
  for update to authenticated
  using (exists (
    select 1 from public.projects p
    where p.id = project_id and p.owner_id = auth.uid()
  ));

-- ---------------------------------------------------------------------------
-- Хранилище файлов: публичный бакет media, писать могут только участники
-- проекта (первая папка пути = id проекта).
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

-- select нужен участникам для list()/remove() при очистке файлов проекта
-- (читать сами файлы можно и без него — бакет публичный).
drop policy if exists "media select" on storage.objects;
create policy "media select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'media'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "media insert" on storage.objects;
create policy "media insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "media update" on storage.objects;
create policy "media update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'media'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "media delete" on storage.objects;
create policy "media delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'media'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );
