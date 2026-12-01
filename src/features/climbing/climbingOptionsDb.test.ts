// Runs supabase/migrations/20261201_add_climbing_sections_and_colors.sql against an in-process Postgres
// (PGlite) with just enough of Supabase's auth stubbed, on top of the two climbing tables as production
// has them. The migration is applied to production only after review, so this is what proves the SQL
// runs, that the sessions and climbs already logged are untouched, that the starting colours land on
// the right accounts, and that the rules hold at the database.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import migration from '../../../supabase/migrations/20261201_add_climbing_sections_and_colors.sql?raw'

const db = new PGlite()

type Row = Record<string, unknown>
const q = async <T = Row>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows

type Role = 'anon' | 'authenticated' | 'postgres'
async function as(role: Role, uid = '') {
  await db.exec(`reset role; select set_config('test.uid', '${uid}', false);`)
  if (role !== 'postgres') await db.exec(`set role ${role}`)
}

// the account that has climbed, one that has not, and a second climber
const owner = '00000000-0000-0000-0000-00000000000a'
const newcomer = '00000000-0000-0000-0000-00000000000b'
const other = '00000000-0000-0000-0000-00000000000c'
const oldSession = '20000000-0000-0000-0000-000000000001'

beforeAll(async () => {
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    insert into auth.users values ('${owner}'), ('${newcomer}'), ('${other}');
  `)
  // the two tables as production has them before this migration
  await db.exec(`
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
      ('${oldSession}', '${owner}', '2026-11-01'),
      (gen_random_uuid(), '${owner}', '2026-11-08'),
      (gen_random_uuid(), '${other}', '2026-11-09');
    insert into public.climbing_attempts (session_id, user_id, grade, result) values ('${oldSession}', '${owner}', 'v3-4', 'sent');
  `)
  await db.exec(migration)
}, 30_000)

afterAll(() => db.close())

describe('what was logged before', () => {
  it('keeps its sessions and climbs, with no section and no colour', async () => {
    await as('authenticated', owner)
    expect(await q(`select section_id from public.climbing_sessions where id = $1`, [oldSession])).toEqual([{ section_id: null }])
    expect(await q(`select grade, result, color_id from public.climbing_attempts`)).toEqual([{ grade: 'v3-4', result: 'sent', color_id: null }])
  })

  it('still takes a session and a climb that say nothing about either', async () => {
    await as('authenticated', owner)
    const [s] = await q<{ id: string }>(`insert into public.climbing_sessions (user_id, session_date) values ($1, '2026-12-01') returning id`, [owner])
    await q(`insert into public.climbing_attempts (session_id, user_id, grade, result) values ($1, $2, 'v4-5', 'project')`, [s.id, owner])
  })
})

describe('the starting colours', () => {
  it('gives an account that has climbed the usual nine, in rainbow order', async () => {
    await as('authenticated', owner)
    const rows = await q<{ label: string; hex: string; position: number }>(`select label, hex, position from public.climbing_route_colors order by position`)
    expect(rows.map(r => r.label)).toEqual(['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink', 'Black', 'White'])
    expect(rows.map(r => r.position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
    expect(rows[0].hex).toBe('#ef4444')
  })

  it('gives each climber their own nine, once, however many sessions they have', async () => {
    await as('authenticated', other)
    expect(await q(`select * from public.climbing_route_colors`)).toHaveLength(9)
    await as('postgres')
    expect(await q(`select * from public.climbing_route_colors where user_id = $1`, [owner])).toHaveLength(9)
  })

  it('leaves an account that has never climbed empty', async () => {
    await as('authenticated', newcomer)
    expect(await q(`select * from public.climbing_route_colors`)).toHaveLength(0)
    expect(await q(`select * from public.climbing_sections`)).toHaveLength(0)
  })
})

describe('climbing_sections', () => {
  it('fills user_id from the signed-in user, and keeps the label as typed', async () => {
    await as('authenticated', owner)
    const [row] = await q(`insert into public.climbing_sections (label) values ('  The Cave ') returning *`)
    expect(row).toMatchObject({ user_id: owner, label: '  The Cave ', label_key: 'the cave' })
  })

  it('treats labels that differ only by case and outer spaces as one', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.climbing_sections (label) values ('THE CAVE')`)).rejects.toThrow(/unique|duplicate/)
  })

  it('lets two accounts have the same label', async () => {
    await as('authenticated', other)
    await q(`insert into public.climbing_sections (label) values ('The Cave')`)
  })

  it('can be renamed, but not to a label already taken', async () => {
    await as('authenticated', owner)
    await q(`insert into public.climbing_sections (label) values ('Slab')`)
    expect(await q(`update public.climbing_sections set label = 'Slab wall' where label = 'Slab' returning label`)).toEqual([{ label: 'Slab wall' }])
    await expect(q(`update public.climbing_sections set label = 'the cave' where label = 'Slab wall'`)).rejects.toThrow(/unique|duplicate/)
  })

  it('rejects a blank or over-long label', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.climbing_sections (label) values ('   ')`)).rejects.toThrow(/check/)
    await expect(q(`insert into public.climbing_sections (label) values ($1)`, ['x'.repeat(61)])).rejects.toThrow(/check/)
    await q(`insert into public.climbing_sections (label) values ($1)`, ['x'.repeat(60)])
  })

  it("hides one account's sections from another and from anon", async () => {
    await as('authenticated', newcomer)
    expect(await q(`select * from public.climbing_sections`)).toHaveLength(0)
    await as('anon')
    expect(await q(`select * from public.climbing_sections`)).toHaveLength(0)
  })

  it("won't let an account write, change or delete another's section", async () => {
    await as('authenticated', other)
    await expect(q(`insert into public.climbing_sections (user_id, label) values ($1, 'x')`, [owner])).rejects.toThrow(/row-level security/)
    await q(`update public.climbing_sections set label = 'hijacked' where user_id = $1`, [owner])
    await q(`delete from public.climbing_sections where user_id = $1`, [owner])
    await as('postgres')
    const labels = (await q<{ label: string }>(`select label from public.climbing_sections where user_id = $1`, [owner])).map(r => r.label)
    expect(labels).toContain('  The Cave ')
    expect(labels).not.toContain('hijacked')
  })
})

describe('climbing_route_colors', () => {
  it('fills user_id from the signed-in user and puts a new colour in the first free place', async () => {
    await as('authenticated', newcomer)
    const [row] = await q(`insert into public.climbing_route_colors (label, hex) values ('Teal', '#14B8A6') returning *`)
    expect(row).toMatchObject({ user_id: newcomer, label: 'Teal', label_key: 'teal', hex: '#14B8A6', position: 0 })
  })

  it('treats labels that differ only by case and outer spaces as one, per account', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.climbing_route_colors (label, hex) values (' BLUE ', '#0000ff')`)).rejects.toThrow(/unique|duplicate/)
    await as('authenticated', newcomer)
    await q(`insert into public.climbing_route_colors (label, hex) values ('Blue', '#0000ff')`)
  })

  it('can be renamed and recoloured', async () => {
    await as('authenticated', owner)
    expect(await q(`update public.climbing_route_colors set label = 'Navy', hex = '#1e3a8a' where label = 'Blue' returning label, hex`)).toEqual([{ label: 'Navy', hex: '#1e3a8a' }])
  })

  it('rejects a blank or over-long label', async () => {
    await as('authenticated', newcomer)
    await expect(q(`insert into public.climbing_route_colors (label, hex) values ('  ', '#000000')`)).rejects.toThrow(/check/)
    await expect(q(`insert into public.climbing_route_colors (label, hex) values ($1, '#000000')`, ['x'.repeat(31)])).rejects.toThrow(/check/)
  })

  it('rejects anything but a six-digit #rrggbb colour', async () => {
    await as('authenticated', newcomer)
    for (const hex of ['red', '#fff', '#12345g', '123456', '#1234567', '']) {
      await expect(q(`insert into public.climbing_route_colors (label, hex) values ($1, $2)`, [`bad ${hex}`, hex])).rejects.toThrow(/check/)
    }
  })

  it("hides one account's colours from another and from anon", async () => {
    await as('authenticated', newcomer)
    expect((await q<{ label: string }>(`select label from public.climbing_route_colors`)).map(r => r.label)).not.toContain('Red')
    await as('anon')
    expect(await q(`select * from public.climbing_route_colors`)).toHaveLength(0)
  })

  it("won't let an account write, change or delete another's colour", async () => {
    await as('authenticated', newcomer)
    await expect(q(`insert into public.climbing_route_colors (user_id, label, hex) values ($1, 'x', '#000000')`, [owner])).rejects.toThrow(/row-level security/)
    await q(`update public.climbing_route_colors set label = 'hijacked' where user_id = $1`, [owner])
    await q(`delete from public.climbing_route_colors where user_id = $1`, [owner])
    await as('postgres')
    const labels = (await q<{ label: string }>(`select label from public.climbing_route_colors where user_id = $1`, [owner])).map(r => r.label)
    expect(labels).toHaveLength(9)
    expect(labels).not.toContain('hijacked')
  })
})

