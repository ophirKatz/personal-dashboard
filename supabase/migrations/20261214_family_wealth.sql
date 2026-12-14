-- Wealth belongs to a family.
--
-- Until now every wealth row was one person's (user_id + RLS). Now a row either belongs to one
-- person (family_id is null, as before) or to a family, in which case every active member of the
-- family reads and writes it:
--
--   wealth_items / wealth_snapshots / wealth_goals . family_id -> families
--
-- user_id stays and now means "created / recorded by".
--
-- Owners are no longer the fixed labels ophir / yael / shared. An account is owned by a family
-- member (owner_user_id) or by nobody in particular, "Shared" (owner_user_id is null). A goal
-- counts the wealth of the members in scope_owner_ids, plus the shared accounts when scope_shared
-- is true. The app shows each person's family display name.
--
-- The old text columns (wealth_items.owner, wealth_goals.scope) are left in place and ignored:
-- removing them would need ALTER TABLE ... DROP, which the Supabase MCP holds for a confirmation
-- that never reaches the user (see CLAUDE.md). Remove them by hand once you are happy
-- (SETUP.md has the statements). New rows simply take their defaults there.
--
-- Existing rows are carried over like this:
--   'ophir'  ->  owner_user_id = the row's user_id        (the account's owner is the signed-in user)
--   'shared' ->  owner_user_id = null
--   'yael'   ->  flagged (owner_was_yael / scope_was_yael); who that is gets decided when the rows
--                are shared with a family, by share_wealth(family_id, other_owner).
-- Existing rows stay personal (family_id null) until share_wealth moves them into a family, one
-- way only, like share_shopping_list.
--
-- Nothing here removes anything. Apart from this comment, the file is what is applied to the live
-- project.

-- ------------------------------------------------------------------ family code

-- The code that protects the family's pages (Wealth). Only an admin can change it: the existing
-- "parents edit families" policy decides which rows may be updated, this only opens the column.
alter table public.families
  add column lock_code text not null default '0000' check (lock_code ~ '^[0-9]{4}$');

grant update (lock_code) on public.families to authenticated;

-- ------------------------------------------------------------------ columns

alter table public.wealth_items
  add column family_id uuid references public.families(id) on delete cascade,
  add column owner_user_id uuid references auth.users(id) on delete set null,
  add column owner_was_yael boolean not null default false;

alter table public.wealth_snapshots
  add column family_id uuid references public.families(id) on delete cascade;

alter table public.wealth_goals
  add column family_id uuid references public.families(id) on delete cascade,
  add column scope_owner_ids uuid[] not null default '{}',
  add column scope_shared boolean not null default true,
  add column scope_was_yael boolean not null default false;

alter table public.wealth_goals
  add constraint wealth_goals_scope_not_empty
  check (cardinality(scope_owner_ids) > 0 or scope_shared or scope_was_yael);

create index wealth_items_family_id_idx on public.wealth_items (family_id) where family_id is not null;
create index wealth_snapshots_family_id_idx on public.wealth_snapshots (family_id) where family_id is not null;
create index wealth_goals_family_id_idx on public.wealth_goals (family_id) where family_id is not null;

-- Carry the existing rows over (see the header).
update public.wealth_items
set owner_user_id = case owner when 'ophir' then user_id else null end,
    owner_was_yael = (owner = 'yael');

update public.wealth_goals
set scope_owner_ids = case when 'ophir' = any (scope) then array[user_id] else '{}'::uuid[] end,
    scope_shared = ('shared' = any (scope)),
    scope_was_yael = ('yael' = any (scope));

-- ------------------------------------------------------------------ triggers

-- Whoever is named as an owner has to be in the family (or be the person themselves, for rows that
-- are not in a family). A member who has left still counts, so their old accounts stay editable.
-- SECURITY DEFINER so it can read family_members; it only answers a yes or no about the rows
-- being written, which RLS checks separately.
create function private.guard_wealth_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.family_id is null then
    if new.owner_user_id is not null and new.owner_user_id <> new.user_id then
      raise exception 'An account that is not in a family can only belong to its creator' using errcode = '23514';
    end if;
  elsif new.owner_user_id is not null and not exists (
    select 1 from public.family_members m
    where m.family_id = new.family_id and m.user_id = new.owner_user_id
  ) then
    raise exception 'The owner is not in this family' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger wealth_items_guard
  before insert or update on public.wealth_items
  for each row execute function private.guard_wealth_item();

-- A snapshot always belongs to the same family as its account, whatever the client sent.
-- It can't be written onto someone else's personal account.
create function private.sync_wealth_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.wealth_items;
  v_uid uuid := auth.uid();
begin
  select * into v_item from public.wealth_items where id = new.item_id;
  if not found then
    raise exception 'Unknown account' using errcode = '23503';
  end if;
  if v_item.family_id is null and v_uid is not null and v_item.user_id <> v_uid then
    raise exception 'Not your account' using errcode = '42501';
  end if;
  new.family_id := v_item.family_id;
  return new;
end;
$$;

create trigger wealth_snapshots_sync
  before insert or update on public.wealth_snapshots
  for each row execute function private.sync_wealth_snapshot();

-- A goal tied to an account lives in that account's family; scope members have to be in the family.
create function private.guard_wealth_goal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.wealth_items;
  v_uid uuid := auth.uid();
