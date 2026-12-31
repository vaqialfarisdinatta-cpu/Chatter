-- Chatter — skema Supabase
-- Jalankan seluruh file ini sekali di Supabase Dashboard > SQL Editor > Run.
-- Aman dijalankan ulang (idempotent sebisa mungkin).

create extension if not exists pgcrypto;

-- ============ Tabel ============
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null default '',
  avatar_url text,
  about text not null default '',
  phone text,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.contacts (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  contact_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, contact_id),
  check (owner_id <> contact_id)
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct','group')),
  title text not null default '',
  description text not null default '',
  avatar_url text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('admin','member')),
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'text' check (kind in ('text','photo','voice','sticker')),
  body text not null default '',
  media_url text,
  created_at timestamptz not null default now()
);
create index if not exists messages_conv_time_idx on public.messages(conversation_id, created_at desc);
create index if not exists participants_user_idx on public.participants(user_id);

create table if not exists public.receipts (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  delivered_at timestamptz,
  read_at timestamptz,
  primary key (message_id, user_id)
);

create table if not exists public.statuses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null default '',
  media_url text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

-- Profil kosong otomatis saat pengguna baru mendaftar.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''),
          new.raw_user_meta_data->>'avatar_url')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Perbarui updated_at percakapan saat pesan baru masuk.
create or replace function public.touch_conversation()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.conversations set updated_at = new.created_at where id = new.conversation_id;
  return new;
end $$;
drop trigger if exists on_message_created on public.messages;
create trigger on_message_created after insert on public.messages
  for each row execute function public.touch_conversation();

-- ============ Helper RLS (security definer, hindari rekursi) ============
create or replace function public.is_participant(conv uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.participants p
                 where p.conversation_id = conv and p.user_id = auth.uid());
$$;

-- ============ RPC membuat percakapan ============
create or replace function public.create_direct_conversation(other_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare conv uuid;
begin
  if auth.uid() is null or other_id = auth.uid() then raise exception 'tidak valid'; end if;
  select c.id into conv
  from public.conversations c
  join public.participants p1 on p1.conversation_id = c.id and p1.user_id = auth.uid()
  join public.participants p2 on p2.conversation_id = c.id and p2.user_id = other_id
  where c.kind = 'direct'
    and (select count(*) from public.participants p where p.conversation_id = c.id) = 2
  limit 1;
  if conv is not null then return conv; end if;
  insert into public.conversations (kind, created_by) values ('direct', auth.uid()) returning id into conv;
  insert into public.participants (conversation_id, user_id, role)
  values (conv, auth.uid(), 'member'), (conv, other_id, 'member');
  insert into public.contacts (owner_id, contact_id) values (auth.uid(), other_id)
  on conflict do nothing;
  return conv;
end $$;

create or replace function public.create_group_conversation(group_title text, member_ids uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare conv uuid; m uuid;
begin
  if auth.uid() is null then raise exception 'harus masuk dulu'; end if;
  insert into public.conversations (kind, title, created_by)
  values ('group', coalesce(nullif(trim(group_title),''),'Grup'), auth.uid()) returning id into conv;
  insert into public.participants (conversation_id, user_id, role) values (conv, auth.uid(), 'admin');
  foreach m in array coalesce(member_ids, '{}') loop
    if m <> auth.uid() then
      insert into public.participants (conversation_id, user_id) values (conv, m) on conflict do nothing;
    end if;
  end loop;
  return conv;
end $$;

-- ============ Row Level Security ============
alter table public.profiles enable row level security;
alter table public.contacts enable row level security;
alter table public.conversations enable row level security;
alter table public.participants enable row level security;
alter table public.messages enable row level security;
alter table public.receipts enable row level security;
alter table public.statuses enable row level security;

drop policy if exists "profil terlihat pengguna masuk" on public.profiles;
create policy "profil terlihat pengguna masuk" on public.profiles
  for select to authenticated using (true);
drop policy if exists "ubah profil sendiri" on public.profiles;
create policy "ubah profil sendiri" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists "buat profil sendiri" on public.profiles;
create policy "buat profil sendiri" on public.profiles
  for insert to authenticated with check (id = auth.uid());

drop policy if exists "kontak sendiri" on public.contacts;
create policy "kontak sendiri" on public.contacts
  for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "percapan peserta" on public.conversations;
create policy "percapan peserta" on public.conversations
  for select to authenticated using (public.is_participant(id));
drop policy if exists "ubah percakapan peserta" on public.conversations;
create policy "ubah percakapan peserta" on public.conversations
  for update to authenticated using (public.is_participant(id)) with check (public.is_participant(id));

drop policy if exists "peserta terlihat sesama peserta" on public.participants;
create policy "peserta terlihat sesama peserta" on public.participants
  for select to authenticated using (public.is_participant(conversation_id));

drop policy if exists "pesan peserta" on public.messages;
create policy "pesan peserta" on public.messages
  for select to authenticated using (public.is_participant(conversation_id));
drop policy if exists "kirim pesan sebagai diri sendiri" on public.messages;
create policy "kirim pesan sebagai diri sendiri" on public.messages
  for insert to authenticated
  with check (sender_id = auth.uid() and public.is_participant(conversation_id));

drop policy if exists "tanda baca peserta" on public.receipts;
create policy "tanda baca peserta" on public.receipts
  for select to authenticated using (
    exists (select 1 from public.messages m
            where m.id = message_id and public.is_participant(m.conversation_id)));
drop policy if exists "tanda baca sendiri" on public.receipts;
create policy "tanda baca sendiri" on public.receipts
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "status pengguna masuk" on public.statuses;
create policy "status pengguna masuk" on public.statuses
  for select to authenticated using (expires_at > now());
drop policy if exists "status sendiri" on public.statuses;
create policy "status sendiri" on public.statuses
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "hapus status sendiri" on public.statuses;
create policy "hapus status sendiri" on public.statuses
  for delete to authenticated using (user_id = auth.uid());

-- ============ Realtime ============
do $$
declare t text;
begin
  foreach t in array array['messages','receipts','participants','conversations','statuses'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ============ Storage foto & voice note ============
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do update set public = true;

drop policy if exists "media terlihat publik" on storage.objects;
create policy "media terlihat publik" on storage.objects
  for select using (bucket_id = 'media');
drop policy if exists "unggah media sendiri" on storage.objects;
create policy "unggah media sendiri" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "hapus media sendiri" on storage.objects;
create policy "hapus media sendiri" on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
