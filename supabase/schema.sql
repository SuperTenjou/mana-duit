-- Paste into Supabase > SQL Editor and run once.
create table if not exists public.records (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  kind text not null,
  data jsonb not null,
  updated bigint not null,
  deleted boolean not null default false,
  synced_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists records_sync on public.records (user_id, synced_at);

-- Newest edit wins. An older edit arriving late from another device is ignored.
create or replace function public.keep_newest() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.updated < old.updated then return null; end if;
  new.synced_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists keep_newest on public.records;
create trigger keep_newest before insert or update on public.records for each row execute function public.keep_newest();

create table if not exists public.push_devices (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  subscription jsonb not null
);

-- Each person can only touch their own rows.
alter table public.records enable row level security;
alter table public.push_devices enable row level security;
drop policy if exists own_records on public.records;
create policy own_records on public.records for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists own_devices on public.push_devices;
create policy own_devices on public.push_devices for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.records, public.push_devices to authenticated;
grant select on public.records to service_role;
grant select, delete on public.push_devices to service_role;
