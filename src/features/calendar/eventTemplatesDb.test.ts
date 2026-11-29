// Runs supabase/migrations/20261129_add_event_templates.sql against an in-process Postgres (PGlite)
// with just enough of Supabase's auth stubbed. The migration is applied to production only after
// review, so this is what proves the SQL runs and that the rules hold at the database.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import migration from '../../../supabase/migrations/20261129_add_event_templates.sql?raw'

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
  `)
  await db.exec(migration)
}, 30_000)

afterAll(() => db.close())

describe('event_templates', () => {
  it('fills user_id from the signed-in user and starts with sensible defaults', async () => {
    await as('authenticated', owner)
    const [row] = await q(`insert into public.event_templates (title) values ('Climbing') returning *`)
    expect(row).toMatchObject({
      user_id: owner, title: 'Climbing', title_key: 'climbing', score: 1,
      last_time: null, last_duration_minutes: null, last_people: [],
    })
  })

  it('treats titles that differ only by case and outer spaces as one event', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.event_templates (title) values ('  CLIMBING ')`)).rejects.toThrow(/unique|duplicate/)
  })

  it('can be upserted on (user_id, title_key), which is how the app records a use', async () => {
    await as('authenticated', owner)
    const people = [{ friend_id: null, email: 'sam@x.com', name: 'Sam' }]
    const [row] = await q(
      `insert into public.event_templates (user_id, title, score, last_time, last_duration_minutes, last_people)
       values ($1, 'climbing', 2.5, '18:30', 90, $2)
       on conflict (user_id, title_key) do update
         set title = excluded.title, score = excluded.score, last_time = excluded.last_time,
             last_duration_minutes = excluded.last_duration_minutes, last_people = excluded.last_people
       returning title, score, last_duration_minutes, last_people, last_time::text as t`,
      [owner, JSON.stringify(people)],
    )
    expect(row).toMatchObject({ title: 'climbing', score: 2.5, last_duration_minutes: 90, last_people: people, t: '18:30:00' })
    expect(await q(`select 1 from public.event_templates`)).toHaveLength(1)
  })

  it('rejects a blank or over-long title', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.event_templates (title) values ('   ')`)).rejects.toThrow(/check/)
    await expect(q(`insert into public.event_templates (title) values ($1)`, ['x'.repeat(201)])).rejects.toThrow(/check/)
  })

  it('keeps the duration within a day and at least five minutes, but allows none (all-day)', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.event_templates (title, last_duration_minutes) values ('a', 4)`)).rejects.toThrow(/check/)
    await expect(q(`insert into public.event_templates (title, last_duration_minutes) values ('b', 1441)`)).rejects.toThrow(/check/)
    await q(`insert into public.event_templates (title, last_duration_minutes) values ('c', 1440)`)
    await q(`insert into public.event_templates (title, last_duration_minutes) values ('d', null)`)
  })

  it('rejects a negative score', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.event_templates (title, score) values ('neg', -1)`)).rejects.toThrow(/check/)
  })

  it('keeps people a bounded list', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.event_templates (title, last_people) values ('p1', '{}')`)).rejects.toThrow(/check/)
    const fiftyOne = JSON.stringify(Array.from({ length: 51 }, (_, i) => ({ friend_id: null, email: `p${i}@x.com`, name: null })))
    await expect(q(`insert into public.event_templates (title, last_people) values ('p2', $1)`, [fiftyOne])).rejects.toThrow(/check/)
  })

  it("hides one user's templates from another and from anon", async () => {
    await as('authenticated', other)
    expect(await q(`select * from public.event_templates`)).toHaveLength(0)
    await as('anon')
    expect(await q(`select * from public.event_templates`)).toHaveLength(0)
  })

  it('lets two users use the same title independently', async () => {
    await as('authenticated', other)
    await q(`insert into public.event_templates (title) values ('Climbing')`)
    expect(await q(`select * from public.event_templates`)).toHaveLength(1)
  })

  it("won't let a user write a template for someone else", async () => {
    await as('authenticated', other)
    await expect(q(`insert into public.event_templates (user_id, title) values ($1, 'x')`, [owner])).rejects.toThrow(/row-level security/)
  })

  it("won't let a user change or delete someone else's template", async () => {
    await as('authenticated', other)
    await q(`update public.event_templates set title = 'hijacked' where user_id = $1`, [owner])
    await q(`delete from public.event_templates where user_id = $1`, [owner])
    await as('postgres')
    const rows = await q<{ title: string }>(`select title from public.event_templates where user_id = $1`, [owner])
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.map(r => r.title)).not.toContain('hijacked')
  })

  it('is removed with its user', async () => {
    await as('postgres')
    await q(`delete from auth.users where id = $1`, [owner])
    expect(await q(`select * from public.event_templates where user_id = $1`, [owner])).toHaveLength(0)
  })
})
