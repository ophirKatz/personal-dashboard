-- The focus-summary refresh functions run with the owner's rights (SECURITY
-- DEFINER) and were callable by anyone through /rest/v1/rpc, signed in or not.
-- notify_focus_refresh(p_user_id, p_target_date) takes any user id and posts to
-- the generate-focus-summary Edge Function with the cron secret, so a stranger
-- could trigger summary generation for any user, over and over.
--
-- Only the todos_focus_refresh and events_focus_refresh triggers need these
-- functions. Postgres doesn't check EXECUTE when a trigger fires, and the
-- trigger functions call notify_focus_refresh as their owner, so the triggers
-- keep working (same pattern as notify_meal_pick in
-- 20261025_restrict_notify_meal_pick_execute.sql).
--
-- Supabase grants EXECUTE to anon/authenticated directly, so revoking from
-- PUBLIC alone doesn't close it.
revoke execute on function public.notify_focus_refresh(uuid, date) from public, anon, authenticated;
revoke execute on function public.todos_focus_refresh_trigger() from public, anon, authenticated;
revoke execute on function public.events_focus_refresh_trigger() from public, anon, authenticated;
