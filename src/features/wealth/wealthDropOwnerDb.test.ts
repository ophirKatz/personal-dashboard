// Replays the wealth, baby tracker, family and family-wealth migrations with wealth recorded under
// the old owner labels, then runs 20261215_drop_wealth_owner_labels.sql: it has to refuse while
// "yael" wealth is still unshared, and afterwards leave only family-member owners and a
// share_wealth() that takes just the family.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import wealthMigration from '../../../supabase/migrations/20261015_add_wealth.sql?raw'
import babyMigration from '../../../supabase/migrations/20261128_add_baby_tracker.sql?raw'
import familyMigration from '../../../supabase/migrations/20261130_add_families.sql?raw'
import familyWealthMigration from '../../../supabase/migrations/20261214_family_wealth.sql?raw'
import dropOwnerMigration from '../../../supabase/migrations/20261215_drop_wealth_owner_labels.sql?raw'

const db = new PGlite()

type Row = Record<string, any>
const q = async <T = Row>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows

type Role = 'anon' | 'authenticated' | 'postgres'
async function as(role: Role, uid = '') {
  await db.exec(`reset role; select set_config('test.uid', '${uid}', false);`)
  if (role !== 'postgres') await db.exec(`set role ${role}`)
}
const asUser = (uid: string) => as('authenticated', uid)

const OPHIR = '00000000-0000-0000-0000-0000000000c1'
const YAEL = '00000000-0000-0000-0000-0000000000c2'
const NEWBIE = '00000000-0000-0000-0000-0000000000c3'

let familyId: string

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

    insert into auth.users values ('${OPHIR}'), ('${YAEL}'), ('${NEWBIE}');
  `)
  await db.exec(wealthMigration)
  await db.exec(babyMigration)
  await as('postgres')
  await db.exec(familyMigration)

  await as('postgres')
  await q(`insert into public.wealth_items (user_id, name, owner) values ($1, 'Leumi', 'ophir'), ($1, 'Brokerage', 'yael'), ($1, 'Joint', 'shared')`, [OPHIR])
  await q(`insert into public.wealth_goals (user_id, name, target_amount, scope) values ($1, 'Hers', 500, '{yael}')`, [OPHIR])
  await db.exec(familyWealthMigration)

  await asUser(OPHIR)
  familyId = (await q<{ id: string }>(`select public.create_family('Us', 'Ophir') as id`))[0].id
  await as('postgres')
  await q(`insert into public.family_members (family_id, user_id, role, display_name) values ($1, $2, 'viewer', 'Yael')`, [familyId, YAEL])
}, 30_000)

afterAll(() => db.close())

describe('dropping the owner labels', () => {
  it('refuses while wealth labelled yael has not been shared, and changes nothing', async () => {
    await as('postgres')
    await expect(db.exec(dropOwnerMigration)).rejects.toThrow(/still labelled yael/)
    const cols = await q(`select column_name from information_schema.columns where table_name = 'wealth_items' and column_name in ('owner', 'owner_was_yael')`)
    expect(cols).toHaveLength(2)
  })

  it('goes through once that wealth has been shared with the family', async () => {
    await asUser(OPHIR)
    await q(`select public.share_wealth($1, $2)`, [familyId, YAEL])
    await as('postgres')
    await db.exec(dropOwnerMigration)

    const gone = await q(
      `select table_name, column_name from information_schema.columns
       where table_schema = 'public' and column_name in ('owner', 'owner_was_yael', 'scope', 'scope_was_yael')
         and table_name in ('wealth_items', 'wealth_goals')`,
    )
    expect(gone).toEqual([])
  })

  it('keeps each account on its family member', async () => {
    await as('postgres')
    const items = await q(`select name, owner_user_id, family_id from public.wealth_items order by name`)
    expect(items).toEqual([
      { name: 'Brokerage', owner_user_id: YAEL, family_id: familyId },
      { name: 'Joint', owner_user_id: null, family_id: familyId },
      { name: 'Leumi', owner_user_id: OPHIR, family_id: familyId },
    ])
    const goals = await q(`select name, scope_owner_ids, scope_shared from public.wealth_goals`)
    expect(goals).toEqual([{ name: 'Hers', scope_owner_ids: [YAEL], scope_shared: false }])
  })

  it('still needs something in scope for a goal', async () => {
    await asUser(OPHIR)
    await expect(
      q(
        `insert into public.wealth_goals (user_id, family_id, name, target_amount, scope_owner_ids, scope_shared)
         values ($1, $2, 'Empty', 5, '{}', false)`,
        [OPHIR, familyId],
      ),
    ).rejects.toThrow()
  })

  it('has accounts created afterwards work without the old column', async () => {
    await asUser(YAEL)
    const [row] = await q(
      `insert into public.wealth_items (user_id, family_id, name, owner_user_id) values ($1, $2, 'Pension', $1) returning owner_user_id`,
      [YAEL, familyId],
    )
    expect(row.owner_user_id).toBe(YAEL)
  })

  it('replaces share_wealth with a version that takes just the family', async () => {
    // Someone who recorded wealth on their own, then joined a family.
    await as('postgres')
    await q(`insert into public.family_members (family_id, user_id, role, display_name) values ($1, $2, 'viewer', 'Newbie')`, [familyId, NEWBIE])
    await asUser(NEWBIE)
    const [mine] = await q(`insert into public.wealth_items (user_id, name, owner_user_id) values ($1, 'Mine', $1) returning id`, [NEWBIE])
    await q(`insert into public.wealth_snapshots (user_id, item_id, recorded_on, balance) values ($1, $2, '2026-12-01', 10)`, [NEWBIE, mine.id])

    await expect(q(`select public.share_wealth($1, $2)`, [familyId, YAEL])).rejects.toThrow()
    await q(`select public.share_wealth($1)`, [familyId])

    await as('postgres')
    expect((await q(`select family_id, owner_user_id from public.wealth_items where name = 'Mine'`))[0]).toEqual({ family_id: familyId, owner_user_id: NEWBIE })
    expect((await q(`select family_id from public.wealth_snapshots where item_id = $1`, [mine.id]))[0].family_id).toBe(familyId)
  })

  it('still refuses people outside the family and anon', async () => {
    await as('anon')
    await expect(q(`select public.share_wealth($1)`, [familyId])).rejects.toThrow()
    await asUser('00000000-0000-0000-0000-0000000000c9')
    await expect(q(`select public.share_wealth($1)`, [familyId])).rejects.toThrow()
  })
})
