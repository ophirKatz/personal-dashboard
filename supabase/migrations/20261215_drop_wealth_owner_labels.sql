-- Wealth owners are family members only.
--
-- 20261214_family_wealth.sql added wealth_items.owner_user_id (a family member, or null = Shared) and
-- wealth_goals.scope_owner_ids + scope_shared, and carried the old fixed labels over. This removes
-- what is left of the labels:
--
--   wealth_items.owner            'ophir' | 'yael' | 'shared'   (unused since the family migration)
--   wealth_items.owner_was_yael   marker for "labelled yael, owner not chosen yet"
--   wealth_goals.scope            text[] of the same labels
--   wealth_goals.scope_was_yael   the same marker for goals
--
-- The markers only existed to carry rows over; share_wealth() no longer needs to be told who
-- "yael" is, so it is replaced by a version that takes just the family.
--
-- This file removes columns and a function, so the Supabase MCP holds it for a confirmation that
-- never reaches the user (see CLAUDE.md): run it by hand in the Supabase SQL editor, after the
-- version of the app that no longer reads those columns is deployed.
--
-- It stops without changing anything if some wealth is still labelled "yael" and was never shared
-- with a family, because dropping the markers would turn those accounts into Shared.

do $$
begin
  if exists (select 1 from public.wealth_items where owner_was_yael)
     or exists (select 1 from public.wealth_goals where scope_was_yael) then
    raise exception 'Some wealth is still labelled yael and has not been shared with a family yet. Share it from the Wealth page first.';
  end if;
end
$$;

-- The "something is in scope" rule no longer has the marker to lean on.
alter table public.wealth_goals drop constraint wealth_goals_scope_not_empty;
alter table public.wealth_goals
  add constraint wealth_goals_scope_not_empty
  check (cardinality(scope_owner_ids) > 0 or scope_shared);

alter table public.wealth_items
  drop column owner,
  drop column owner_was_yael;

alter table public.wealth_goals
  drop column scope,
  drop column scope_was_yael;

-- share_wealth(family): moves the caller's personal wealth (accounts, balance history and goals)
-- into a family they are in. One way only. Every account keeps its owner.
drop function public.share_wealth(uuid, uuid);

create function public.share_wealth(p_family_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;

  if not private.is_family_member(p_family_id) then
    raise exception 'Not a member of that family' using errcode = '42501';
  end if;

  update public.wealth_items
  set family_id = p_family_id
  where user_id = v_uid and family_id is null;

  update public.wealth_goals
  set family_id = p_family_id
  where user_id = v_uid and family_id is null;

  -- A snapshot follows its account (the sync trigger copies the family over).
  update public.wealth_snapshots s
  set family_id = p_family_id
  from public.wealth_items i
  where s.item_id = i.id and i.family_id = p_family_id and s.family_id is null;
end;
$$;

revoke all on function public.share_wealth(uuid) from public, anon;
grant execute on function public.share_wealth(uuid) to authenticated;
