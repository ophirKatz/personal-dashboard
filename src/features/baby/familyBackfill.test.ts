// What happens to the data that exists when 20261130_add_families.sql is applied. The first
// migration is run and seeded the way the app used it before families existed (production had
// one baby, two parents, an invite and an entry), then the second one is applied and the
// people, invites and entries are checked, so the carry-over is tested rather than assumed.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import babyMigration from '../../../supabase/migrations/20261128_add_baby_tracker.sql?raw'
import familyMigration from '../../../supabase/migrations/20261130_add_families.sql?raw'

const db = new PGlite()

type Row = Record<string, any>
const q = async <T = Row>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows

type Role = 'anon' | 'authenticated' | 'postgres'
async function as(role: Role, uid = '', email = '') {
  await db.exec(`reset role; select set_config('test.uid', '${uid}', false), set_config('test.email', '${email}', false);`)
  if (role !== 'postgres') await db.exec(`set role ${role}`)
}

const MOM = '00000000-0000-0000-0000-0000000000a1'
const DAD = '00000000-0000-0000-0000-0000000000a2'
const GRANNY = '00000000-0000-0000-0000-0000000000a3'
const STRANGER = '00000000-0000-0000-0000-0000000000a4'
const NEWCOMER = '00000000-0000-0000-0000-0000000000a5'
const EMAIL: Record<string, string> = {
  [MOM]: 'mom@example.com',
  [DAD]: 'dad@example.com',
  [GRANNY]: 'granny@example.com',
  [STRANGER]: 'stranger@example.com',
  [NEWCOMER]: 'new@example.com',
}
const asUser = (uid: string) => as('authenticated', uid, EMAIL[uid])

// The state before the migration: Mom's baby (Dad is a parent, Granny was a viewer and has left,
// one invite is outstanding, one sleep is running), and an unrelated baby of the stranger's.
const before = { noa: '', other: '', token: '', sleepId: '', otherEventId: '' }

