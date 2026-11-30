-- Families: the level above babies.
--
-- Until now the unit of sharing was the baby: baby_members said who was in one baby's tracker.
-- That can't express "my partner and my two children", because adding a second baby would mean
-- inviting the partner again. Now:
--
--   families -> family_members (parent | viewer) + family_invites
--   families -> babies -> baby_events
--
-- People belong to a family; every baby of the family, and every entry logged for it, is visible
-- to all of the family's members and writable by its parents. Which baby you are looking at is
-- only a view onto the family's data.
--
-- Existing data is carried over (one family per existing baby, with the same people and the same
-- invites, so links already sent keep working). Baby entries are untouched: the membership
-- helpers they are checked with, private.is_baby_member / is_baby_parent, now answer through the
-- baby's family, so none of the baby_events policies change.
--
-- Same rules as the baby tracker migration, for the same reason (the Supabase MCP holds
-- statements that remove objects or rows for a confirmation that never reaches the user, see
-- CLAUDE.md): there is nothing here that removes anything. That is why baby_members and
-- baby_invites are left in place instead of being renamed. They are closed to all app access and
-- are superseded by family_members and family_invites; remove them by hand once you are happy
-- (SETUP.md, step 1q, has the statements).
--   * babies are never removed by clients either: they are marked with deleted_at, so removing one
--     can be undone and its log is kept.
-- Apart from this comment, the file is what is applied to the live project.

create table public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Our family' check (char_length(btrim(name)) between 1 and 60),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.family_members (
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('parent', 'viewer')),
  -- Shown next to the entries this person logged. Kept after they leave.
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  created_at timestamptz not null default now(),
  -- Set when the person leaves or is removed; the row stays so old entries keep their name.
  removed_at timestamptz,
  primary key (family_id, user_id)
);

create index family_members_user_id_idx on public.family_members (user_id) where removed_at is null;

