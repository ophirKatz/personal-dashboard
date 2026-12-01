// Runs supabase/migrations/20261128_add_baby_tracker.sql, 20261130_add_families.sql and
// 20261202_family_members_write_shared_data.sql against an in-process Postgres (PGlite) with just enough of Supabase's auth stubbed, and checks
// the sharing rules at the database: who sees which babies and entries, who may change them,
// and how someone gets let in. (The entry rules themselves are in babyTrackerDb.test.ts, and the
// carry-over of existing data is in familyBackfill.test.ts.)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import babyMigration from '../../../supabase/migrations/20261128_add_baby_tracker.sql?raw'
import familyMigration from '../../../supabase/migrations/20261130_add_families.sql?raw'
import memberWritesMigration from '../../../supabase/migrations/20261202_family_members_write_shared_data.sql?raw'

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
const EMAIL: Record<string, string> = {
  [MOM]: 'mom@example.com',
  [DAD]: 'Dad@Example.com',
  [GRANNY]: 'granny@example.com',
  [STRANGER]: 'stranger@example.com',
}
const asUser = (uid: string) => as('authenticated', uid, EMAIL[uid])

let familyId: string
let noa: string
let ori: string

async function addBaby(uid: string, name: string, family = familyId, birthDate: string | null = null) {
  await asUser(uid)
  const [row] = await q(`insert into public.babies (family_id, name, birth_date) values ($1, $2, $3) returning *`, [family, name, birthDate])
  return row
}

async function logEvent(uid: string, babyId: string, overrides: Row = {}) {
  await asUser(uid)
  const e: Row = { type: 'diaper', details: { kind: 'wet' }, started_at: '2026-11-30T10:00:00Z', ...overrides }
  const [row] = await q(
    `insert into public.baby_events (baby_id, type, details, started_at, ended_at, in_progress, note)
     values ($1, $2, $3, $4, $5, $6, $7) returning *`,
    [babyId, e.type, JSON.stringify(e.details), e.started_at, e.ended_at ?? null, e.in_progress ?? false, e.note ?? null],
  )
  return row
}

async function invite(uid: string, email: string | null = null, role = 'parent', family = familyId) {
  await asUser(uid)
  const [row] = await q(`insert into public.family_invites (family_id, invited_email, role) values ($1, $2, $3) returning *`, [family, email, role])
  return row
}

const accept = async (uid: string, token: string, name = 'Dad') => {
  await asUser(uid)
  return (await q<{ r: Row }>(`select public.accept_family_invite($1, $2) as r`, [token, name]))[0].r
}

const isMember = async (uid: string, family = familyId) => {
  await as('postgres')
  const rows = await q(`select 1 from public.family_members where family_id = $1 and user_id = $2 and removed_at is null`, [family, uid])
  return rows.length > 0
}

