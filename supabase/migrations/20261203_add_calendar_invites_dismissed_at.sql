-- Lets the user dismiss an invite without answering it. The row is kept (not deleted) so the next
-- calendar sync, which upserts the invites Google returns, does not bring it back: the sync never
-- writes this column. The app hides rows where it is set.
alter table public.calendar_invites add column if not exists dismissed_at timestamptz;
