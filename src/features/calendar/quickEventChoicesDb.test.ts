// Runs supabase/migrations/20261129_add_quick_event_choices.sql against an in-process Postgres (PGlite)
// with just enough of Supabase's auth stubbed, on top of the tables it builds on. The migration is
// applied to production only after review, so this is what proves the SQL runs, that the starting
// choices land on the right account, and that the rules hold at the database.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import weekPlanner from '../../../supabase/migrations/20261128_add_week_planner.sql?raw'
import migration from '../../../supabase/migrations/20261129_add_quick_event_choices.sql?raw'

const db = new PGlite()

type Row = Record<string, unknown>
const q = async <T = Row>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows

type Role = 'anon' | 'authenticated' | 'postgres'
async function as(role: Role, uid = '') {
  await db.exec(`reset role; select set_config('test.uid', '${uid}', false);`)
  if (role !== 'postgres') await db.exec(`set role ${role}`)
}

// the account with the presets and Yael, an account with neither, and one with a preset but no Yael
const owner = '00000000-0000-0000-0000-00000000000a'
const other = '00000000-0000-0000-0000-00000000000b'
const partial = '00000000-0000-0000-0000-00000000000c'
const yael = '10000000-0000-0000-0000-000000000001'
const sam = '10000000-0000-0000-0000-000000000002'
const otherYael = '10000000-0000-0000-0000-000000000003'
const dana = '10000000-0000-0000-0000-000000000004'

