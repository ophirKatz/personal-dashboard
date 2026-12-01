-- Every member of a family writes the family's shared data.
--
-- Until now only 'parent' members could add or change babies and baby log entries; 'viewer'
-- members could only read. From now on any active member of the family can, the same as for the
-- family's shopping lists (20261202_add_shopping_lists.sql).
--
-- What still takes the 'parent' role (shown in the app as "Admin") is managing the family itself:
-- inviting people, removing someone else, changing roles and renaming the family. Those policies
-- and the family_members guard trigger are left as they are. The stored role values are kept
-- ('parent' / 'viewer'), so nothing about the existing rows changes.
--
-- Only ALTER POLICY is used (see CLAUDE.md: statements that remove objects are held by the
-- Supabase MCP). Apart from this comment, the file is what is applied to the live project.

-- Babies: members add and change them (a baby is taken away by setting deleted_at, which is an
-- update, so that is now open to members too, and can still be undone).
alter policy "parents add babies" on public.babies
  with check (private.is_family_member(family_id));
alter policy "parents add babies" on public.babies rename to "members add babies";

alter policy "parents edit babies" on public.babies
  using (private.is_family_member(family_id))
  with check (private.is_family_member(family_id));
alter policy "parents edit babies" on public.babies rename to "members edit babies";

-- Baby log entries: members add and change them. logged_by still has to be the caller.
alter policy "parents add baby_events" on public.baby_events
  with check (private.is_baby_member(baby_id) and logged_by = (select auth.uid()));
alter policy "parents add baby_events" on public.baby_events rename to "members add baby_events";

alter policy "parents edit baby_events" on public.baby_events
  using (private.is_baby_member(baby_id))
  with check (private.is_baby_member(baby_id));
alter policy "parents edit baby_events" on public.baby_events rename to "members edit baby_events";
