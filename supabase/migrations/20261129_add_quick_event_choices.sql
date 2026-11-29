-- The choices the quick-add event drawer offers, set by the user instead of learned: the event titles
-- shown as chips, and the people shown as "With" chips. Anyone else is still one search away.
--
-- quick_event_titles
--   title_key  the title lower-cased and trimmed, so "Climbing " and "climbing" are one choice.
--   emoji      optional, shown before the title.
-- quick_event_people
--   A person is either a friend (friend_id; their name and email are read from the friend, so editing the
--   friend updates the chip) or just an email address (email, with an optional name). Exactly one of the two.
-- position   the order the chips are shown in, lowest first.
create table if not exists public.quick_event_titles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  title_key text generated always as (lower(btrim(title))) stored,
  emoji text check (emoji is null or length(emoji) between 1 and 16),
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, title_key)
);
create index if not exists quick_event_titles_user_position_idx on public.quick_event_titles (user_id, position);

create table if not exists public.quick_event_people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  friend_id uuid references public.friends(id) on delete cascade,
  email text check (email is null or length(btrim(email)) between 3 and 320),
  name text check (name is null or length(btrim(name)) between 1 and 200),
  position int not null default 0,
  created_at timestamptz not null default now(),
  check ((friend_id is null) <> (email is null))
);
create unique index if not exists quick_event_people_friend_idx on public.quick_event_people (user_id, friend_id) where friend_id is not null;
create unique index if not exists quick_event_people_email_idx on public.quick_event_people (user_id, lower(btrim(email))) where friend_id is null;
create index if not exists quick_event_people_user_position_idx on public.quick_event_people (user_id, position);

alter table public.quick_event_titles enable row level security;
alter table public.quick_event_people enable row level security;

create policy "user owns quick_event_titles" on public.quick_event_titles
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "user owns quick_event_people" on public.quick_event_people
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Starting choices, so the drawer is not empty on day one: the account that has week-planner presets
-- called Date Night, קניות and טיפוס gets those three titles (with the presets' emoji), and its friend
-- called Yael as the one person. An account without them gets nothing and starts empty.
insert into public.quick_event_titles (user_id, title, emoji, position)
select p.user_id, p.title, p.emoji, array_position(array['Date Night', 'קניות', 'טיפוס'], p.title) - 1
from public.week_presets p
where p.title in ('Date Night', 'קניות', 'טיפוס')
on conflict do nothing;

insert into public.quick_event_people (user_id, friend_id, position)
select f.user_id, f.id, 0
from public.friends f
where lower(split_part(btrim(f.name), ' ', 1)) = 'yael'
  and exists (select 1 from public.quick_event_titles t where t.user_id = f.user_id)
on conflict do nothing;
