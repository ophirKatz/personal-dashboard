-- Common events the calendar learns from: every event created in the app bumps its title's row, so
-- the quick-add drawer can offer the titles you use most (and what you did with them last time).
--
-- title_key       the title lower-cased and trimmed, so "Climbing " and "climbing" are one event.
-- score           how much the title has been used, decayed over time: when a title is used again,
--                 score = score * 0.5^(days since last_used_at / 30) + 1. The same decay is applied when
--                 reading, so a title that has not been used for a while sinks (see quickEvent.ts).
-- last_time       start time of the last use, null for an all-day event.
-- last_duration_minutes  length of the last use, null for an all-day event.
-- last_people     who was on the last use: [{"friend_id": "<uuid>"|null, "email": "a@b.com"|null, "name": "Alex"}].
-- Times are wall-clock in the app timezone (Asia/Jerusalem), like the rest of the app.
create table if not exists public.event_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  title_key text generated always as (lower(btrim(title))) stored,
  score double precision not null default 1 check (score >= 0),
  last_used_at timestamptz not null default now(),
  last_time time,
  last_duration_minutes int check (last_duration_minutes between 5 and 1440),
  last_people jsonb not null default '[]'::jsonb check (jsonb_typeof(last_people) = 'array' and jsonb_array_length(last_people) <= 50),
  created_at timestamptz not null default now(),
  unique (user_id, title_key)
);

alter table public.event_templates enable row level security;

create policy "user owns event_templates" on public.event_templates
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
