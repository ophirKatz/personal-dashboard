-- Two optional extras on a logged climbing session, both left empty when the user doesn't care:
--
-- climbing_sections            the gym sections the user has named, by label only.
--   label_key                  the label lower-cased and trimmed, so "Cave " and "cave" are one section.
-- climbing_sessions.section_id the section the session was in. Deleting a section keeps its sessions,
--                              they just no longer have one.
-- climbing_attempts.color      the colour of the route climbed: a plain name from the palette in
--                              src/features/climbing/routeColors.ts. It is text, not a list the database
--                              enforces, so the palette can change without a migration; the app shows a
--                              name it doesn't know as plain text.
--
-- Every existing session and attempt keeps working as it is: the new columns are null for them.
create table if not exists public.climbing_sections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label text not null check (length(btrim(label)) between 1 and 60),
  label_key text generated always as (lower(btrim(label))) stored,
  created_at timestamptz not null default now(),
  unique (user_id, label_key)
);

alter table public.climbing_sections enable row level security;

create policy "user owns climbing_sections" on public.climbing_sections
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table public.climbing_sessions
  add column if not exists section_id uuid references public.climbing_sections(id) on delete set null;
create index if not exists climbing_sessions_section_idx on public.climbing_sessions (section_id);

alter table public.climbing_attempts
  add column if not exists color text check (color is null or length(btrim(color)) between 1 and 30);
