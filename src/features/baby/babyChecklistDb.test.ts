// Runs the checklist migration against an in-process Postgres (PGlite), after the baby and family
// migrations it builds on: who can see and change a baby's checklist, and what it starts with.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import tracker from '../../../supabase/migrations/20261128_add_baby_tracker.sql?raw'
import families from '../../../supabase/migrations/20261130_add_families.sql?raw'
import writes from '../../../supabase/migrations/20261202_family_members_write_shared_data.sql?raw'
import checklist from '../../../supabase/migrations/20261224_add_baby_checklist.sql?raw'

const db = new PGlite()
const q = async <T = Record<string, any>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows

async function as(role: 'anon' | 'authenticated' | 'postgres', uid = '') {
  await db.exec(`reset role; select set_config('test.uid', '${uid}', false);`)
  if (role !== 'postgres') await db.exec(`set role ${role}`)
}

const MOM = '00000000-0000-0000-0000-0000000000a1'
const STRANGER = '00000000-0000-0000-0000-0000000000a4'

let familyId: string
let oldBaby: string

beforeAll(async () => {
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid());
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
    create publication supabase_realtime;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    insert into auth.users values ('${MOM}'), ('${STRANGER}');
  `)
  await db.exec(tracker)
  await db.exec(families)
  await db.exec(writes)

  // A baby that is there before the checklist migration.
  await as('authenticated', MOM)
  familyId = (await q<{ id: string }>(`select public.create_family('Us', 'Mom') as id`))[0].id
  oldBaby = (await q<{ id: string }>(`insert into public.babies (family_id, name) values ($1, 'Noa') returning id`, [familyId]))[0].id
  await as('postgres')
  await db.exec(checklist)
}, 30_000)

afterAll(() => db.close())

const titles = async (babyId: string) =>
  (await q<{ title: string }>(`select title from public.baby_checklist_items where baby_id = $1 and position <= 6 order by position`, [babyId])).map(r => r.title)

const SEEDED = ['קופת חולים', 'ביטוח בריאות פרטי', 'חיסכון לכל ילד', 'חיסכון נוסף', 'נקודות זיכוי', 'חשבון המים']

describe('baby checklist', () => {
  it('gives the six items to babies that exist and to babies added later', async () => {
    await as('authenticated', MOM)
    expect(await titles(oldBaby)).toEqual(SEEDED)
    const [{ id }] = await q<{ id: string }>(`insert into public.babies (family_id, name) values ($1, 'Ori') returning id`, [familyId])
    expect(await titles(id)).toEqual(SEEDED)
  })

  it('lets a family member add, tick and untick, stamping who ticked', async () => {
    await as('authenticated', MOM)
    const [{ id }] = await q<{ id: string }>(
      `insert into public.baby_checklist_items (baby_id, title, position) values ($1, 'Passport', 7) returning id`,
      [oldBaby],
    )
    const tick = async (value: string) =>
      (await q(`update public.baby_checklist_items set done_at = ${value} where id = $1 returning done_by`, [id]))[0]
    expect(await tick('now()')).toEqual({ done_by: MOM })
    expect(await tick('null')).toEqual({ done_by: null })
  })

  it('hides the list from strangers and anon, and never lets a client remove rows', async () => {
    await as('authenticated', STRANGER)
    expect(await titles(oldBaby)).toEqual([])
    await expect(q(`insert into public.baby_checklist_items (baby_id, title) values ($1, 'x')`, [oldBaby])).rejects.toThrow(/row-level security/)
    await as('anon')
    await expect(titles(oldBaby)).rejects.toThrow(/permission denied/)
    await as('authenticated', MOM)
    await expect(q(`delete from public.baby_checklist_items`)).rejects.toThrow(/permission denied/)
    await expect(q(`select private.seed_baby_checklist($1)`, [oldBaby])).rejects.toThrow(/permission denied/)
  })
})