beforeAll(async () => {
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    insert into auth.users values ('${owner}'), ('${other}'), ('${partial}');
    create table public.friends (id uuid primary key default gen_random_uuid(), user_id uuid not null, name text not null);
  `)
  await db.exec(weekPlanner)
  // what production has before this migration
  await db.exec(`
    insert into public.week_presets (user_id, title, emoji) values
      ('${owner}', 'טיפוס', '🧗'), ('${owner}', 'Date Night', '🍷'), ('${owner}', 'קניות', '📅'), ('${owner}', 'Climbing', '🧗'),
      ('${partial}', 'Date Night', '🍷');
    insert into public.friends (id, user_id, name) values
      ('${yael}', '${owner}', 'Yael Gogol'), ('${sam}', '${owner}', 'Sam Levi'),
      ('${otherYael}', '${other}', 'Yael Cohen');
  `)
  await db.exec(migration)
}, 30_000)

afterAll(() => db.close())

describe('the starting choices', () => {
  it('gives the account with the presets those three titles, in order, with the presets emoji', async () => {
    await as('authenticated', owner)
    const rows = await q(`select title, emoji, position from public.quick_event_titles order by position`)
    expect(rows).toEqual([
      { title: 'Date Night', emoji: '🍷', position: 0 },
      { title: 'קניות', emoji: '📅', position: 1 },
      { title: 'טיפוס', emoji: '🧗', position: 2 },
    ])
  })

  it('gives it Yael, by reference to the friend, and nobody else', async () => {
    await as('authenticated', owner)
    expect(await q(`select friend_id, email, name, position from public.quick_event_people`)).toEqual([
      { friend_id: yael, email: null, name: null, position: 0 },
    ])
  })

  it('gives an account only the titles it has presets for, and no one when it has no Yael', async () => {
    await as('authenticated', partial)
    expect(await q(`select title from public.quick_event_titles`)).toEqual([{ title: 'Date Night' }])
    expect(await q(`select * from public.quick_event_people`)).toHaveLength(0)
  })

  it("leaves an account without those presets empty, even if it has a friend called Yael", async () => {
    await as('authenticated', other)
    expect(await q(`select * from public.quick_event_titles`)).toHaveLength(0)
    expect(await q(`select * from public.quick_event_people`)).toHaveLength(0)
  })
})

describe('quick_event_titles', () => {
  it('fills user_id from the signed-in user, and the emoji is optional', async () => {
    await as('authenticated', other)
    const [row] = await q(`insert into public.quick_event_titles (title) values ('Climbing') returning *`)
    expect(row).toMatchObject({ user_id: other, title: 'Climbing', title_key: 'climbing', emoji: null, position: 0 })
  })

  it('treats titles that differ only by case and outer spaces as one', async () => {
    await as('authenticated', other)
    await expect(q(`insert into public.quick_event_titles (title) values ('  CLIMBING ')`)).rejects.toThrow(/unique|duplicate/)
  })

  it('lets two accounts have the same title', async () => {
    await as('authenticated', owner)
    await q(`insert into public.quick_event_titles (title) values ('Climbing')`)
  })

  it('can be edited and removed by its owner', async () => {
    await as('authenticated', other)
    const [row] = await q<{ title: string; emoji: string }>(`update public.quick_event_titles set title = 'Bouldering', emoji = '🧗' where title = 'Climbing' returning title, emoji`)
    expect(row).toEqual({ title: 'Bouldering', emoji: '🧗' })
    await q(`delete from public.quick_event_titles where title = 'Bouldering'`)
    expect(await q(`select * from public.quick_event_titles`)).toHaveLength(0)
  })

  it('rejects a blank or over-long title, and an over-long emoji', async () => {
    await as('authenticated', other)
    await expect(q(`insert into public.quick_event_titles (title) values ('   ')`)).rejects.toThrow(/check/)
    await expect(q(`insert into public.quick_event_titles (title) values ($1)`, ['x'.repeat(201)])).rejects.toThrow(/check/)
    await expect(q(`insert into public.quick_event_titles (title, emoji) values ('e', '')`)).rejects.toThrow(/check/)
    await expect(q(`insert into public.quick_event_titles (title, emoji) values ('e', $1)`, ['x'.repeat(17)])).rejects.toThrow(/check/)
    // a long emoji sequence (a family) is one character to the user and still fits
    await q(`insert into public.quick_event_titles (title, emoji) values ('family', '👨‍👩‍👧‍👦')`)
  })

  it("hides one account's titles from another and from anon", async () => {
    await as('authenticated', owner)
    expect((await q<{ title: string }>(`select title from public.quick_event_titles`)).map(r => r.title)).not.toContain('family')
    await as('anon')
    expect(await q(`select * from public.quick_event_titles`)).toHaveLength(0)
  })

  it("won't let an account write, change or delete another's title", async () => {
    await as('authenticated', other)
    await expect(q(`insert into public.quick_event_titles (user_id, title) values ($1, 'x')`, [owner])).rejects.toThrow(/row-level security/)
    await q(`update public.quick_event_titles set title = 'hijacked' where user_id = $1`, [owner])
    await q(`delete from public.quick_event_titles where user_id = $1`, [owner])
    await as('postgres')
    const titles = (await q<{ title: string }>(`select title from public.quick_event_titles where user_id = $1`, [owner])).map(r => r.title)
    expect(titles).toContain('Date Night')
    expect(titles).not.toContain('hijacked')
  })
})

describe('quick_event_people', () => {
  it('takes a friend or an email address, and needs exactly one of them', async () => {
    await as('authenticated', owner)
    await q(`insert into public.quick_event_people (friend_id, position) values ($1, 1)`, [sam])
    await q(`insert into public.quick_event_people (email, name, position) values ('lee@y.com', 'Lee', 2)`)
    await expect(q(`insert into public.quick_event_people (position) values (3)`)).rejects.toThrow(/check/)
    await expect(q(`insert into public.quick_event_people (friend_id, email) values ($1, 'a@b.com')`, [sam])).rejects.toThrow(/check/)
  })

  it('does not take the same friend, or the same address in another case, twice', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.quick_event_people (friend_id) values ($1)`, [yael])).rejects.toThrow(/unique|duplicate/)
    await expect(q(`insert into public.quick_event_people (email) values (' LEE@y.com ')`)).rejects.toThrow(/unique|duplicate/)
  })

  it('rejects a blank name or address', async () => {
    await as('authenticated', owner)
    await expect(q(`insert into public.quick_event_people (email) values ('  ')`)).rejects.toThrow(/check/)
    await expect(q(`insert into public.quick_event_people (email, name) values ('new@y.com', '  ')`)).rejects.toThrow(/check/)
  })

  it('lets a chip be pointed at someone else, keeping its place, but not at someone who already has one', async () => {
    await as('postgres')
    await q(`insert into public.friends (id, user_id, name) values ($1, $2, 'Dana')`, [dana, owner])
    await as('authenticated', owner)
    const swap = `update public.quick_event_people set friend_id = $1, email = null, name = null where friend_id = $2 returning friend_id, position`
    expect(await q(swap, [dana, sam])).toEqual([{ friend_id: dana, position: 1 }])
    await expect(q(swap, [yael, dana])).rejects.toThrow(/unique|duplicate/)
    // and from a friend to an address, as the editor does
    expect(await q(`update public.quick_event_people set friend_id = null, email = 'dana@y.com', name = 'Dana' where friend_id = $1 returning email, position`, [dana]))
      .toEqual([{ email: 'dana@y.com', position: 1 }])
    // back to how it was
    await q(`update public.quick_event_people set friend_id = $1, email = null, name = null where email = 'dana@y.com'`, [sam])
  })

  it('goes away with the friend it points to', async () => {
    await as('postgres')
    await q(`delete from public.friends where id = $1`, [yael])
    const friendIds = (await q<{ friend_id: string | null }>(`select friend_id from public.quick_event_people where user_id = $1`, [owner])).map(r => r.friend_id)
    expect(friendIds).not.toContain(yael)
    expect(friendIds).toContain(sam)
  })

  it("hides one account's people from another and from anon", async () => {
    await as('authenticated', other)
    expect(await q(`select * from public.quick_event_people`)).toHaveLength(0)
    await as('anon')
    expect(await q(`select * from public.quick_event_people`)).toHaveLength(0)
  })

  it("won't let an account write, change or delete another's people", async () => {
    await as('authenticated', other)
    await expect(q(`insert into public.quick_event_people (user_id, email) values ($1, 'x@y.com')`, [owner])).rejects.toThrow(/row-level security/)
    await q(`update public.quick_event_people set email = null where user_id = $1`, [owner])
    await q(`delete from public.quick_event_people where user_id = $1`, [owner])
    await as('postgres')
    expect(await q(`select * from public.quick_event_people where user_id = $1`, [owner])).not.toHaveLength(0)
  })

  it('is removed with its user', async () => {
    await as('postgres')
    await q(`delete from auth.users where id = $1`, [owner])
    expect(await q(`select * from public.quick_event_people where user_id = $1`, [owner])).toHaveLength(0)
    expect(await q(`select * from public.quick_event_titles where user_id = $1`, [owner])).toHaveLength(0)
  })
})
