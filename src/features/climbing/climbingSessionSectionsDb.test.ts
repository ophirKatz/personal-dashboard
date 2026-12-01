// Runs supabase/migrations/20261201_add_climbing_session_sections.sql against an in-process Postgres
// (PGlite), on top of the two climbing tables and the migration before it, as production has them. The
// migration is applied to production only after review, so this is what proves the SQL runs, that a
// section a session already has is carried over, and that the rules hold at the database.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import sectionsAndColors from '../../../supabase/migrations/20261201_add_climbing_sections_and_colors.sql?raw'
import migration from '../../../supabase/migrations/20261201_add_climbing_session_sections.sql?raw'

const db = new PGlite()

type Row = Record<string, unknown>
const q = async <T = Row>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows

type Role = 'anon' | 'authenticated' | 'postgres'
async function as(role: Role, uid = '') {
  await db.exec(`reset role; select set_config('test.uid', '${uid}', false);`)
  if (role !== 'postgres') await db.exec(`set role ${role}`)
}

const owner = '00000000-0000-0000-0000-00000000000a'
const other = '00000000-0000-0000-0000-00000000000b'
const cave = '30000000-0000-0000-0000-000000000001'
const slab = '30000000-0000-0000-0000-000000000002'
const overhang = '30000000-0000-0000-0000-000000000003'
const otherCave = '30000000-0000-0000-0000-000000000004'
const taggedSession = '20000000-0000-0000-0000-000000000001'
const plainSession = '20000000-0000-0000-0000-000000000002'
const otherSession = '20000000-0000-0000-0000-000000000003'