beforeAll(async () => {
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid());
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select jsonb_build_object('email', nullif(current_setting('test.email', true), '')) $$;
    create publication supabase_realtime;

    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;

    insert into auth.users values ('${MOM}'), ('${DAD}'), ('${GRANNY}'), ('${STRANGER}'), ('${NEWCOMER}');
  `)
  await db.exec(babyMigration)

  await asUser(MOM)
  before.noa = (await q<{ id: string }>(`select public.create_baby('Noa', '2026-11-20', 'female', 'Mom') as id`))[0].id
  await as('postgres')
  await q(
    `insert into public.baby_members (baby_id, user_id, role, display_name, removed_at)
     values ($1, $2, 'parent', 'Dad', null), ($1, $3, 'viewer', 'Granny', now())`,
    [before.noa, DAD, GRANNY],
  )
  await asUser(MOM)
  before.token = (await q<{ token: string }>(`insert into public.baby_invites (baby_id, invited_email) values ($1, 'new@example.com') returning token`, [before.noa]))[0].token
  before.sleepId = (
    await q<{ id: string }>(`insert into public.baby_events (baby_id, type, details, in_progress) values ($1, 'sleep', '{}', true) returning id`, [before.noa])
  )[0].id

  await asUser(STRANGER)
  before.other = (await q<{ id: string }>(`select public.create_baby('Lior', null, null, 'S') as id`))[0].id
  before.otherEventId = (
    await q<{ id: string }>(`insert into public.baby_events (baby_id, type, details) values ($1, 'diaper', '{"kind":"wet"}') returning id`, [before.other])
  )[0].id

  await as('postgres')
  await db.exec(familyMigration)
}, 30_000)

afterAll(() => db.close())

describe('carrying existing data over', () => {
  it('makes a family for each existing baby, with the same people', async () => {
    await as('postgres')
    const [baby] = await q(`select * from public.babies where id = $1`, [before.noa])
    expect(baby).toMatchObject({ name: 'Noa', created_by: MOM, deleted_at: null })

    const [family] = await q(`select * from public.families where id = $1`, [baby.family_id])
    expect(family).toMatchObject({ name: 'Our family', created_by: MOM })

    const members = await q(`select user_id, role, display_name, removed_at from public.family_members where family_id = $1 order by display_name`, [baby.family_id])
    expect(members.map(m => [m.user_id, m.role, m.display_name, m.removed_at !== null])).toEqual([
      [DAD, 'parent', 'Dad', false],
      // Someone who had already left stays as someone who left.
      [GRANNY, 'viewer', 'Granny', true],
      [MOM, 'parent', 'Mom', false],
    ])

    // The unrelated baby got a family of its own, so nothing is shared that wasn't before.
    const [otherBaby] = await q(`select family_id from public.babies where id = $1`, [before.other])
    expect(otherBaby.family_id).not.toBe(baby.family_id)
    expect(await q(`select * from public.families`)).toHaveLength(2)
  })

  it('keeps the entries where they were, visible to the same people', async () => {
    await asUser(DAD)
    expect((await q(`select id from public.baby_events`)).map(r => r.id)).toEqual([before.sleepId])
    await asUser(MOM)
    expect((await q(`select id from public.baby_events`)).map(r => r.id)).toEqual([before.sleepId])
    await asUser(STRANGER)
    expect((await q(`select id from public.baby_events`)).map(r => r.id)).toEqual([before.otherEventId])
    // Someone who had left still can't see anything.
    await asUser(GRANNY)
    expect(await q(`select id from public.baby_events`)).toHaveLength(0)
  })

  it('lets either parent keep using the running timer', async () => {
    await asUser(DAD)
    const [stopped] = await q(
      `update public.baby_events set in_progress = false, ended_at = now() where id = $1 returning in_progress, updated_by`,
      [before.sleepId],
    )
    expect(stopped).toEqual({ in_progress: false, updated_by: DAD })
  })

  it('keeps the invite link that was already sent working, and it joins the whole family', async () => {
    await as('postgres')
    const [{ family_id: familyId }] = await q(`select family_id from public.babies where id = $1`, [before.noa])
    await asUser(NEWCOMER)
    const [{ r }] = await q<{ r: Row }>(`select public.accept_family_invite($1, 'Aunt') as r`, [before.token])
    expect(r).toEqual({ status: 'ok', family_id: familyId })
    expect((await q(`select name from public.babies`)).map(b => b.name)).toEqual(['Noa'])
  })

  it('closes the old per-baby membership to the app', async () => {
    await asUser(MOM)
    await expect(q(`select * from public.baby_members`)).rejects.toThrow(/permission denied/)
    await expect(q(`select * from public.baby_invites`)).rejects.toThrow(/permission denied/)
    await expect(q(`select public.create_baby('Sneaky', null, null, 'M')`)).rejects.toThrow(/permission denied/)
    await expect(q(`select public.accept_baby_invite('x', 'y')`)).rejects.toThrow(/permission denied/)
  })

  // Last, because it removes the old tables. These are the statements SETUP.md (step 1q) tells you to run.
  it('can have the old tables removed afterwards without touching anything in use', async () => {
    await as('postgres')
    await db.exec(`
      drop table public.baby_invites;
      drop table public.baby_members;
      drop function public.create_baby(text, date, text, text);
      drop function public.accept_baby_invite(text, text);
      drop function private.guard_baby_member_update();
    `)
    await asUser(MOM)
    expect((await q(`select id from public.baby_events`)).map(r => r.id)).toEqual([before.sleepId])
    expect((await q(`select name from public.babies`)).map(b => b.name)).toEqual(['Noa'])
    const [{ id: familyId }] = await q<{ id: string }>(`select public.create_family('Still works', 'Mom') as id`)
    expect(familyId).toBeTruthy()
  })
})
