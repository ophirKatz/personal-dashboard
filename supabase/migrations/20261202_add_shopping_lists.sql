-- Shopping lists.
--
-- Until now every person had one flat list: shopping_items rows with their user_id. Now items
-- belong to a list, a person can have several lists, and a list belongs either to one person or
-- to a family, in which case every active member of the family reads and writes it:
--
--   shopping_lists (owner_id = a person  XOR  family_id = a family)
--   shopping_items.list_id -> shopping_lists
--
-- user_id on an item is kept and now means "added by" (shown on family lists).
--
-- Existing items are carried over to one personal list per person, called "Shopping".
--
-- Rollout safety: clients and Edge Functions that don't know about lists yet keep working. An item
-- inserted without list_id is put on its author's default list: user_settings.default_shopping_list_id
-- while they can still use it, otherwise their first personal list, which is created if they have
-- none. The Edge Functions (voice-shopping, extract-shopping-items) use the service role, so this
-- is worked out from the row's user_id, not from auth.uid().
--
-- Nothing here removes anything (see CLAUDE.md). Clients archive a list (archived_at) rather than
-- removing it, and a family list can't be taken back into one person's hands.
-- Apart from this comment, the file is what is applied to the live project.

create table public.shopping_lists (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Shopping' check (char_length(btrim(name)) between 1 and 40),
  owner_id uuid references auth.users(id) on delete cascade,
  family_id uuid references public.families(id) on delete cascade,
  position integer not null default 0,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint shopping_lists_one_owner check (num_nonnulls(owner_id, family_id) = 1)
);

create index shopping_lists_owner_id_idx on public.shopping_lists (owner_id) where owner_id is not null;
create index shopping_lists_family_id_idx on public.shopping_lists (family_id) where family_id is not null;

-- Carry the existing items over: one personal list per person who has items.
alter table public.shopping_items
  add column list_id uuid references public.shopping_lists(id) on delete cascade;

insert into public.shopping_lists (owner_id, created_by, created_at)
select user_id, user_id, min(created_at)
from public.shopping_items
group by user_id;

update public.shopping_items i
set list_id = l.id
from public.shopping_lists l
where l.owner_id = i.user_id
  and i.list_id is null;

alter table public.shopping_items alter column list_id set not null;
alter table public.shopping_items alter column user_id set default auth.uid();

create index shopping_items_list_id_idx on public.shopping_items (list_id);

-- Where items go when no list is named (Siri, photo import, older clients).
alter table public.user_settings
  add column default_shopping_list_id uuid references public.shopping_lists(id) on delete set null;

-- Whether a person can use a list: they own it, or they are an active member of its family.
-- SECURITY DEFINER so the shopping_items policies can read shopping_lists without going through
-- its policies. Archived lists still count, so their items can be read and restored.
-- VOLATILE on purpose, here and below: a STABLE function sees the database as it was when the
-- statement started, so the insert check couldn't see a first list that the
-- shopping_items_default_list trigger has just created for the same insert.
create function private.shopping_list_access(p_list_id uuid, p_user_id uuid)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.shopping_lists l
    where l.id = p_list_id
      and (
        l.owner_id = p_user_id
        or exists (
          select 1
          from public.family_members m
          where m.family_id = l.family_id
            and m.user_id = p_user_id
            and m.removed_at is null
        )
      )
  )
$$;

-- The same, for the signed-in caller. This is the one the policies use.
create function private.can_use_shopping_list(p_list_id uuid)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select private.shopping_list_access(p_list_id, (select auth.uid()))
$$;