describe('a session in a section', () => {
  it('points at a section, and changes or clears it', async () => {
    await as('authenticated', owner)
    const [section] = await q<{ id: string }>(`select id from public.climbing_sections where label_key = 'the cave'`)
    await q(`update public.climbing_sessions set section_id = $1 where id = $2`, [section.id, oldSession])
    expect(await q(`select section_id from public.climbing_sessions where id = $1`, [oldSession])).toEqual([{ section_id: section.id }])
    await q(`update public.climbing_sessions set section_id = null where id = $1`, [oldSession])
    expect(await q(`select section_id from public.climbing_sessions where id = $1`, [oldSession])).toEqual([{ section_id: null }])
  })

  it('refuses a section that does not exist', async () => {
    await as('authenticated', owner)
    await expect(q(`update public.climbing_sessions set section_id = gen_random_uuid() where id = $1`, [oldSession])).rejects.toThrow(/foreign key/)
  })

  it('keeps the session, and its climbs, when the section is deleted', async () => {
    await as('authenticated', owner)
    const [section] = await q<{ id: string }>(`insert into public.climbing_sections (label) values ('Overhang') returning id`)
    await q(`update public.climbing_sessions set section_id = $1 where id = $2`, [section.id, oldSession])
    await q(`delete from public.climbing_sections where id = $1`, [section.id])
    expect(await q(`select section_id from public.climbing_sessions where id = $1`, [oldSession])).toEqual([{ section_id: null }])
    expect(await q(`select * from public.climbing_attempts where session_id = $1`, [oldSession])).toHaveLength(1)
  })
})

