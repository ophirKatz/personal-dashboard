-- Calendar invites: events other people invited the user to and that the user has not accepted
-- (no answer yet, or "maybe"). They are kept apart from `events` on purpose: the calendar sync leaves
-- unaccepted invites out of `events` so they never reach the dashboard, reminders, climbing detection
-- or the focus summaries. Once an invite is accepted the next sync brings it into `events` as usual.
--
-- Filled by the fetch-google-calendar edge function (service role); the app reads it and the
-- api/google-calendar-events function updates or removes a row when the user answers.
create table if not exists public.calendar_invites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  google_account_id uuid not null references public.google_accounts(id) on delete cascade,
  google_event_id text not null,
  title text not null,
  event_date date not null,
  event_time time,
  event_end_date date,
  event_end_time time,
  location text,
  html_link text,
  organizer_name text,
  organizer_email text,
  -- the user's own answer: 'needsAction' or 'tentative'
  response_status text not null check (response_status in ('needsAction', 'tentative')),
  attendees jsonb,
  updated_at timestamptz not null default now(),
  unique (user_id, google_account_id, google_event_id)
);

create index if not exists idx_calendar_invites_user_date on public.calendar_invites (user_id, event_date);

alter table public.calendar_invites enable row level security;

create policy "Users can view their own calendar invites"
  on public.calendar_invites for select
  using (auth.uid() = user_id);

create policy "Users can update their own calendar invites"
  on public.calendar_invites for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own calendar invites"
  on public.calendar_invites for delete
  using (auth.uid() = user_id);