beforeAll(async () => {
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    insert into auth.users values ('${owner}'), ('${other}');
    create table public.climbing_sessions (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id) on delete cascade,
      session_date date not null default current_date,
      notes text,
      created_at timestamptz not null default now()
    );
    create table public.climbing_attempts (
      id uuid primary key default gen_random_uuid(),
      session_id uuid not null references public.climbing_sessions(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade,
      grade text not null,
      result text not null check (result in ('sent', 'project', 'completed_project')),
      created_at timestamptz not null default now()
    );
    alter table public.climbing_sessions enable row level security;
    alter table public.climbing_attempts enable row level security;
    create policy "user owns climbing_sessions" on public.climbing_sessions
      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
    create policy "user owns climbing_attempts" on public.climbing_attempts
      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
    insert into public.climbing_sessions (id, user_id, session_date) values
      ('${taggedSession}', '${owner}', '2026-12-01'),
      ('${plainSession}', '${owner}', '2026-11-20'),
      ('${otherSession}', '${other}', '2026-11-21');
    insert into public.climbing_attempts (session_id, user_id, grade, result) values ('${taggedSession}', '${owner}', 'v3-4', 'sent');
  `)
  await db.exec(sectionsAndColors)
  // what production holds before this migration: sections, and one session already tagged with one
  await db.exec(`
    insert into public.climbing_sections (id, user_id, label) values
      ('${cave}', '${owner}', 'Cave'), ('${slab}', '${owner}', 'Slab'), ('${overhang}', '${owner}', 'Overhang'),
      ('${otherCave}', '${other}', 'Cave');
    update public.climbing_sessions set section_id = '${cave}' where id = '${taggedSession}';
    update public.climbing_sessions set section_id = '${otherCave}' where id = '${otherSession}';
  `)
  await db.exec(migration)
}, 30_000)

afterAll(() => db.close())

describe('what a session already had', () => {
  it('has its section carried over as a link, and sessions with none get no link', async () => {
    await as('postgres')
    expect(await q(`select session_id, section_id, user_id from public.climbing_session_sections order by session_id`)).toEqual([
      { session_id: taggedSession, section_id: cave, user_id: owner },
      { session_id: otherSession, section_id: otherCave, user_id: other },
    ])
  })

  it('leaves the sessions, their old section_id and their climbs as they were', async () => {
    await as('postgres')
    expect(await q(`select section_id from public.climbing_sessions where id = $1`, [taggedSession])).toEqual([{ section_id: cave }])
    expect(await q(`select * from public.climbing_attempts`)).toHaveLength(1)
  })
})

describe('a session in several sections', () => {
  it('takes more than one section, filling user_id from the signed-in user', async () => {
    await as('authenticated', owner)
    await q(`insert into public.climbing_session_sections (session_id, section_id) values ($1, $2), ($1, $3)`, [taggedSession, slab, overhang])
    const rows = await q<{ section_id: string; user_id: string }>(`select section_id, user_id from public.climbing_session_sections where session_id = $1 order by section_id`, [taggedSession])
    expect(rows).toEqual([
      { section_id: cave, user_id: owner },
      { section_id: slab, user_id: owner },
      { section_id: overhang, user_id: owner },
    ])
  })

  it('does not link the same section to a session twice', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.climbing_session_sections (session_id, section_id) values ($1, $2)`, [taggedSession, slab])).rejects.toThrow(/unique|duplicate/)
  })

  it('lets the same section be in many sessions', async () => {
    await as('authenticated', owner)
    await q(`insert into public.climbing_session_sections (session_id, section_id) values ($1, $2)`, [plainSession, cave])
    expect(await q(`select * from public.climbing_session_sections where section_id = $1`, [cave])).toHaveLength(2)
  })

  it('refuses a session or a section that does not exist', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.climbing_session_sections (session_id, section_id) values (gen_random_uuid(), $1)`, [cave])).rejects.toThrow(/foreign key/)
    await expect(q(`insert into public.climbing_session_sections (session_id, section_id) values ($1, gen_random_uuid())`, [plainSession])).rejects.toThrow(/foreign key/)
  })

  it('can have one section taken off it, leaving the others', async () => {
    await as('authenticated', owner)
    await q(`delete from public.climbing_session_sections where session_id = $1 and section_id = $2`, [taggedSession, overhang])
    const ids = (await q<{ section_id: string }>(`select section_id from public.climbing_session_sections where session_id = $1 order by section_id`, [taggedSession])).map(r => r.section_id)
    expect(ids).toEqual([cave, slab])
  })
})

describe('removing a section or a session', () => {
  it('removes only the links of a deleted section, and keeps the sessions', async () => {
    await as('authenticated', owner)
    await q(`delete from public.climbing_sections where id = $1`, [slab])
    const ids = (await q<{ section_id: string }>(`select section_id from public.climbing_session_sections where session_id = $1`, [taggedSession])).map(r => r.section_id)
    expect(ids).toEqual([cave])
    expect(await q(`select * from public.climbing_sessions where id = $1`, [taggedSession])).toHaveLength(1)
  })

  it('removes the links of a deleted session, and keeps the section', async () => {
    await as('authenticated', owner)
    await q(`delete from public.climbing_sessions where id = $1`, [plainSession])
    expect(await q(`select * from public.climbing_session_sections where session_id = $1`, [plainSession])).toHaveLength(0)
    expect(await q(`select * from public.climbing_sections where id = $1`, [cave])).toHaveLength(1)
  })
})

describe('who can see and change the links', () => {
  it("hides one account's links from another and from anon", async () => {
    await as('authenticated', other)
    expect((await q<{ session_id: string }>(`select session_id from public.climbing_session_sections`)).map(r => r.session_id)).toEqual([otherSession])
    await as('anon')
    expect(await q(`select * from public.climbing_session_sections`)).toHaveLength(0)
  })

  it("won't let an account write, change or delete another's links", async () => {
    await as('authenticated', other)
    await expect(q(`insert into public.climbing_session_sections (session_id, section_id, user_id) values ($1, $2, $3)`, [taggedSession, cave, owner])).rejects.toThrow(/row-level security/)
    await q(`delete from public.climbing_session_sections where user_id = $1`, [owner])
    await as('postgres')
    expect(await q(`select * from public.climbing_session_sections where user_id = $1`, [owner])).not.toHaveLength(0)
  })

  it('is removed with its user', async () => {
    await as('postgres')
    await q(`delete from auth.users where id = $1`, [other])
    expect(await q(`select * from public.climbing_session_sections where user_id = $1`, [other])).toHaveLength(0)
    expect(await q(`select * from public.climbing_session_sections where user_id = $1`, [owner])).not.toHaveLength(0)
  })
})
