-- Highway Drive: accounts, and the money that is kept for them.
--
-- Paste all of it into the SQL Editor of the Supabase project and press Run. It can be run again at any time: it adds what is
-- missing and replaces the functions, and never touches what players have.
--
-- Nobody but the game's own server (api/account.js, with the secret key) gets at any of this. Row level security is on for every
-- table and there is no policy that lets anybody in, and the two roles that browsers use have no rights here at all.

-- --- Tables ---------------------------------------------------------------------------------------------------------------

-- One row for each account. Passwords are not here: Supabase Auth keeps them, in auth.users.
create table if not exists public.hd_players (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  -- The name in small letters, so that nobody can take the same one with other capitals
  name_key text not null unique,
  -- What Supabase Auth knows the player by: a made-up address that no mail can reach
  login text not null unique,
  -- SET THIS TO TRUE TO BAN SOMEBODY. Nothing else ever does.
  banned boolean not null default false,
  bank double precision not null default 0 check (bank >= 0 and bank <= 1e12),
  -- Everything else in the save: cars, upgrades, goals, settings
  save jsonb not null,
  -- What only the server remembers
  hidden jsonb not null default '{}'::jsonb,
  -- A fingerprint of the recovery code, never the code
  recovery_hash text not null,
  -- The one window in which the account is being played, and the last bundle that came from it
  seat uuid not null default gen_random_uuid(),
  seq integer not null default 0,
  -- Up to when driving has been paid
  clock timestamptz not null default now(),
  -- Goes up with every change, so that two at once cannot undo each other
  rev bigint not null default 0,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);

