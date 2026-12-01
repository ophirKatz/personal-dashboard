-- A climbing session can be in several gym sections (a session often covers more than one), so the
-- single climbing_sessions.section_id of the last migration becomes a link table: one row for each
-- section a session was in. A session in none has no rows.
--
-- Removing a section removes only its links; removing a session removes its links. Sessions and
-- sections are otherwise kept.
--
-- climbing_sessions.section_id is no longer read or written by the app. It is left in place, with
-- whatever it holds, because removing a column cannot be done from a session here; it can be
-- removed by hand in the SQL editor whenever convenient.
create table if not exists public.climbing_session_sections (
  session_id uuid not null references public.climbing_sessions(id) on delete cascade,
  section_id uuid not null references public.climbing_sections(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  primary key (session_id, section_id)
);
create index if not exists climbing_session_sections_section_idx on public.climbing_session_sections (section_id);

alter table public.climbing_session_sections enable row level security;

create policy "user owns climbing_session_sections" on public.climbing_session_sections
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Carry over the section any session already has.
insert into public.climbing_session_sections (session_id, section_id, user_id)
select id, section_id, user_id
from public.climbing_sessions
where section_id is not null
on conflict do nothing;