describe('a climb with a colour', () => {
  it('points at a colour, and leaves it empty by default', async () => {
    await as('authenticated', owner)
    const [purple] = await q<{ id: string }>(`select id from public.climbing_route_colors where label = 'Purple'`)
    await q(`insert into public.climbing_attempts (session_id, user_id, grade, result, color_id) values ($1, $2, 'v5-6', 'sent', $3)`, [oldSession, owner, purple.id])
    const ids = (await q<{ color_id: string | null }>(`select color_id from public.climbing_attempts where session_id = $1 order by color_id nulls first`, [oldSession])).map(r => r.color_id)
    expect(ids).toEqual([null, purple.id])
  })

  it('refuses a colour that does not exist', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.climbing_attempts (session_id, user_id, grade, result, color_id) values ($1, $2, 'v5-6', 'sent', gen_random_uuid())`, [oldSession, owner])).rejects.toThrow(/foreign key/)
  })

  it('keeps the climb when its colour is deleted', async () => {
    await as('authenticated', owner)
    await q(`delete from public.climbing_route_colors where label = 'Purple'`)
    const ids = (await q<{ color_id: string | null }>(`select color_id from public.climbing_attempts where session_id = $1`, [oldSession])).map(r => r.color_id)
    expect(ids).toEqual([null, null])
  })
})

describe('removal', () => {
  it("removes an account's sections and colours with it", async () => {
    await as('postgres')
    await q(`delete from auth.users where id = $1`, [other])
    expect(await q(`select * from public.climbing_sections where user_id = $1`, [other])).toHaveLength(0)
    expect(await q(`select * from public.climbing_route_colors where user_id = $1`, [other])).toHaveLength(0)
    expect(await q(`select * from public.climbing_route_colors where user_id = $1`, [owner])).not.toHaveLength(0)
  })
})