async function newUser(id: string, email: string) {
  await as('postgres')
  await q(`insert into auth.users values ($1)`, [id])
  EMAIL[id] = email
}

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

    insert into auth.users values ('${MOM}'), ('${DAD}'), ('${GRANNY}'), ('${STRANGER}');
  `)
  await db.exec(babyMigration)

  await as('postgres')
  await db.exec(familyMigration)
  await as('postgres')
  await db.exec(memberWritesMigration)
}, 30_000)

afterAll(() => db.close())

beforeEach(async () => {
  await as('postgres')
  await db.exec(`truncate public.families cascade`)
  // Mom sets the family up with two children; Dad joins as a parent (admin) and Granny as a viewer
  // (member). Every member writes the babies and their logs; only parents manage the family.
  await asUser(MOM)
  familyId = (await q<{ id: string }>(`select public.create_family('The Ms', 'Mom') as id`))[0].id
  noa = (await addBaby(MOM, 'Noa')).id
  ori = (await addBaby(MOM, 'Ori', familyId, '2026-12-01')).id
  await as('postgres')
  await q(
    `insert into public.family_members (family_id, user_id, role, display_name)
     values ($1, $2, 'parent', 'Dad'), ($1, $3, 'viewer', 'Granny')`,
    [familyId, DAD, GRANNY],
  )
})

describe('create_family', () => {
  it('creates the family and makes the caller its first parent', async () => {
    await asUser(STRANGER)
    const [{ id }] = await q<{ id: string }>(`select public.create_family('  The Ss ', ' Dad ') as id`)
    expect((await q(`select * from public.families where id = $1`, [id]))[0]).toMatchObject({ name: 'The Ss', created_by: STRANGER })
    expect((await q(`select * from public.family_members where family_id = $1`, [id]))[0]).toMatchObject({
      user_id: STRANGER,
      role: 'parent',
      display_name: 'Dad',
      removed_at: null,
    })
  })

  it('falls back to a default name', async () => {
    await asUser(STRANGER)
    const [{ id }] = await q<{ id: string }>(`select public.create_family('   ', 'Me') as id`)
    expect((await q(`select name from public.families where id = $1`, [id]))[0].name).toBe('Our family')
  })

  it('needs a display name, and a family name that is not too long', async () => {
    await asUser(STRANGER)
    await expect(q(`select public.create_family('Ss', ' ')`)).rejects.toThrow(/check/)
    await expect(q(`select public.create_family($1, 'Me')`, ['x'.repeat(61)])).rejects.toThrow(/check/)
  })

  it('is not callable without signing in', async () => {
    await as('anon')
    await expect(q(`select public.create_family('Ss', 'Me')`)).rejects.toThrow(/permission denied/)
  })

  it('cannot be bypassed by inserting straight into the tables', async () => {
    await asUser(STRANGER)
    await expect(q(`insert into public.families (name) values ('Sneaky')`)).rejects.toThrow(/permission denied/)
    await expect(
      q(`insert into public.family_members (family_id, user_id, role, display_name) values ($1, $2, 'parent', 'Me')`, [familyId, STRANGER]),
    ).rejects.toThrow(/permission denied/)
  })
})

describe('who can see a family', () => {
  beforeEach(async () => {
    await logEvent(MOM, noa)
    await logEvent(MOM, ori)
    await invite(MOM)
  })

  it('shows members the family, its people, its babies and the entries of every baby', async () => {
    for (const uid of [MOM, DAD, GRANNY]) {
      await asUser(uid)
      expect(await q(`select * from public.families`)).toHaveLength(1)
      expect(await q(`select * from public.family_members`)).toHaveLength(3)
      expect(await q(`select * from public.babies`)).toHaveLength(2)
      expect(await q(`select * from public.baby_events`)).toHaveLength(2)
    }
  })

  it('shows a stranger nothing at all', async () => {
    await asUser(STRANGER)
    for (const table of ['families', 'family_members', 'family_invites', 'babies', 'baby_events']) {
      expect(await q(`select * from public.${table}`)).toHaveLength(0)
    }
  })

  it('gives anon no access to any of the tables', async () => {
    await as('anon')
    for (const table of ['families', 'family_members', 'family_invites', 'babies', 'baby_events']) {
      await expect(q(`select * from public.${table}`)).rejects.toThrow(/permission denied/)
    }
  })

  it("keeps one family's babies and log out of another family's members", async () => {
    await asUser(STRANGER)
    const [{ id: otherFamily }] = await q<{ id: string }>(`select public.create_family('Other', 'S') as id`)
    const other = await addBaby(STRANGER, 'Lior', otherFamily)
    await logEvent(STRANGER, other.id, { note: 'private' })
    await asUser(DAD)
    expect((await q(`select id from public.babies order by name`)).map(r => r.id)).toEqual([noa, ori])
    expect((await q(`select distinct baby_id from public.baby_events`)).map(r => r.baby_id).sort()).toEqual([noa, ori].sort())
    await asUser(STRANGER)
    expect(await q(`select * from public.babies`)).toHaveLength(1)
  })

  it('hides the invite tokens from viewers', async () => {
    await asUser(GRANNY)
    expect(await q(`select * from public.family_invites`)).toHaveLength(0)
    await asUser(DAD)
    expect(await q(`select * from public.family_invites`)).toHaveLength(1)
  })
})

describe('the family', () => {
  it('lets a parent rename it, but not a viewer or a stranger', async () => {
    await asUser(DAD)
    await q(`update public.families set name = 'The Ds' where id = $1`, [familyId])
    expect((await q(`select name from public.families`))[0].name).toBe('The Ds')
    await asUser(GRANNY)
    await q(`update public.families set name = 'Hacked' where id = $1`, [familyId])
    await asUser(STRANGER)
    await q(`update public.families set name = 'Hacked' where id = $1`, [familyId])
    await asUser(MOM)
    expect((await q(`select name from public.families`))[0].name).toBe('The Ds')
  })

  it('needs a name, and cannot be removed or have its creator changed', async () => {
    await asUser(MOM)
    await expect(q(`update public.families set name = ' ' where id = $1`, [familyId])).rejects.toThrow(/check/)
    await expect(q(`update public.families set created_by = $1 where id = $2`, [DAD, familyId])).rejects.toThrow(/permission denied/)
    await expect(q(`delete from public.families where id = $1`, [familyId])).rejects.toThrow(/permission denied/)
  })
})

describe('babies', () => {
  it('can be added by any member, who is recorded as the creator', async () => {
    const baby = await addBaby(DAD, 'Gal', familyId, '2026-12-05')
    expect(baby).toMatchObject({ name: 'Gal', family_id: familyId, created_by: DAD, deleted_at: null })
    expect(baby.birth_date).toBeTruthy()
  })

  it('can be added by a viewer too, but not by a stranger or to a family the caller is not in', async () => {
    expect(await addBaby(GRANNY, 'Gal')).toMatchObject({ created_by: GRANNY })
    await expect(addBaby(STRANGER, 'Nope')).rejects.toThrow(/row-level security/)
  })

  it('needs a name, and the creator cannot be chosen by the client', async () => {
    await asUser(MOM)
    await expect(q(`insert into public.babies (family_id, name) values ($1, ' ')`, [familyId])).rejects.toThrow(/check/)
    await expect(q(`insert into public.babies (family_id, name, created_by) values ($1, 'X', $2)`, [familyId, DAD])).rejects.toThrow(/permission denied/)
  })

  it('shows a baby added later to people who are already in the family', async () => {
    await addBaby(MOM, 'Gal')
    await asUser(GRANNY)
    expect((await q(`select name from public.babies order by name`)).map(r => r.name)).toEqual(['Gal', 'Noa', 'Ori'])
  })

  it('lets any member edit the name, birth date and sex', async () => {
    await asUser(DAD)
    await q(`update public.babies set name = 'Noa M', birth_date = '2026-12-02', sex = 'female' where id = $1`, [noa])
    expect((await q(`select name, birth_date::text as d from public.babies where id = $1`, [noa]))[0]).toEqual({ name: 'Noa M', d: '2026-12-02' })
  })

  it("lets a viewer edit one, but not a stranger, and nobody change whose it is", async () => {
    await asUser(GRANNY)
    expect(await q(`update public.babies set name = 'Noa G' where id = $1 returning id`, [noa])).toHaveLength(1)
    await q(`update public.babies set name = 'Noa' where id = $1`, [noa])
    await asUser(STRANGER)
    await q(`update public.babies set name = 'Hacked' where id = $1`, [noa])
    await asUser(MOM)
    expect((await q(`select name from public.babies where id = $1`, [noa]))[0].name).toBe('Noa')
    await expect(q(`update public.babies set created_by = $1 where id = $2`, [DAD, noa])).rejects.toThrow(/permission denied/)
    await expect(q(`update public.babies set family_id = gen_random_uuid() where id = $1`, [noa])).rejects.toThrow(/permission denied/)
  })

  it('is removed by marking it, so it can be brought back with its log', async () => {
    const e = await logEvent(MOM, ori, { note: 'keep me' })
    await asUser(DAD)
    await q(`update public.babies set deleted_at = now() where id = $1`, [ori])
    // Still readable, which is what lets the app offer Undo.
    expect((await q(`select deleted_at from public.babies where id = $1`, [ori]))[0].deleted_at).not.toBeNull()
    await q(`update public.babies set deleted_at = null where id = $1`, [ori])
    expect((await q(`select deleted_at from public.babies where id = $1`, [ori]))[0].deleted_at).toBeNull()
    expect((await q(`select note from public.baby_events where id = $1`, [e.id]))[0].note).toBe('keep me')
  })

  it("can be removed (and brought back) by a viewer, but not by a stranger", async () => {
    await asUser(STRANGER)
    await q(`update public.babies set deleted_at = now() where id = $1`, [noa])
    await asUser(GRANNY)
    expect((await q(`select deleted_at from public.babies where id = $1`, [noa]))[0].deleted_at).toBeNull()
    await q(`update public.babies set deleted_at = now() where id = $1`, [noa])
    expect((await q(`select deleted_at from public.babies where id = $1`, [noa]))[0].deleted_at).not.toBeNull()
    await q(`update public.babies set deleted_at = null where id = $1`, [noa])
  })

  it('cannot be deleted from the app', async () => {
    await asUser(MOM)
    await expect(q(`delete from public.babies where id = $1`, [noa])).rejects.toThrow(/permission denied/)
  })
})

describe('entries of several babies', () => {
  it("lets any member log for any of the family's babies, but not a stranger", async () => {
    await expect(logEvent(MOM, noa)).resolves.toBeTruthy()
    await expect(logEvent(DAD, ori)).resolves.toBeTruthy()
    await expect(logEvent(GRANNY, noa)).resolves.toMatchObject({ logged_by: GRANNY })
    await expect(logEvent(STRANGER, ori)).rejects.toThrow(/row-level security/)
  })

  it('runs one timer of a kind per baby, not per family', async () => {
    await logEvent(MOM, noa, { type: 'sleep', details: {}, in_progress: true })
    await expect(logEvent(MOM, ori, { type: 'sleep', details: {}, in_progress: true })).resolves.toBeTruthy()
    await expect(logEvent(DAD, noa, { type: 'sleep', details: {}, in_progress: true })).rejects.toThrow(/baby_events_one_running/)
  })

  it('can be moved to another baby of the same family by any member', async () => {
    const e = await logEvent(MOM, noa, { note: 'wrong baby' })
    await asUser(DAD)
    const [moved] = await q(`update public.baby_events set baby_id = $1 where id = $2 returning baby_id, updated_by`, [ori, e.id])
    expect(moved).toEqual({ baby_id: ori, updated_by: DAD })
  })

  it("can't be moved by a stranger, or to a baby in a family the caller is not in", async () => {
    const e = await logEvent(MOM, noa)
    await asUser(STRANGER)
    await q(`update public.baby_events set baby_id = $1 where id = $2`, [ori, e.id])
    const [{ id: otherFamily }] = await q<{ id: string }>(`select public.create_family('Other', 'S') as id`)
    const other = await addBaby(STRANGER, 'Lior', otherFamily)
    await asUser(MOM)
    await expect(q(`update public.baby_events set baby_id = $1 where id = $2`, [other.id, e.id])).rejects.toThrow(/row-level security/)
    expect((await q(`select baby_id from public.baby_events where id = $1`, [e.id]))[0].baby_id).toBe(noa)
  })

  it('keeps entries marked deleted rather than removing them', async () => {
    const e = await logEvent(MOM, noa)
    await asUser(DAD)
    await q(`update public.baby_events set deleted_at = now() where id = $1`, [e.id])
    await expect(q(`delete from public.baby_events where id = $1`, [e.id])).rejects.toThrow(/permission denied/)
  })

  it('stops being visible to someone who is removed from the family, for every baby', async () => {
    await logEvent(MOM, noa)
    await logEvent(MOM, ori)
    await asUser(MOM)
    await q(`update public.family_members set removed_at = now() where user_id = $1`, [DAD])
    await asUser(DAD)
    expect(await q(`select * from public.babies`)).toHaveLength(0)
    expect(await q(`select * from public.baby_events`)).toHaveLength(0)
    await expect(logEvent(DAD, noa)).rejects.toThrow(/row-level security/)
  })
})

describe('joining with an invite', () => {
  it('gives a parent a single-use token that expires in a week', async () => {
    const inv = await invite(MOM)
    expect(inv.token).toMatch(/^[0-9a-f]{32}$/)
    expect(inv).toMatchObject({ role: 'parent', invited_email: null, accepted_at: null, revoked_at: null, created_by: MOM })
    expect(new Date(inv.expires_at).getTime() - new Date(inv.created_at).getTime()).toBe(7 * 24 * 3600 * 1000)
  })

  it('only lets parents create invites', async () => {
    await expect(invite(GRANNY)).rejects.toThrow(/row-level security/)
    await expect(invite(STRANGER)).rejects.toThrow(/row-level security/)
  })

  it('does not let the token, expiry or acceptance be chosen by the client', async () => {
    await asUser(MOM)
    await expect(q(`insert into public.family_invites (family_id, token) values ($1, 'guessable')`, [familyId])).rejects.toThrow(/permission denied/)
    await expect(q(`insert into public.family_invites (family_id, expires_at) values ($1, now() + interval '5 years')`, [familyId])).rejects.toThrow(/permission denied/)
    const inv = await invite(MOM)
    await expect(q(`update public.family_invites set accepted_by = $1 where id = $2`, [STRANGER, inv.id])).rejects.toThrow(/permission denied/)
    await expect(q(`update public.family_invites set expires_at = now() + interval '5 years' where id = $1`, [inv.id])).rejects.toThrow(/permission denied/)
  })

  it('only accepts an email written in lower case', async () => {
    await expect(invite(MOM, 'Dad@Example.com')).rejects.toThrow(/check/)
    await expect(invite(MOM, 'nope')).rejects.toThrow(/check/)
  })

  it('adds the person to the family, so they see every baby, and marks the invite used', async () => {
    const inv = await invite(MOM)
    expect(await accept(STRANGER, inv.token, '  Aunt ')).toEqual({ status: 'ok', family_id: familyId })
    await asUser(STRANGER)
    expect((await q(`select role, display_name from public.family_members where user_id = $1`, [STRANGER]))[0]).toEqual({ role: 'parent', display_name: 'Aunt' })
    expect(await q(`select * from public.babies`)).toHaveLength(2)
    await as('postgres')
    const [used] = await q(`select accepted_by, accepted_at from public.family_invites where id = $1`, [inv.id])
    expect(used.accepted_by).toBe(STRANGER)
    expect(used.accepted_at).not.toBeNull()
  })

  it('works only once for someone else, but opening it again as the same person is fine', async () => {
    const inv = await invite(MOM)
    expect((await accept(STRANGER, inv.token)).status).toBe('ok')
    expect((await accept(STRANGER, inv.token)).status).toBe('ok')
    // Granny is already a member through another route, so she isn't added twice.
    expect((await accept(GRANNY, inv.token)).status).toBe('already_member')
    await as('postgres')
    const [{ n }] = await q<{ n: number }>(`select count(*)::int as n from public.family_members where family_id = $1`, [familyId])
    expect(n).toBe(4)
  })

  it('does not let a used link add a second person', async () => {
    const outsider = '00000000-0000-0000-0000-0000000000a5'
    await newUser(outsider, 'outsider@example.com')
    const inv = await invite(MOM)
    await accept(STRANGER, inv.token)
    expect(await accept(outsider, inv.token)).toEqual({ status: 'invalid' })
    expect(await isMember(outsider)).toBe(false)
  })

  it('treats unknown, revoked and expired links the same way', async () => {
    expect(await accept(STRANGER, 'f'.repeat(32))).toEqual({ status: 'invalid' })

    const revoked = await invite(MOM)
    await asUser(MOM)
    await q(`update public.family_invites set revoked_at = now() where id = $1`, [revoked.id])
    expect(await accept(STRANGER, revoked.token)).toEqual({ status: 'invalid' })

    const old = await invite(MOM)
    await as('postgres')
    await q(`update public.family_invites set expires_at = now() - interval '1 minute' where id = $1`, [old.id])
    expect(await accept(STRANGER, old.token)).toEqual({ status: 'invalid' })

    expect(await isMember(STRANGER)).toBe(false)
  })

  it('with an email set, only that account can accept it (case-insensitively)', async () => {
    const inv = await invite(MOM, 'dad@example.com')
    const outsider = '00000000-0000-0000-0000-0000000000a6'
    await newUser(outsider, 'someone-else@example.com')
    expect(await accept(outsider, inv.token)).toEqual({ status: 'wrong_email' })
    expect(await isMember(outsider)).toBe(false)

    // The right account still can: the failed attempt didn't use the invite up.
    await as('postgres')
    await q(`update public.family_members set removed_at = now() where user_id = $1`, [DAD])
    expect((await accept(DAD, inv.token, 'Dad')).status).toBe('ok')
    expect(await isMember(DAD)).toBe(true)
  })

  it('needs a display name', async () => {
    const inv = await invite(MOM)
    expect(await accept(STRANGER, inv.token, '   ')).toEqual({ status: 'invalid_name' })
    expect(await accept(STRANGER, inv.token, 'x'.repeat(41))).toEqual({ status: 'invalid_name' })
    expect(await isMember(STRANGER)).toBe(false)
  })

  it('can invite a viewer, who reads and writes every baby but cannot invite', async () => {
    const inv = await invite(MOM, null, 'viewer')
    await accept(STRANGER, inv.token, 'Nanny')
    await asUser(STRANGER)
    expect(await q(`select * from public.babies`)).toHaveLength(2)
    await expect(logEvent(STRANGER, noa)).resolves.toMatchObject({ logged_by: STRANGER })
    await expect(invite(STRANGER)).rejects.toThrow(/row-level security/)
  })

  it('is not callable without signing in', async () => {
    const inv = await invite(MOM)
    await as('anon')
    await expect(q(`select public.accept_family_invite($1, 'x')`, [inv.token])).rejects.toThrow(/permission denied/)
  })

  it('lets a parent revoke, and nobody else', async () => {
    const inv = await invite(MOM)
    await asUser(GRANNY)
    await q(`update public.family_invites set revoked_at = now() where id = $1`, [inv.id])
    await asUser(DAD)
    expect((await q(`select revoked_at from public.family_invites where id = $1`, [inv.id]))[0].revoked_at).toBeNull()
    await q(`update public.family_invites set revoked_at = now() where id = $1`, [inv.id])
    expect((await q(`select revoked_at from public.family_invites where id = $1`, [inv.id]))[0].revoked_at).not.toBeNull()
  })
})

describe('people', () => {
  it('lets anyone rename themselves, but not change ids', async () => {
    await asUser(GRANNY)
    await q(`update public.family_members set display_name = 'Nana' where user_id = $1`, [GRANNY])
    expect((await q(`select display_name from public.family_members where user_id = $1`, [GRANNY]))[0].display_name).toBe('Nana')
    await expect(q(`update public.family_members set user_id = $1 where user_id = $2`, [STRANGER, GRANNY])).rejects.toThrow(/permission denied/)
    await expect(q(`update public.family_members set family_id = gen_random_uuid() where user_id = $1`, [GRANNY])).rejects.toThrow(/permission denied/)
  })

  it('does not let a viewer make themselves a parent or remove anyone', async () => {
    await asUser(GRANNY)
    await expect(q(`update public.family_members set role = 'parent' where user_id = $1`, [GRANNY])).rejects.toThrow(/Only a parent/)
    await expect(q(`update public.family_members set removed_at = now() where user_id = $1`, [DAD])).resolves.toBeTruthy()
    expect(await isMember(DAD)).toBe(true)
  })

  it('lets a parent change a role or remove someone, and keeps their name on what they logged', async () => {
    await logEvent(DAD, noa)
    await asUser(MOM)
    await q(`update public.family_members set role = 'parent' where user_id = $1`, [GRANNY])
    await q(`update public.family_members set removed_at = now() where user_id = $1`, [DAD])
    expect((await q(`select display_name from public.family_members where user_id = $1`, [DAD]))[0].display_name).toBe('Dad')
    expect(await isMember(GRANNY)).toBe(true)
    expect(await isMember(DAD)).toBe(false)
  })

  it('lets anyone leave, and leaving ends their access', async () => {
    await asUser(GRANNY)
    await q(`update public.family_members set removed_at = now() where user_id = $1`, [GRANNY])
    expect(await q(`select * from public.babies`)).toHaveLength(0)
    expect(await isMember(GRANNY)).toBe(false)
  })

  it('does not let someone who left put themselves back', async () => {
    await asUser(DAD)
    await q(`update public.family_members set removed_at = now() where user_id = $1`, [DAD])
    await q(`update public.family_members set removed_at = null where user_id = $1`, [DAD])
    expect(await isMember(DAD)).toBe(false)
  })

  it('always keeps one parent', async () => {
    await as('postgres')
    await q(`update public.family_members set removed_at = now() where user_id = $1`, [DAD])
    await asUser(MOM)
    await expect(q(`update public.family_members set removed_at = now() where user_id = $1`, [MOM])).rejects.toThrow(/at least one parent/)
    await expect(q(`update public.family_members set role = 'viewer' where user_id = $1`, [MOM])).rejects.toThrow(/at least one parent/)
    expect(await isMember(MOM)).toBe(true)
  })

  it('cannot be added to or removed from the table directly', async () => {
    await asUser(MOM)
    await expect(
      q(`insert into public.family_members (family_id, user_id, role, display_name) values ($1, $2, 'parent', 'x')`, [familyId, STRANGER]),
    ).rejects.toThrow(/permission denied/)
    await expect(q(`delete from public.family_members where user_id = $1`, [DAD])).rejects.toThrow(/permission denied/)
  })
})

describe('privileges', () => {
  it('keeps the membership helpers out of reach of anon and out of the Data API schema', async () => {
    await as('anon')
    await expect(q(`select private.is_family_member($1)`, [familyId])).rejects.toThrow(/permission denied/)
    await expect(q(`select private.is_baby_parent($1)`, [noa])).rejects.toThrow(/permission denied/)
    await as('postgres')
    expect(await q(`select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (proname like 'is_baby%' or proname like 'is_family%')`)).toHaveLength(0)
  })

  it('leaves two usable public functions, closed to anon, and the old two closed to everyone', async () => {
    await as('postgres')
    const fns = await q<{ proname: string; anon: boolean; auth: boolean }>(
      `select proname,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as auth
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' order by proname`,
    )
    expect(fns).toEqual([
      { proname: 'accept_baby_invite', anon: false, auth: false },
      { proname: 'accept_family_invite', anon: false, auth: true },
      { proname: 'create_baby', anon: false, auth: false },
      { proname: 'create_family', anon: false, auth: true },
    ])
  })

  it('publishes entries for live updates', async () => {
    await as('postgres')
    expect(await q(`select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1`)).toEqual([{ tablename: 'baby_events' }])
  })

  it('has row level security on every table, and nothing readable by anon', async () => {
    await as('postgres')
    const rows = await q<{ relname: string; relrowsecurity: boolean; anon: boolean }>(
      `select relname, relrowsecurity, has_table_privilege('anon', c.oid, 'select') as anon
       from pg_class c
       where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1`,
    )
    expect(rows.map(r => r.relname)).toEqual(['babies', 'baby_events', 'baby_invites', 'baby_members', 'families', 'family_invites', 'family_members'])
    expect(rows.every(r => r.relrowsecurity && !r.anon)).toBe(true)
  })
})
