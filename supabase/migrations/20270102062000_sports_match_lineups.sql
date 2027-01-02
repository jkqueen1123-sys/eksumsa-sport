-- Match-specific lineups maintained by authorised match staff.
-- Public visitors can read team sheets only for published fixtures.

create table if not exists public.sports_match_lineups (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.sports_matches(id) on delete cascade,
  team_side text not null check (team_side in ('home','away')),
  player_name text not null check (char_length(btrim(player_name)) between 1 and 100),
  player_id text references public.ballon_dor_players(id) on delete set null,
  athlete_id uuid references public.sports_athletes(id) on delete set null,
  shirt_number integer check (shirt_number is null or shirt_number between 0 and 999),
  position text check (position is null or char_length(position) <= 60),
  lineup_role text not null default 'starter' check (lineup_role in ('starter','substitute')),
  sort_order integer not null default 0 check (sort_order between 0 and 99),
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sports_match_lineups_match_side_order_idx
  on public.sports_match_lineups(match_id,team_side,lineup_role,sort_order,created_at);
create index if not exists sports_match_lineups_player_id_idx
  on public.sports_match_lineups(player_id) where player_id is not null;
create index if not exists sports_match_lineups_athlete_id_idx
  on public.sports_match_lineups(athlete_id) where athlete_id is not null;
create unique index if not exists sports_match_lineups_player_id_unique
  on public.sports_match_lineups(match_id,team_side,player_id)
  where player_id is not null;
create unique index if not exists sports_match_lineups_athlete_id_unique
  on public.sports_match_lineups(match_id,team_side,athlete_id)
  where athlete_id is not null;
create unique index if not exists sports_match_lineups_name_unique
  on public.sports_match_lineups(match_id,team_side,lower(btrim(player_name)));

alter table public.sports_match_lineups enable row level security;

drop policy if exists "Public can read lineups for published matches" on public.sports_match_lineups;
drop policy if exists "Match operators manage match lineups" on public.sports_match_lineups;
drop policy if exists "Authenticated can read published or manage lineups" on public.sports_match_lineups;
drop policy if exists "Match operators insert match lineups" on public.sports_match_lineups;
drop policy if exists "Match operators update match lineups" on public.sports_match_lineups;
drop policy if exists "Match operators delete match lineups" on public.sports_match_lineups;

create policy "Public can read lineups for published matches"
on public.sports_match_lineups for select
to anon
using (
  exists(select 1 from public.sports_matches m
    where m.id=sports_match_lineups.match_id and m.is_published=true)
);

create policy "Authenticated can read published or manage lineups"
on public.sports_match_lineups for select
to authenticated
using (
  exists(select 1 from public.sports_matches m
    where m.id=sports_match_lineups.match_id and m.is_published=true)
  or private.can_manage_match_centre()
);

create policy "Match operators insert match lineups"
on public.sports_match_lineups for insert
to authenticated
with check (private.can_manage_match_centre());

create policy "Match operators update match lineups"
on public.sports_match_lineups for update
to authenticated
using (private.can_manage_match_centre())
with check (private.can_manage_match_centre());

create policy "Match operators delete match lineups"
on public.sports_match_lineups for delete
to authenticated
using (private.can_manage_match_centre());

revoke all on table public.sports_match_lineups from public;
revoke all on table public.sports_match_lineups from anon;
revoke all on table public.sports_match_lineups from authenticated;
grant select (id,match_id,team_side,player_name,shirt_number,position,lineup_role,sort_order,created_at)
  on table public.sports_match_lineups to anon,authenticated;
grant insert (match_id,team_side,player_name,player_id,athlete_id,shirt_number,position,lineup_role,sort_order,created_by,updated_by)
  on table public.sports_match_lineups to authenticated;
grant delete on table public.sports_match_lineups to authenticated;

do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime')
     and not exists(
       select 1 from pg_publication_tables
       where pubname='supabase_realtime'
         and schemaname='public'
         and tablename='sports_match_lineups'
     ) then
    alter publication supabase_realtime add table public.sports_match_lineups;
  end if;
end $$;