begin
  if new.item_id is not null then
    select * into v_item from public.wealth_items where id = new.item_id;
    if not found then
      raise exception 'Unknown account' using errcode = '23503';
    end if;
    if v_item.family_id is null and v_uid is not null and v_item.user_id <> v_uid then
      raise exception 'Not your account' using errcode = '42501';
    end if;
    new.family_id := v_item.family_id;
  end if;

  if new.family_id is null then
    if exists (select 1 from unnest(new.scope_owner_ids) o where o <> new.user_id) then
      raise exception 'A goal that is not in a family can only count its creator' using errcode = '23514';
    end if;
  elsif exists (
    select 1 from unnest(new.scope_owner_ids) o
    where not exists (
      select 1 from public.family_members m where m.family_id = new.family_id and m.user_id = o
    )
  ) then
    raise exception 'Everyone a goal counts has to be in the family' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger wealth_goals_guard
  before insert or update on public.wealth_goals
  for each row execute function private.guard_wealth_goal();

-- Which family a row is in can't be changed by requests from the app (that is share_wealth's job,
-- which runs as the table owner). Not SECURITY DEFINER on purpose: current_user is then the caller.
create function private.guard_wealth_family()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and new.family_id is distinct from old.family_id then
    raise exception 'Use share_wealth to move wealth into a family' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger wealth_items_family_fixed
  before update on public.wealth_items
  for each row execute function private.guard_wealth_family();
create trigger wealth_snapshots_family_fixed
  before update on public.wealth_snapshots
  for each row execute function private.guard_wealth_family();
create trigger wealth_goals_family_fixed
  before update on public.wealth_goals
  for each row execute function private.guard_wealth_family();

-- Supabase grants EXECUTE on new functions to anon and authenticated directly (CLAUDE.md). Trigger
-- functions don't need the caller to have it.
revoke all on function private.guard_wealth_item() from public, anon, authenticated;
revoke all on function private.sync_wealth_snapshot() from public, anon, authenticated;
revoke all on function private.guard_wealth_goal() from public, anon, authenticated;
revoke all on function private.guard_wealth_family() from public, anon, authenticated;

-- ------------------------------------------------------------------ access

-- Nothing for anon any more (the old policies applied to everyone, which only worked because
-- auth.uid() is null for anon).
revoke all on public.wealth_items from anon;
revoke all on public.wealth_snapshots from anon;
revoke all on public.wealth_goals from anon;

-- The existing all-commands policies are changed in place: a row is yours when it is personal and
-- yours, or when you are an active member of its family.
alter policy "user owns wealth_items" on public.wealth_items
  to authenticated
  using ((family_id is null and user_id = (select auth.uid())) or private.is_family_member(family_id))
  with check ((family_id is null and user_id = (select auth.uid())) or private.is_family_member(family_id));
alter policy "user owns wealth_items" on public.wealth_items rename to "family members use wealth_items";

alter policy "user owns wealth_snapshots" on public.wealth_snapshots
  to authenticated
  using ((family_id is null and user_id = (select auth.uid())) or private.is_family_member(family_id))
  with check ((family_id is null and user_id = (select auth.uid())) or private.is_family_member(family_id));
alter policy "user owns wealth_snapshots" on public.wealth_snapshots rename to "family members use wealth_snapshots";

alter policy "user owns wealth_goals" on public.wealth_goals
  to authenticated
  using ((family_id is null and user_id = (select auth.uid())) or private.is_family_member(family_id))
  with check ((family_id is null and user_id = (select auth.uid())) or private.is_family_member(family_id));
alter policy "user owns wealth_goals" on public.wealth_goals rename to "family members use wealth_goals";

-- Nobody records something in someone else's name.
create policy "wealth_items are added as yourself" on public.wealth_items
  as restrictive
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "wealth_snapshots are added as yourself" on public.wealth_snapshots
  as restrictive
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "wealth_goals are added as yourself" on public.wealth_goals
  as restrictive
  for insert to authenticated
  with check (user_id = (select auth.uid()));

-- ------------------------------------------------------------------ share_wealth

-- Moves all of the caller's personal wealth (accounts, balance history and goals) into a family
-- they are in. One way only: once shared, it stays the family's.
--
-- p_other_owner says who the accounts that used to be labelled 'yael' belong to. It has to be a
-- member of the family; it can be left out when nothing is labelled that way.
create function public.share_wealth(p_family_id uuid, p_other_owner uuid default null)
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

  if p_other_owner is not null and not exists (
    select 1 from public.family_members m
    where m.family_id = p_family_id and m.user_id = p_other_owner and m.removed_at is null
  ) then
    raise exception 'That person is not in the family' using errcode = '22023';
  end if;

  if p_other_owner is null and (
    exists (select 1 from public.wealth_items where user_id = v_uid and family_id is null and owner_was_yael)
    or exists (select 1 from public.wealth_goals where user_id = v_uid and family_id is null and scope_was_yael)
  ) then
    raise exception 'Say who the accounts that were labelled Yael belong to' using errcode = '22023';
  end if;

  update public.wealth_items
  set family_id = p_family_id,
      owner_user_id = case when owner_was_yael then p_other_owner else owner_user_id end,
      owner_was_yael = false
  where user_id = v_uid and family_id is null;

  update public.wealth_goals
  set family_id = p_family_id,
      scope_owner_ids = case
        when scope_was_yael and not (p_other_owner = any (scope_owner_ids)) then array_append(scope_owner_ids, p_other_owner)
        else scope_owner_ids
      end,
      scope_was_yael = false
  where user_id = v_uid and family_id is null;

  -- A snapshot follows its account (the sync trigger copies the family over).
  update public.wealth_snapshots s
  set family_id = p_family_id
  from public.wealth_items i
  where s.item_id = i.id and i.family_id = p_family_id and s.family_id is null;
end;
$$;

revoke all on function public.share_wealth(uuid, uuid) from public, anon;
grant execute on function public.share_wealth(uuid, uuid) to authenticated;
