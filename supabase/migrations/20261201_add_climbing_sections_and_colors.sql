-- Two optional extras on a logged climbing session and its climbs, both left empty when the user
-- doesn't care. What can be chosen is set up on the Climbing page's Settings tab; logging only picks.
--
-- climbing_sections            the gym sections the user has named, by label only.
-- climbing_route_colors        the route colours the user has set up: a label and a #rrggbb colour.
--   label_key                  the label lower-cased and trimmed, so "Cave " and "cave" are one section.
--   position                   the order the colours are shown in, lowest first.
-- climbing_sessions.section_id the section the session was in.
-- climbing_attempts.color_id   the colour of the route climbed.
--
-- Deleting a section or a colour keeps every session and climb that used it; they just lose that
-- association. Every existing session and attempt keeps working as it is: the new columns are null.
create table if not exists public.climbing_sections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label text not null check (length(btrim(label)) between 1 and 60),
  label_key text generated always as (lower(btrim(label))) stored,
  created_at timestamptz not null default now(),
  unique (user_id, label_key)
);

create table if not exists public.climbing_route_colors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label text not null check (length(btrim(label)) between 1 and 30),
  label_key text generated always as (lower(btrim(label))) stored,
  hex text not null check (hex ~ '^#[0-9a-fA-F]{6}$'),
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, label_key)
);

alter table public.climbing_sections enable row level security;
alter table public.climbing_route_colors enable row level security;

create policy "user owns climbing_sections" on public.climbing_sections
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "user owns climbing_route_colors" on public.climbing_route_colors
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table public.climbing_sessions
  add column if not exists section_id uuid references public.climbing_sections(id) on delete set null;
create index if not exists climbing_sessions_section_idx on public.climbing_sessions (section_id);

alter table public.climbing_attempts
  add column if not exists color_id uuid references public.climbing_route_colors(id) on delete set null;
create index if not exists climbing_attempts_color_idx on public.climbing_attempts (color_id);

-- Starting colours, so the picker is not empty on day one: every account that has logged a climbing
-- session gets the usual nine, which it can then rename, recolour or delete in Settings. An account
-- that has never climbed gets nothing and starts empty.
insert into public.climbing_route_colors (user_id, label, hex, position)
select u.user_id, c.label, c.hex, c.position
from (select distinct user_id from public.climbing_sessions) u
cross join (values
  ('Red', '#ef4444', 0),
  ('Orange', '#f97316', 1),
  ('Yellow', '#facc15', 2),
  ('Green', '#22c55e', 3),
  ('Blue', '#3b82f6', 4),
  ('Purple', '#a855f7', 5),
  ('Pink', '#ec4899', 6),
  ('Black', '#171717', 7),
  ('White', '#fafafa', 8)
) as c(label, hex, position)
on conflict do nothing;
