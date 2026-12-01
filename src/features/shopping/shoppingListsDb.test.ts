// Runs the baby tracker and family migrations, recreates shopping_items and user_settings as they
// are on the live project (they predate the migrations folder), seeds them, and then runs
// 20261202_family_members_write_shared_data.sql and 20261202_add_shopping_lists.sql against an
// in-process Postgres (PGlite). Checks the carry-over of existing items, who can use which list,
// the fallback that keeps list-unaware clients working, and that every family member now writes
// the family's baby data.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import babyMigration from '../../../supabase/migrations/20261128_add_baby_tracker.sql?raw'
import familyMigration from '../../../supabase/migrations/20261130_add_families.sql?raw'
import memberWritesMigration from '../../../supabase/migrations/20261202_family_members_write_shared_data.sql?raw'
import shoppingListsMigration from '../../../supabase/migrations/20261202_add_shopping_lists.sql?raw'

const db = new PGlite()

type Row = Record<string, any>
const q = async <T = Row>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows

type Role = 'anon' | 'authenticated' | 'postgres' | 'service_role'
async function as(role: Role, uid = '') {
  await db.exec(`reset role; select set_config('test.uid', '${uid}', false);`)
  if (role !== 'postgres') await db.exec(`set role ${role}`)
}
const asUser = (uid: string) => as('authenticated', uid)

const MOM = '00000000-0000-0000-0000-0000000000a1'
const DAD = '00000000-0000-0000-0000-0000000000a2'
const GRANNY = '00000000-0000-0000-0000-0000000000a3'
const STRANGER = '00000000-0000-0000-0000-0000000000a4'
const NEWBIE = '00000000-0000-0000-0000-0000000000a5'

let familyId: string
let momList: string
let dadList: string

const listsOf = async (uid: string) => {
  await as('postgres')
  return q(`select * from public.shopping_lists where owner_id = $1 order by created_at`, [uid])
}

async function addItem(uid: string, name: string, listId: string | null = null) {
  await asUser(uid)
  const [row] = await q(`insert into public.shopping_items (name, list_id) values ($1, $2) returning *`, [name, listId])
  return row
}

const visibleItems = async (uid: string) => {
  await asUser(uid)
  return (await q<{ name: string }>(`select name from public.shopping_items order by name`)).map(r => r.name)
}

