// Runs the wealth, baby tracker, family and family-wealth migrations against an in-process
// Postgres (PGlite), with wealth rows that existed before the family migration. Checks the
// carry-over of the old owner labels, who can see and change what, the guards on owners and
// families, and share_wealth().
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import wealthMigration from '../../../supabase/migrations/20261015_add_wealth.sql?raw'
import babyMigration from '../../../supabase/migrations/20261128_add_baby_tracker.sql?raw'
import familyMigration from '../../../supabase/migrations/20261130_add_families.sql?raw'
import familyWealthMigration from '../../../supabase/migrations/20261214_family_wealth.sql?raw'

const db = new PGlite()

type Row = Record<string, any>
const q = async <T = Row>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows

type Role = 'anon' | 'authenticated' | 'postgres'
async function as(role: Role, uid = '') {
  await db.exec(`reset role; select set_config('test.uid', '${uid}', false);`)
  if (role !== 'postgres') await db.exec(`set role ${role}`)
}
const asUser = (uid: string) => as('authenticated', uid)

const OPHIR = '00000000-0000-0000-0000-0000000000b1'
const YAEL = '00000000-0000-0000-0000-0000000000b2'
const STRANGER = '00000000-0000-0000-0000-0000000000b3'

let familyId: string
let leumi: string // Ophir's, before the family existed
let brokerage: string // labelled 'yael'
let joint: string // labelled 'shared'

