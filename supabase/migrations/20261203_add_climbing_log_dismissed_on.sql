-- Climbing widget glow: lets the user dismiss it without logging a session (e.g. they skipped it).
--
-- Holds the climbing_session_ended_on value that was dismissed. The glow stays off while this is on or
-- after climbing_session_ended_on, and comes back when a later session ends.
alter table public.user_settings
  add column if not exists climbing_log_dismissed_on date;