beforeAll(async () => {
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid());
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select jsonb_build_object('email', null) $$;
    create publication supabase_realtime;

    grant usage on schema public, auth to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

    insert into auth.users values ('${MOM}'), ('${DAD}'), ('${GRANNY}'), ('${STRANGER}'), ('${NEWBIE}');

    -- As on the live project (checked 2026-12-01).
    create table public.shopping_items (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id) on delete cascade,
      name text not null,
      checked boolean not null default false,
      created_at timestamptz not null default now()
    );
    alter table public.shopping_items enable row level security;
    create policy "user owns shopping_items" on public.shopping_items
      using (auth.uid() = user_id) with check (auth.uid() = user_id);

    create table public.user_settings (
      user_id uuid primary key references auth.users(id) on delete cascade,
      display_name text
    );
    alter table public.user_settings enable row level security;
    create policy "Users can view own settings" on public.user_settings for select using (auth.uid() = user_id);
    create policy "Users can update own settings" on public.user_settings for update using (auth.uid() = user_id);
    create policy "Users can insert own settings" on public.user_settings for insert with check (auth.uid() = user_id);

    -- Existing data: Mom and Dad each have a flat list; Granny, Stranger and Newbie have none.
    insert into public.shopping_items (user_id, name, checked, created_at) values
      ('${MOM}', 'milk', false, '2026-11-01'), ('${MOM}', 'eggs', true, '2026-11-02'),
      ('${DAD}', 'nails', false, '2026-11-03');
  `)
  await db.exec(babyMigration)
  await as('postgres')
  await db.exec(familyMigration)
  await as('postgres')
  await db.exec(memberWritesMigration)
  await as('postgres')
  await db.exec(shoppingListsMigration)

  // The carried-over lists, captured before any test changes them.
  momList = (await listsOf(MOM))[0].id
  dadList = (await listsOf(DAD))[0].id
}, 30_000)

afterAll(() => db.close())

beforeEach(async () => {
  await as('postgres')
  // A fresh family per test (truncating families would cascade into the shopping tables).
  await db.exec(`update public.user_settings set default_shopping_list_id = null`)
  // Mom's family: Dad is an admin ('parent'), Granny a plain member ('viewer').
  await asUser(MOM)
  familyId = (await q<{ id: string }>(`select public.create_family('The Ms', 'Mom') as id`))[0].id
  await as('postgres')
  await q(
    `insert into public.family_members (family_id, user_id, role, display_name)
     values ($1, $2, 'parent', 'Dad'), ($1, $3, 'viewer', 'Granny')`,
    [familyId, DAD, GRANNY],
  )
})

describe('carry-over of existing items', () => {
  it('gives each person with items exactly one personal list called Shopping, holding all their items', async () => {
    await as('postgres')
    const lists = await q(`select owner_id, family_id, name, created_by, archived_at from public.shopping_lists where id in ($1, $2) order by owner_id`, [momList, dadList])
    expect(lists).toEqual([
      { owner_id: MOM, family_id: null, name: 'Shopping', created_by: MOM, archived_at: null },
      { owner_id: DAD, family_id: null, name: 'Shopping', created_by: DAD, archived_at: null },
    ])
    const seeded = await q(`select name, list_id, checked from public.shopping_items where name in ('milk', 'eggs', 'nails') order by name`)
    expect(seeded).toEqual([
      { name: 'eggs', list_id: momList, checked: true },
      { name: 'milk', list_id: momList, checked: false },
      { name: 'nails', list_id: dadList, checked: false },
    ])
  })

  it('makes list_id required', async () => {
    await as('postgres')
    const [col] = await q(`select is_nullable from information_schema.columns where table_name = 'shopping_items' and column_name = 'list_id'`)
    expect(col.is_nullable).toBe('NO')
  })

  it('leaves personal lists private, as before', async () => {
    expect(await visibleItems(MOM)).toEqual(expect.arrayContaining(['eggs', 'milk']))
    expect(await visibleItems(MOM)).not.toContain('nails')
    expect(await visibleItems(STRANGER)).toEqual([])
  })
})

describe('items added without a list (old clients, Siri, photo import)', () => {
  it('go to the first personal list, the way the old client inserts them', async () => {
    await asUser(MOM)
    const [row] = await q(`insert into public.shopping_items (name, user_id) values ('bread', $1) returning *`, [MOM])
    expect(row.list_id).toBe(momList)
  })

  it('create a personal list for someone who has none, only once', async () => {
    await asUser(NEWBIE)
    await q(`insert into public.shopping_items (name) values ('a'), ('b')`)
    await addItem(NEWBIE, 'c')
    const lists = await listsOf(NEWBIE)
    expect(lists).toHaveLength(1)
    await as('postgres')
    const items = await q(`select distinct list_id, user_id from public.shopping_items where user_id = $1`, [NEWBIE])
    expect(items).toEqual([{ list_id: lists[0].id, user_id: NEWBIE }])
  })

  it('go to the default list when one is set and still usable, including a family list', async () => {
    await asUser(DAD)
    const [fam] = await q(`insert into public.shopping_lists (family_id, name) values ($1, 'House') returning id`, [familyId])
    await q(`insert into public.user_settings (user_id, default_shopping_list_id) values ($1, $2)`, [DAD, fam.id])
    expect((await addItem(DAD, 'glue')).list_id).toBe(fam.id)

    // Service role (the Edge Functions) names only user_id.
    await as('service_role')
    const [row] = await q(`insert into public.shopping_items (user_id, name) values ($1, 'tape') returning list_id`, [DAD])
    expect(row.list_id).toBe(fam.id)
  })

  it('fall back to a personal list when the default is archived or no longer usable', async () => {
    await asUser(DAD)
    const [fam] = await q(`insert into public.shopping_lists (family_id, name) values ($1, 'House') returning id`, [familyId])
    await q(`insert into public.user_settings (user_id, default_shopping_list_id) values ($1, $2)
             on conflict (user_id) do update set default_shopping_list_id = excluded.default_shopping_list_id`, [DAD, fam.id])

    await q(`update public.family_members set removed_at = now() where family_id = $1 and user_id = $2`, [familyId, DAD])
    expect((await addItem(DAD, 'after leaving')).list_id).toBe(dadList)

    // Setting someone else's list as default doesn't leak into it either.
    await q(`update public.user_settings set default_shopping_list_id = $1 where user_id = $2`, [momList, DAD])
    expect((await addItem(DAD, 'not moms')).list_id).toBe(dadList)
  })
})

describe('family lists', () => {
  async function familyList(uid = MOM) {
    await asUser(uid)
    const [row] = await q(`insert into public.shopping_lists (family_id, name) values ($1, 'Groceries') returning *`, [familyId])
    return row
  }

  it('can be created by any member, and are read and written by every member, viewers included', async () => {
    const list = await familyList(GRANNY)
    expect(list.created_by).toBe(GRANNY)

    const item = await addItem(MOM, 'apples', list.id)
    await addItem(DAD, 'pears', list.id)
    await addItem(GRANNY, 'plums', list.id)

    for (const uid of [MOM, DAD, GRANNY]) expect(await visibleItems(uid)).toEqual(expect.arrayContaining(['apples', 'pears', 'plums']))

    await asUser(GRANNY)
    const ticked = await q(`update public.shopping_items set checked = true, name = 'green apples' where id = $1 returning user_id`, [item.id])
    expect(ticked).toEqual([{ user_id: MOM }])
    expect(await q(`delete from public.shopping_items where id = $1 returning id`, [item.id])).toHaveLength(1)
  })

  it('are invisible and untouchable to people outside the family', async () => {
    const list = await familyList()
    const item = await addItem(MOM, 'secret', list.id)
    await asUser(STRANGER)
    expect(await q(`select * from public.shopping_lists where id = $1`, [list.id])).toEqual([])
    expect(await visibleItems(STRANGER)).toEqual([])
    expect(await q(`update public.shopping_items set checked = true where id = $1 returning id`, [item.id])).toEqual([])
    expect(await q(`delete from public.shopping_items where id = $1 returning id`, [item.id])).toEqual([])
    await expect(q(`insert into public.shopping_items (name, list_id) values ('x', $1)`, [list.id])).rejects.toThrow(/row-level security/)
    await expect(q(`insert into public.shopping_lists (family_id, name) values ($1, 'Mine now')`, [familyId])).rejects.toThrow(/row-level security/)
  })

  it('are closed to someone who leaves the family', async () => {
    const list = await familyList()
    await addItem(MOM, 'bananas', list.id)
    await asUser(GRANNY)
    await q(`update public.family_members set removed_at = now() where family_id = $1 and user_id = $2`, [familyId, GRANNY])
    expect(await visibleItems(GRANNY)).not.toContain('bananas')
    await expect(q(`insert into public.shopping_items (name, list_id) values ('x', $1)`, [list.id])).rejects.toThrow(/row-level security/)
  })

  it("can't be taken into one person's hands or moved to another family", async () => {
    const list = await familyList()
    await asUser(DAD)
    await expect(q(`update public.shopping_lists set owner_id = $1, family_id = null where id = $2`, [DAD, list.id])).rejects.toThrow(/permission denied/)
    // Archiving is how a list is put away.
    expect(await q(`update public.shopping_lists set archived_at = now() where id = $1 returning id`, [list.id])).toHaveLength(1)
    await expect(q(`delete from public.shopping_lists where id = $1`, [list.id])).rejects.toThrow(/permission denied/)
  })
})

describe('items and authorship', () => {
  it("can't be added in someone else's name or have their author changed", async () => {
    await asUser(DAD)
    await expect(q(`insert into public.shopping_items (name, user_id, list_id) values ('x', $1, $2)`, [MOM, dadList])).rejects.toThrow(/row-level security/)
    const item = await addItem(DAD, 'screws', dadList)
    await expect(q(`update public.shopping_items set user_id = $1 where id = $2`, [MOM, item.id])).rejects.toThrow(/permission denied/)
  })

  it("can't be moved onto a list the person can't use", async () => {
    const item = await addItem(DAD, 'bolts', dadList)
    await asUser(DAD)
    await expect(q(`update public.shopping_items set list_id = $1 where id = $2`, [momList, item.id])).rejects.toThrow(/row-level security/)
  })

  it('anon sees and changes nothing', async () => {
    await as('anon')
    await expect(q(`select * from public.shopping_items`)).rejects.toThrow(/permission denied/)
    await expect(q(`select * from public.shopping_lists`)).rejects.toThrow(/permission denied/)
  })
})

describe('share_shopping_list', () => {
  it("moves the caller's personal list, with its items, into their family", async () => {
    await asUser(NEWBIE)
    const [own] = await q(`insert into public.shopping_lists (owner_id, name) values ($1, 'Pharmacy') returning id`, [NEWBIE])
    await as('postgres')
    await q(`insert into public.family_members (family_id, user_id, role, display_name) values ($1, $2, 'viewer', 'Newbie')`, [familyId, NEWBIE])
    await addItem(NEWBIE, 'plasters', own.id)

    await asUser(MOM)
    await expect(q(`select public.share_shopping_list($1, $2)`, [own.id, familyId])).rejects.toThrow(/Only the owner/)

    await asUser(NEWBIE)
    await q(`select public.share_shopping_list($1, $2)`, [own.id, familyId])
    expect(await visibleItems(MOM)).toContain('plasters')
  })

  it("won't share into a family the caller isn't in", async () => {
    await asUser(STRANGER)
    const [own] = await q(`insert into public.shopping_lists (owner_id, name) values ($1, 'Mine') returning id`, [STRANGER])
    await expect(q(`select public.share_shopping_list($1, $2)`, [own.id, familyId])).rejects.toThrow(/Not a member/)
  })

  it('is not callable by anon, and the helpers are not callable by anyone in the app', async () => {
    await as('postgres')
    const rows = await q<{ fn: string; anon: boolean; auth: boolean }>(`
      select p.proname as fn,
             has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as auth
      from pg_proc p
      where p.proname in ('share_shopping_list', 'shopping_list_access', 'can_use_shopping_list', 'shopping_item_default_list')
      order by 1`)
    expect(rows).toEqual([
      { fn: 'can_use_shopping_list', anon: false, auth: true },
      { fn: 'share_shopping_list', anon: false, auth: true },
      { fn: 'shopping_item_default_list', anon: false, auth: false },
      { fn: 'shopping_list_access', anon: false, auth: false },
    ])
  })
})

describe('realtime', () => {
  it('publishes the lists and items next to the baby log', async () => {
    await as('postgres')
    const rows = await q(`select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1`)
    expect(rows.map(r => r.tablename)).toEqual(['baby_events', 'shopping_items', 'shopping_lists'])
  })
})

describe('every family member writes baby data', () => {
  it('lets a viewer add, change and remove babies and log entries', async () => {
    await asUser(GRANNY)
    const [baby] = await q(`insert into public.babies (family_id, name) values ($1, 'Noa') returning id`, [familyId])
    const [event] = await q(
      `insert into public.baby_events (baby_id, type, details, started_at) values ($1, 'diaper', '{"kind":"wet"}', now()) returning id, logged_by`,
      [baby.id],
    )
    expect(event.logged_by).toBe(GRANNY)
    expect(await q(`update public.baby_events set note = 'ok' where id = $1 returning id`, [event.id])).toHaveLength(1)
    expect(await q(`update public.babies set name = 'Noa B', deleted_at = now() where id = $1 returning id`, [baby.id])).toHaveLength(1)
  })

  it("still keeps people outside the family out, and log entries in the caller's own name", async () => {
    await asUser(MOM)
    const [baby] = await q(`insert into public.babies (family_id, name) values ($1, 'Ori') returning id`, [familyId])
    await asUser(STRANGER)
    await expect(q(`insert into public.babies (family_id, name) values ($1, 'X')`, [familyId])).rejects.toThrow(/row-level security/)
    await expect(
      q(`insert into public.baby_events (baby_id, type, details, started_at) values ($1, 'diaper', '{"kind":"wet"}', now())`, [baby.id]),
    ).rejects.toThrow(/row-level security|permission denied/)
  })

  it('still keeps managing the family to admins', async () => {
    await asUser(GRANNY)
    await expect(q(`insert into public.family_invites (family_id) values ($1)`, [familyId])).rejects.toThrow(/row-level security/)
    expect(await q(`update public.families set name = 'Mine' where id = $1 returning id`, [familyId])).toEqual([])
    // Other people's rows are outside a non-admin's update policy, so nothing matches.
    expect(await q(`update public.family_members set removed_at = now() where family_id = $1 and user_id = $2 returning user_id`, [familyId, DAD])).toEqual([])
    await expect(q(`update public.family_members set role = 'parent' where family_id = $1 and user_id = $2`, [familyId, GRANNY])).rejects.toThrow(/Only a parent/)
  })
})