-- Who is signed in. Only a fingerprint of what the browser holds.
create table if not exists public.hd_sessions (
  token_hash text primary key,
  player uuid not null references public.hd_players (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '60 days'
);
create index if not exists hd_sessions_player on public.hd_sessions (player);

-- What looked impossible: one row for each kind of thing, player and day, with how often it happened. Players are not told.
create table if not exists public.hd_flags (
  player uuid not null references public.hd_players (id) on delete cascade,
  day date not null default current_date,
  kind text not null,
  name text not null,
  times integer not null default 1,
  detail jsonb not null default '{}'::jsonb,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  -- For your own use
  reviewed boolean not null default false,
  note text,
  primary key (player, day, kind)
);
create index if not exists hd_flags_last on public.hd_flags (last_at desc);

-- What was earned, spent and driven in each hour, to judge a flag by.
create table if not exists public.hd_hours (
  player uuid not null references public.hd_players (id) on delete cascade,
  hour timestamptz not null,
  earned double precision not null default 0,
  spent double precision not null default 0,
  metres double precision not null default 0,
  seconds double precision not null default 0,
  primary key (player, hour)
);

-- How often somebody tried to sign in. Keys are fingerprints, and go once their time is over.
create table if not exists public.hd_attempts (
  key text primary key,
  count integer not null default 1,
  until timestamptz not null
);
create index if not exists hd_attempts_until on public.hd_attempts (until);

-- --- Who may do what ------------------------------------------------------------------------------------------------------

alter table public.hd_players enable row level security;
alter table public.hd_sessions enable row level security;
alter table public.hd_flags enable row level security;
alter table public.hd_hours enable row level security;
alter table public.hd_attempts enable row level security;

revoke all on public.hd_players, public.hd_sessions, public.hd_flags, public.hd_hours, public.hd_attempts from public, anon, authenticated;
grant usage on schema public to service_role;
grant select, insert, update, delete on public.hd_players, public.hd_sessions, public.hd_flags, public.hd_hours, public.hd_attempts to service_role;

-- --- Functions, all of them for the server only ---------------------------------------------------------------------------

-- Counts one more try. Gives whether it is still allowed.
create or replace function public.hd_attempt(p_key text, p_limit integer, p_seconds integer) returns boolean
language plpgsql set search_path = '' as $$
declare tries integer;
begin
  delete from public.hd_attempts where until < now() and key <> p_key;
  insert into public.hd_attempts as a (key, count, until) values (p_key, 1, now() + make_interval(secs => p_seconds))
  on conflict (key) do update set
    count = case when a.until < now() then 1 else a.count + 1 end,
    until = case when a.until < now() then excluded.until else a.until end
  returning count into tries;
  return tries <= p_limit;
end $$;

create or replace function public.hd_forgive(p_key text) returns void
language sql set search_path = '' as $$
  delete from public.hd_attempts where key = p_key;
$$;

create or replace function public.hd_flag(p_player uuid, p_flags jsonb) returns void
language sql set search_path = '' as $$
  insert into public.hd_flags as f (player, kind, name, detail)
  select p_player, one ->> 'kind', p.name, coalesce(one -> 'detail', '{}'::jsonb)
  from jsonb_array_elements(p_flags) as one join public.hd_players p on p.id = p_player
  on conflict (player, day, kind) do update set times = f.times + 1, detail = excluded.detail, last_at = now();
$$;

-- Starts a session, and ends the oldest ones of somebody who has more than ten.
create or replace function public.hd_enter(p_player uuid, p_token text) returns void
language plpgsql set search_path = '' as $$
begin
  delete from public.hd_sessions where expires_at < now();
  insert into public.hd_sessions (token_hash, player) values (p_token, p_player);
  delete from public.hd_sessions where player = p_player and token_hash not in (
    select token_hash from public.hd_sessions where player = p_player order by created_at desc limit 10);
end $$;

-- A new account, with the save from the browser. Gives false if the name is taken.
create or replace function public.hd_signup(
  p_player uuid, p_name text, p_login text, p_recovery text, p_bank double precision, p_save jsonb, p_token text, p_flags jsonb
) returns boolean
language plpgsql set search_path = '' as $$
begin
  insert into public.hd_players (id, name, name_key, login, recovery_hash, bank, save)
  values (p_player, p_name, lower(p_name), p_login, p_recovery, p_bank, p_save)
  on conflict (name_key) do nothing;
  if not found then return false; end if;
  perform public.hd_enter(p_player, p_token);
  perform public.hd_flag(p_player, p_flags);
  return true;
end $$;

create or replace function public.hd_find(p_name text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', id, 'name', name, 'login', login, 'banned', banned)
  from public.hd_players where name_key = lower(p_name);
$$;

-- The account that a browser is signed in to, or nothing.
create or replace function public.hd_read(p_token text) returns jsonb
language plpgsql set search_path = '' as $$
declare found_row jsonb;
begin
  select jsonb_build_object(
    'id', p.id, 'name', p.name, 'login', p.login, 'banned', p.banned, 'bank', p.bank, 'save', p.save, 'hidden', p.hidden,
    'seat', p.seat, 'seq', p.seq, 'rev', p.rev,
    'clock', extract(epoch from p.clock) * 1000, 'now', extract(epoch from now()) * 1000
  ) into found_row
  from public.hd_sessions s join public.hd_players p on p.id = s.player
  where s.token_hash = p_token and s.expires_at > now();
  if found_row is not null then
    update public.hd_sessions set expires_at = now() + interval '60 days'
    where token_hash = p_token and expires_at < now() + interval '59 days';
  end if;
  return found_row;
end $$;

-- Writes what the server worked out, unless something else was written since it read the account.
create or replace function public.hd_commit(
  p_player uuid, p_rev bigint, p_bank double precision, p_save jsonb, p_hidden jsonb, p_seat uuid, p_seq integer, p_clock double precision,
  p_hour jsonb, p_flags jsonb
) returns boolean
language plpgsql set search_path = '' as $$
begin
  update public.hd_players set
    bank = p_bank, save = p_save, hidden = p_hidden, seat = p_seat, seq = p_seq, clock = to_timestamp(p_clock / 1000), rev = rev + 1, seen_at = now()
  where id = p_player and rev = p_rev and not banned;
  if not found then return false; end if;
  if p_hour is not null then
    insert into public.hd_hours as h (player, hour, earned, spent, metres, seconds)
    values (p_player, date_trunc('hour', now()), (p_hour ->> 'earned')::double precision, (p_hour ->> 'spent')::double precision,
      (p_hour ->> 'metres')::double precision, (p_hour ->> 'seconds')::double precision)
    on conflict (player, hour) do update set
      earned = h.earned + excluded.earned, spent = h.spent + excluded.spent, metres = h.metres + excluded.metres, seconds = h.seconds + excluded.seconds;
  end if;
  perform public.hd_flag(p_player, p_flags);
  return true;
end $$;

-- Puts a new recovery code in place of the old one. Without the old one only for somebody who has just shown their password.
create or replace function public.hd_recovery(p_player uuid, p_old text, p_new text) returns boolean
language plpgsql set search_path = '' as $$
begin
  update public.hd_players set recovery_hash = p_new where id = p_player and (p_old is null or recovery_hash = p_old);
  return found;
end $$;

-- Signs out one browser, or all of a player's.
create or replace function public.hd_leave(p_token text, p_player uuid) returns void
language sql set search_path = '' as $$
  delete from public.hd_sessions where token_hash = p_token or player = p_player;
$$;

do $$
declare one regprocedure;
begin
  for one in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in
      ('hd_attempt', 'hd_forgive', 'hd_flag', 'hd_enter', 'hd_signup', 'hd_find', 'hd_read', 'hd_commit', 'hd_recovery', 'hd_leave')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', one);
    execute format('grant execute on function %s to service_role', one);
  end loop;
end $$;

-- So that the new functions can be called at once
notify pgrst, 'reload schema';