create table public.family_invites (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  -- The only credential the invite has: 122 bits of randomness.
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  role text not null default 'parent' check (role in ('parent', 'viewer')),
  -- When set (lower case), only the signed-in account with this email can accept.
  invited_email text check (
    invited_email is null
    or (invited_email = lower(btrim(invited_email)) and position('@' in invited_email) > 1)
  ),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index family_invites_family_id_idx on public.family_invites (family_id);

-- Babies belong to a family. A removed baby keeps its row (and its log) with deleted_at set.
-- (family_id gets its NOT NULL and foreign key once the existing babies have been given one.)
alter table public.babies add column family_id uuid;
alter table public.babies add column deleted_at timestamptz;
-- A baby is added straight from the app, so the creator is stamped by the database.
alter table public.babies alter column created_by set default auth.uid();

-- Carry the existing data over: one family per baby, with the same people and invites.
update public.babies set family_id = gen_random_uuid();

insert into public.families (id, created_by, created_at)
select family_id, created_by, created_at from public.babies;

insert into public.family_members (family_id, user_id, role, display_name, created_at, removed_at)
select b.family_id, m.user_id, m.role, m.display_name, m.created_at, m.removed_at
from public.baby_members m
join public.babies b on b.id = m.baby_id;

insert into public.family_invites (
  id, family_id, token, role, invited_email, created_by, expires_at, accepted_by, accepted_at, revoked_at, created_at
)
select i.id, b.family_id, i.token, i.role, i.invited_email, i.created_by, i.expires_at, i.accepted_by, i.accepted_at, i.revoked_at, i.created_at
from public.baby_invites i
join public.babies b on b.id = i.baby_id;

alter table public.babies alter column family_id set not null;
alter table public.babies
  add constraint babies_family_id_fkey foreign key (family_id) references public.families(id) on delete cascade;

create index babies_family_id_idx on public.babies (family_id);

-- Membership checks. SECURITY DEFINER so they can read the membership tables without going
-- through their own policies (which would recurse).
create function private.is_family_member(p_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.family_members m
    where m.family_id = p_family_id
      and m.user_id = (select auth.uid())
      and m.removed_at is null
  )
$$;

create function private.is_family_parent(p_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.family_members m
    where m.family_id = p_family_id
      and m.user_id = (select auth.uid())
      and m.removed_at is null
      and m.role = 'parent'
  )
$$;

-- The baby_events policies ask about a baby; the answer now comes from the baby's family.
-- (Replacing a function keeps its grants.)
create or replace function private.is_baby_member(p_baby_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.babies b
    join public.family_members m on m.family_id = b.family_id
    where b.id = p_baby_id
      and m.user_id = (select auth.uid())
      and m.removed_at is null
  )
$$;

create or replace function private.is_baby_parent(p_baby_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.babies b
    join public.family_members m on m.family_id = b.family_id
    where b.id = p_baby_id
      and m.user_id = (select auth.uid())
      and m.removed_at is null
      and m.role = 'parent'
  )
$$;

revoke all on function private.is_family_member(uuid) from public;
revoke all on function private.is_family_parent(uuid) from public;
grant execute on function private.is_family_member(uuid) to authenticated;
grant execute on function private.is_family_parent(uuid) to authenticated;

-- Rules for changing who is in a family, for requests coming from the app. Not SECURITY
-- DEFINER on purpose: current_user is then the caller, so changes made by trusted code
-- (accept_family_invite runs as the table owner) skip these rules.
create function private.guard_family_member_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if new.role is distinct from old.role or new.removed_at is distinct from old.removed_at then
    -- Leaving is always allowed. Removing someone else or changing a role takes a parent.
    if not (
      old.user_id = v_uid
      and old.removed_at is null
      and new.removed_at is not null
      and new.role = old.role
    ) then
      if not private.is_family_parent(old.family_id) then
        raise exception 'Only a parent can change who is in the family' using errcode = '42501';
      end if;
    end if;

    -- A family always keeps at least one parent.
    if old.role = 'parent' and old.removed_at is null
       and (new.role <> 'parent' or new.removed_at is not null)
       and not exists (
         select 1
         from public.family_members m
         where m.family_id = old.family_id
           and m.user_id <> old.user_id
           and m.role = 'parent'
           and m.removed_at is null
       ) then
      raise exception 'A family needs at least one parent' using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

create trigger family_members_guard
  before update on public.family_members
  for each row execute function private.guard_family_member_update();

-- Table access: nothing for anon, and only the columns the app is meant to change for
-- signed-in users (RLS then decides which rows).
alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.family_invites enable row level security;

revoke all on public.families from anon, authenticated;
revoke all on public.family_members from anon, authenticated;
revoke all on public.family_invites from anon, authenticated;

grant select on public.families to authenticated;
grant update (name) on public.families to authenticated;

grant select on public.family_members to authenticated;
grant update (display_name, role, removed_at) on public.family_members to authenticated;

grant select on public.family_invites to authenticated;
grant insert (family_id, role, invited_email) on public.family_invites to authenticated;
grant update (revoked_at) on public.family_invites to authenticated;

-- A family is created through create_family(), which also makes the creator its first parent.
create policy "members read families" on public.families
  for select to authenticated
  using (private.is_family_member(id));

create policy "parents edit families" on public.families
  for update to authenticated
  using (private.is_family_parent(id))
  with check (private.is_family_parent(id));

-- Every member sees the whole member list (names for the timeline). Joining happens only
-- through accept_family_invite(); changing who is in goes through the guard trigger above.
create policy "members read family_members" on public.family_members
  for select to authenticated
  using (private.is_family_member(family_id));

create policy "members edit family_members" on public.family_members
  for update to authenticated
  using (removed_at is null and (user_id = (select auth.uid()) or private.is_family_parent(family_id)))
  with check (user_id = (select auth.uid()) or private.is_family_parent(family_id));

create policy "parents read family_invites" on public.family_invites
  for select to authenticated
  using (private.is_family_parent(family_id));

create policy "parents create family_invites" on public.family_invites
  for insert to authenticated
  with check (private.is_family_parent(family_id) and created_by = (select auth.uid()));

create policy "parents revoke family_invites" on public.family_invites
  for update to authenticated
  using (private.is_family_parent(family_id))
  with check (private.is_family_parent(family_id));

-- Babies: members of the family read them, parents add and change them. The policies look at
-- the row's own family_id rather than asking about the baby, so a baby can be added and read
-- back in the same statement.
alter policy "members read babies" on public.babies
  using (private.is_family_member(family_id));

alter policy "parents edit babies" on public.babies
  using (private.is_family_parent(family_id))
  with check (private.is_family_parent(family_id));

create policy "parents add babies" on public.babies
  for insert to authenticated
  with check (private.is_family_parent(family_id));

grant insert (family_id, name, birth_date, sex) on public.babies to authenticated;
-- Removing a baby sets deleted_at; there is still no remove policy.
grant update (deleted_at) on public.babies to authenticated;

-- An entry can be moved to another baby, as long as the caller is a parent of that baby too
-- (the existing update policy already checks the new row).
grant update (baby_id) on public.baby_events to authenticated;

-- Creates a family and makes the caller its first parent, in one step.
create function public.create_family(p_name text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_family_id uuid;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;

  insert into public.families (name, created_by)
  values (coalesce(nullif(btrim(p_name), ''), 'Our family'), v_uid)
  returning id into v_family_id;

  insert into public.family_members (family_id, user_id, role, display_name)
  values (v_family_id, v_uid, 'parent', btrim(p_display_name));

  return v_family_id;
end;
$$;

-- Joins the caller to the family behind an invite token. Returns
--   {status: 'ok' | 'already_member', family_id}   or
--   {status: 'invalid' | 'wrong_email' | 'invalid_name'}.
-- 'invalid' covers unknown, revoked, used and expired links alike, so a guess learns nothing.
-- Opening a link again after joining with it is still 'ok'.
create function public.accept_family_invite(p_token text, p_display_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  v_name text := btrim(coalesce(p_display_name, ''));
  v_invite public.family_invites;
  v_active boolean;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  select * into v_invite
  from public.family_invites
  where token = p_token
  for update;
  if not found or v_invite.revoked_at is not null then
    return jsonb_build_object('status', 'invalid');
  end if;

  select exists (
    select 1
    from public.family_members m
    where m.family_id = v_invite.family_id and m.user_id = v_uid and m.removed_at is null
  ) into v_active;

  if v_active then
    return jsonb_build_object(
      'status', case when v_invite.accepted_by = v_uid then 'ok' else 'already_member' end,
      'family_id', v_invite.family_id
    );
  end if;

  if v_invite.accepted_at is not null or v_invite.expires_at <= now() then
    return jsonb_build_object('status', 'invalid');
  end if;

  if v_invite.invited_email is not null and v_invite.invited_email <> v_email then
    return jsonb_build_object('status', 'wrong_email');
  end if;

  if char_length(v_name) not between 1 and 40 then
    return jsonb_build_object('status', 'invalid_name');
  end if;

  insert into public.family_members (family_id, user_id, role, display_name)
  values (v_invite.family_id, v_uid, v_invite.role, v_name)
  on conflict (family_id, user_id) do update
    set role = excluded.role,
        display_name = excluded.display_name,
        removed_at = null;

  update public.family_invites
  set accepted_by = v_uid, accepted_at = now()
  where id = v_invite.id;

  return jsonb_build_object('status', 'ok', 'family_id', v_invite.family_id);
end;
$$;

-- Supabase grants EXECUTE on new public functions to anon and authenticated directly, so
-- revoking from PUBLIC alone leaves anon able to call them.
revoke all on function public.create_family(text, text) from public, anon;
revoke all on function public.accept_family_invite(text, text) from public, anon;
grant execute on function public.create_family(text, text) to authenticated;
grant execute on function public.accept_family_invite(text, text) to authenticated;

-- The per-baby membership is superseded. Close it for everyone but the table owner, so there
-- is one source of truth for who can see what, and nothing can still add someone through it.
revoke all on public.baby_members from anon, authenticated;
revoke all on public.baby_invites from anon, authenticated;
revoke execute on function public.create_baby(text, date, text, text) from authenticated;
revoke execute on function public.accept_baby_invite(text, text) from authenticated;

comment on table public.baby_members is 'Superseded by family_members (20261130_add_families.sql). No longer readable by the app; safe to remove.';
comment on table public.baby_invites is 'Superseded by family_invites (20261130_add_families.sql). No longer readable by the app; safe to remove.';