beforeAll(async () => {
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid());
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select jsonb_build_object('email', null) $$;
    create publication supabase_realtime;

    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;

    insert into auth.users values ('${OPHIR}'), ('${YAEL}'), ('${STRANGER}');
  `)
  await db.exec(wealthMigration)
  await db.exec(babyMigration)
  await as('postgres')
  await db.exec(familyMigration)

  // Wealth recorded before families: all of it Ophir's rows, with the old labels.
  await as('postgres')
  leumi = (await q(`insert into public.wealth_items (user_id, name, owner) values ($1, 'Leumi', 'ophir') returning id`, [OPHIR]))[0].id
  brokerage = (await q(`insert into public.wealth_items (user_id, name, owner) values ($1, 'Brokerage', 'yael') returning id`, [OPHIR]))[0].id
  joint = (await q(`insert into public.wealth_items (user_id, name, owner) values ($1, 'Joint', 'shared') returning id`, [OPHIR]))[0].id
  await q(
    `insert into public.wealth_snapshots (user_id, item_id, recorded_on, balance) values
       ($1, $2, '2026-10-01', 100), ($1, $3, '2026-10-01', 50), ($1, $4, '2026-10-01', 25)`,
    [OPHIR, leumi, brokerage, joint],
  )
  await q(`insert into public.wealth_goals (user_id, name, target_amount) values ($1, 'Everything', 1000)`, [OPHIR])
  await q(`insert into public.wealth_goals (user_id, name, target_amount, scope) values ($1, 'Hers', 500, '{yael}')`, [OPHIR])
  await q(`insert into public.wealth_goals (user_id, name, target_amount, scope) values ($1, 'Mine', 500, '{ophir,shared}')`, [OPHIR])

  await db.exec(familyWealthMigration)

  await asUser(OPHIR)
  familyId = (await q<{ id: string }>(`select public.create_family('Us', 'Ophir') as id`))[0].id
  await as('postgres')
  await q(`insert into public.family_members (family_id, user_id, role, display_name) values ($1, $2, 'viewer', 'Yael')`, [familyId, YAEL])
}, 30_000)

afterAll(() => db.close())

const names = async (uid: string, table: string) => {
  await asUser(uid)
  return (await q<{ name: string }>(`select name from public.${table} order by name`)).map(r => r.name)
}

describe('carry-over of existing wealth', () => {
  it("turns 'ophir' into the row's user, 'shared' into nobody, and flags 'yael'", async () => {
    await as('postgres')
    const items = await q(`select name, owner_user_id, owner_was_yael, family_id from public.wealth_items order by name`)
    expect(items).toEqual([
      { name: 'Brokerage', owner_user_id: null, owner_was_yael: true, family_id: null },
      { name: 'Joint', owner_user_id: null, owner_was_yael: false, family_id: null },
      { name: 'Leumi', owner_user_id: OPHIR, owner_was_yael: false, family_id: null },
    ])
  })

  it('translates goal scopes the same way', async () => {
    await as('postgres')
    const goals = await q(`select name, scope_owner_ids, scope_shared, scope_was_yael from public.wealth_goals order by name`)
    expect(goals).toEqual([
      { name: 'Everything', scope_owner_ids: [OPHIR], scope_shared: true, scope_was_yael: true },
      { name: 'Hers', scope_owner_ids: [], scope_shared: false, scope_was_yael: true },
      { name: 'Mine', scope_owner_ids: [OPHIR], scope_shared: true, scope_was_yael: false },
    ])
  })

  it('keeps personal wealth private to its person', async () => {
    expect(await names(OPHIR, 'wealth_items')).toHaveLength(3)
    expect(await names(YAEL, 'wealth_items')).toEqual([])
    expect(await names(STRANGER, 'wealth_goals')).toEqual([])
  })

  it('closes the tables to anon', async () => {
    await as('anon')
    await expect(q(`select * from public.wealth_items`)).rejects.toThrow()
  })
})

describe('share_wealth', () => {
  it('needs to be told who the Yael accounts belong to', async () => {
    await asUser(OPHIR)
    await expect(q(`select public.share_wealth($1)`, [familyId])).rejects.toThrow(/Say who/)
  })

  it('refuses a family the caller is not in, and an owner who is not in the family', async () => {
    await asUser(STRANGER)
    await expect(q(`select public.share_wealth($1, $2)`, [familyId, YAEL])).rejects.toThrow(/Not a member/)
    await asUser(OPHIR)
    await expect(q(`select public.share_wealth($1, $2)`, [familyId, STRANGER])).rejects.toThrow(/not in the family/)
  })

  it('refuses callers who are not signed in', async () => {
    await as('anon')
    await expect(q(`select public.share_wealth($1, $2)`, [familyId, YAEL])).rejects.toThrow()
  })

  it("moves everything into the family and gives each account its member", async () => {
    await asUser(OPHIR)
    await q(`select public.share_wealth($1, $2)`, [familyId, YAEL])

    await as('postgres')
    const items = await q(`select name, owner_user_id, owner_was_yael, family_id from public.wealth_items order by name`)
    expect(items).toEqual([
      { name: 'Brokerage', owner_user_id: YAEL, owner_was_yael: false, family_id: familyId },
      { name: 'Joint', owner_user_id: null, owner_was_yael: false, family_id: familyId },
      { name: 'Leumi', owner_user_id: OPHIR, owner_was_yael: false, family_id: familyId },
    ])
    const goals = await q(`select name, scope_owner_ids, scope_shared, scope_was_yael, family_id from public.wealth_goals order by name`)
    expect(goals).toEqual([
      { name: 'Everything', scope_owner_ids: [OPHIR, YAEL], scope_shared: true, scope_was_yael: false, family_id: familyId },
      { name: 'Hers', scope_owner_ids: [YAEL], scope_shared: false, scope_was_yael: false, family_id: familyId },
      { name: 'Mine', scope_owner_ids: [OPHIR], scope_shared: true, scope_was_yael: false, family_id: familyId },
    ])
    const snapshots = await q(`select distinct family_id from public.wealth_snapshots`)
    expect(snapshots).toEqual([{ family_id: familyId }])
  })

  it('is safe to run again', async () => {
    await asUser(OPHIR)
    await q(`select public.share_wealth($1)`, [familyId])
    expect(await names(OPHIR, 'wealth_items')).toHaveLength(3)
  })
})

describe('family access', () => {
  it('lets every active member read the family wealth, and nobody else', async () => {
    expect(await names(YAEL, 'wealth_items')).toEqual(['Brokerage', 'Joint', 'Leumi'])
    expect(await names(YAEL, 'wealth_goals')).toEqual(['Everything', 'Hers', 'Mine'])
    await asUser(YAEL)
    expect(await q(`select 1 from public.wealth_snapshots`)).toHaveLength(3)
    expect(await names(STRANGER, 'wealth_items')).toEqual([])
    await asUser(STRANGER)
    expect(await q(`select 1 from public.wealth_snapshots`)).toHaveLength(0)
  })

  it('lets a plain member add and change accounts, balances and goals', async () => {
    await asUser(YAEL)
    const [added] = await q(
      `insert into public.wealth_items (user_id, family_id, name, owner_user_id) values ($1, $2, 'Pension', $1) returning id, family_id`,
      [YAEL, familyId],
    )
    expect(added.family_id).toBe(familyId)
    // A snapshot takes its account's family, whatever the client sent.
    const [snap] = await q(
      `insert into public.wealth_snapshots (user_id, item_id, recorded_on, balance) values ($1, $2, '2026-11-01', 10) returning family_id`,
      [YAEL, added.id],
    )
    expect(snap.family_id).toBe(familyId)
    // The other person can record a balance on it, and overwrite the same day (the app upserts).
    await asUser(OPHIR)
    await q(
      `insert into public.wealth_snapshots (user_id, item_id, recorded_on, balance) values ($1, $2, '2026-11-01', 20)
       on conflict (item_id, recorded_on) do update set balance = excluded.balance, user_id = excluded.user_id`,
      [OPHIR, added.id],
    )
    expect((await q(`select balance, user_id from public.wealth_snapshots where item_id = $1`, [added.id]))[0]).toEqual({
      balance: '20.00',
      user_id: OPHIR,
    })
    await q(`update public.wealth_items set name = 'Pension fund' where id = $1`, [added.id])
    await asUser(YAEL)
    const [goal] = await q(
      `insert into public.wealth_goals (user_id, family_id, name, target_amount, scope_owner_ids, scope_shared)
       values ($1, $2, 'House', 100, $3, false) returning family_id`,
      [YAEL, familyId, [OPHIR, YAEL]],
    )
    expect(goal.family_id).toBe(familyId)
  })

  it('refuses writes by people outside the family', async () => {
    await asUser(STRANGER)
    await expect(
      q(`insert into public.wealth_items (user_id, family_id, name) values ($1, $2, 'Sneaky')`, [STRANGER, familyId]),
    ).rejects.toThrow()
    await expect(
      q(`insert into public.wealth_snapshots (user_id, item_id, recorded_on, balance) values ($1, $2, '2026-11-02', 1)`, [STRANGER, leumi]),
    ).rejects.toThrow()
    // Updates and deletes simply see no rows.
    expect(await q(`update public.wealth_items set name = 'x' returning id`)).toHaveLength(0)
    expect(await q(`delete from public.wealth_items returning id`)).toHaveLength(0)
  })

  it("doesn't let anyone record something in another person's name", async () => {
    await asUser(YAEL)
    await expect(
      q(`insert into public.wealth_items (user_id, family_id, name) values ($1, $2, 'Forged')`, [OPHIR, familyId]),
    ).rejects.toThrow()
  })

  it('refuses an owner who is not in the family, and goals that count outsiders', async () => {
    await asUser(OPHIR)
    await expect(
      q(`insert into public.wealth_items (user_id, family_id, name, owner_user_id) values ($1, $2, 'Odd', $3)`, [OPHIR, familyId, STRANGER]),
    ).rejects.toThrow(/not in this family/)
    await expect(
      q(
        `insert into public.wealth_goals (user_id, family_id, name, target_amount, scope_owner_ids) values ($1, $2, 'Odd', 5, $3)`,
        [OPHIR, familyId, [STRANGER]],
      ),
    ).rejects.toThrow(/in the family/)
  })

  it('refuses a goal with nobody in scope', async () => {
    await asUser(OPHIR)
    await expect(
      q(
        `insert into public.wealth_goals (user_id, family_id, name, target_amount, scope_owner_ids, scope_shared)
         values ($1, $2, 'Empty', 5, '{}', false)`,
        [OPHIR, familyId],
      ),
    ).rejects.toThrow()
  })

  it('does not let the app move rows between families', async () => {
    await asUser(OPHIR)
    await expect(q(`update public.wealth_items set family_id = null where id = $1`, [leumi])).rejects.toThrow(/share_wealth/)
  })

  it("keeps a new personal row private, and off other people's accounts", async () => {
    await asUser(STRANGER)
    const [own] = await q(`insert into public.wealth_items (user_id, name) values ($1, 'Mine') returning id`, [STRANGER])
    expect(await names(OPHIR, 'wealth_items')).not.toContain('Mine')
    // A balance can't be added to an account that is someone else's personal one.
    await asUser(OPHIR)
    await expect(
      q(`insert into public.wealth_snapshots (user_id, item_id, recorded_on, balance) values ($1, $2, '2026-11-02', 1)`, [OPHIR, own.id]),
    ).rejects.toThrow()
    // A personal account can't name someone else as its owner.
    await asUser(STRANGER)
    await expect(
      q(`insert into public.wealth_items (user_id, name, owner_user_id) values ($1, 'Odd', $2)`, [STRANGER, OPHIR]),
    ).rejects.toThrow()
  })

  it('keeps a former member\'s accounts editable by the family', async () => {
    await as('postgres')
    await q(`update public.family_members set removed_at = now() where family_id = $1 and user_id = $2`, [familyId, YAEL])
    await asUser(OPHIR)
    const rows = await q(`update public.wealth_items set notes = 'check' where owner_user_id = $1 returning id`, [YAEL])
    expect(rows.length).toBeGreaterThan(0)
    expect(await names(YAEL, 'wealth_items')).toEqual([])
  })
})

describe('family code', () => {
  it('starts as 0000, is readable by members and changed by admins only', async () => {
    await as('postgres')
    await q(`update public.family_members set removed_at = null where family_id = $1 and user_id = $2`, [familyId, YAEL])

    await asUser(YAEL)
    expect((await q(`select lock_code from public.families`))[0].lock_code).toBe('0000')
    // A plain member's update just sees no rows.
    expect(await q(`update public.families set lock_code = '1111' returning id`)).toHaveLength(0)

    await asUser(OPHIR)
    expect(await q(`update public.families set lock_code = '4821' returning lock_code`)).toEqual([{ lock_code: '4821' }])
    await expect(q(`update public.families set lock_code = '12' where id = $1`, [familyId])).rejects.toThrow()

    await asUser(STRANGER)
    expect(await q(`select lock_code from public.families`)).toHaveLength(0)
  })
})