-- Fills in list_id when an item arrives without one (see "Rollout safety" above).
create function private.shopping_item_default_list()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_list uuid;
begin
  if new.list_id is not null then
    return new;
  end if;

  new.user_id := coalesce(new.user_id, auth.uid());
  if new.user_id is null then
    raise exception 'A shopping item needs a list' using errcode = '23502';
  end if;

  select s.default_shopping_list_id into v_list
  from public.user_settings s
  where s.user_id = new.user_id;

  if v_list is not null and not (
    private.shopping_list_access(v_list, new.user_id)
    and exists (select 1 from public.shopping_lists l where l.id = v_list and l.archived_at is null)
  ) then
    v_list := null;
  end if;

  if v_list is null then
    -- Two requests at once must not each create a first list.
    perform pg_advisory_xact_lock(hashtextextended('shopping_lists:' || new.user_id::text, 0));

    select l.id into v_list
    from public.shopping_lists l
    where l.owner_id = new.user_id
      and l.archived_at is null
    order by l.position, l.created_at
    limit 1;

    if v_list is null then
      insert into public.shopping_lists (owner_id, created_by)
      values (new.user_id, new.user_id)
      returning id into v_list;
    end if;
  end if;

  new.list_id := v_list;
  return new;
end;
$$;

create trigger shopping_items_default_list
  before insert on public.shopping_items
  for each row execute function private.shopping_item_default_list();

-- Moves one of the caller's personal lists into a family they are in. One way only: once shared,
-- a list stays the family's.
create function public.share_shopping_list(p_list_id uuid, p_family_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.shopping_lists l
    where l.id = p_list_id and l.owner_id = (select auth.uid())
  ) then
    raise exception 'Only the owner can share a personal list' using errcode = '42501';
  end if;

  if not private.is_family_member(p_family_id) then
    raise exception 'Not a member of that family' using errcode = '42501';
  end if;

  update public.shopping_lists
  set owner_id = null, family_id = p_family_id
  where id = p_list_id;
end;
$$;

-- Supabase grants EXECUTE on new functions to anon and authenticated directly (CLAUDE.md).
revoke all on function private.shopping_list_access(uuid, uuid) from public, anon, authenticated;
revoke all on function private.can_use_shopping_list(uuid) from public, anon;
grant execute on function private.can_use_shopping_list(uuid) to authenticated;
revoke all on function private.shopping_item_default_list() from public, anon, authenticated;
revoke all on function public.share_shopping_list(uuid, uuid) from public, anon;
grant execute on function public.share_shopping_list(uuid, uuid) to authenticated;

-- Lists: nothing for anon; signed-in people see and change the lists they can use.
alter table public.shopping_lists enable row level security;
revoke all on public.shopping_lists from anon, authenticated;
grant select on public.shopping_lists to authenticated;
grant insert (id, name, owner_id, family_id, position) on public.shopping_lists to authenticated;
grant update (name, position, archived_at) on public.shopping_lists to authenticated;

create policy "people read their shopping_lists" on public.shopping_lists
  for select to authenticated
  using (owner_id = (select auth.uid()) or private.is_family_member(family_id));

create policy "people add shopping_lists" on public.shopping_lists
  for insert to authenticated
  with check (
    (owner_id = (select auth.uid()) and family_id is null)
    or (owner_id is null and private.is_family_member(family_id))
  );

create policy "people edit their shopping_lists" on public.shopping_lists
  for update to authenticated
  using (owner_id = (select auth.uid()) or private.is_family_member(family_id))
  with check (owner_id = (select auth.uid()) or private.is_family_member(family_id));

-- Items: anyone who can use the list reads, adds, ticks, renames, moves and removes its items.
-- The existing all-commands policy is changed in place rather than replaced.
alter policy "user owns shopping_items" on public.shopping_items
  to authenticated
  using (private.can_use_shopping_list(list_id))
  with check (private.can_use_shopping_list(list_id));
alter policy "user owns shopping_items" on public.shopping_items rename to "list members use shopping_items";

-- Nobody adds an item in someone else's name.
create policy "items are added as yourself" on public.shopping_items
  as restrictive
  for insert to authenticated
  with check (user_id = (select auth.uid()));

-- Only the columns the app is meant to set; user_id can't be changed after the fact.
-- (The existing removal grant for authenticated is kept as it is.)
revoke all on public.shopping_items from anon;
revoke insert, update on public.shopping_items from authenticated;
grant insert (id, list_id, user_id, name, checked) on public.shopping_items to authenticated;
grant update (list_id, name, checked) on public.shopping_items to authenticated;

-- Live updates: what one member ticks shows up on the others' phones (RLS decides who gets what).
alter publication supabase_realtime add table public.shopping_lists, public.shopping_items;
