import { supabase } from '../../../supabase'
import type { GameKey } from './levelMeta'

// Progress is kept on the device first and synced to Supabase when it can be:
// `done` is every level known to be completed, `pending` the ones not yet saved
// to the server. Levels are only ever added, so merging copies never conflicts.
const STORE_KEY = 'gameProgress.v1'

type GameEntry = { done: number[]; pending: number[] }
type Store = Record<string, Partial<Record<GameKey, GameEntry>>>

function readStore(): Store {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeStore(store: Store) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store))
  } catch {
    // storage unavailable: progress just won't survive being offline
  }
}

function entryFor(store: Store, userId: string, game: GameKey): GameEntry {
  const e = store[userId]?.[game]
  return { done: Array.isArray(e?.done) ? e.done : [], pending: Array.isArray(e?.pending) ? e.pending : [] }
}

function update(userId: string, game: GameKey, fn: (e: GameEntry) => GameEntry) {
  const store = readStore()
  store[userId] = { ...store[userId], [game]: fn(entryFor(store, userId, game)) }
  writeStore(store)
}

const union = (...lists: number[][]) => [...new Set(lists.flat())]

// The last signed-in user, so the device's own progress is still found when the session can't be
// read offline (an expired token that can't be refreshed makes getSession come back empty).
const LAST_USER_KEY = 'gameProgress.lastUser'

// getSession reads the stored session; getUser would need the network.
async function currentUserId(): Promise<string | null> {
  let id: string | null = null
  try {
    const { data: { session } } = await supabase.auth.getSession()
    id = session?.user.id ?? null
  } catch {
    // fall through to the remembered user
  }
  try {
    if (id) localStorage.setItem(LAST_USER_KEY, id)
    else if (typeof navigator !== 'undefined' && !navigator.onLine) id = localStorage.getItem(LAST_USER_KEY)
  } catch {
    // storage unavailable
  }
  return id
}

/** Downloads every game's progress to the device, so the level lists work offline. */
export function preloadGameProgress(games: GameKey[]): void {
  for (const game of games) void fetchCompletedLevels(game)
}

let flushing: Promise<void> | null = null

/** Uploads every level completed offline. Safe to call any time; failures leave it queued. */
export function flushPendingProgress(): Promise<void> {
  if (flushing) return flushing
  flushing = (async () => {
    const userId = await currentUserId().catch(() => null)
    if (!userId) return
    const store = readStore()
    for (const game of Object.keys(store[userId] ?? {}) as GameKey[]) {
      const { pending } = entryFor(store, userId, game)
      if (pending.length === 0) continue
      const rows = pending.map(level => ({ user_id: userId, game_key: game, level }))
      const { error } = await supabase
        .from('game_level_progress')
        .upsert(rows, { onConflict: 'user_id,game_key,level', ignoreDuplicates: true })
      if (error) {
        console.error('Could not save game progress', error)
        continue
      }
      // Keep any level completed while the upload was running.
      update(userId, game, e => ({ ...e, pending: e.pending.filter(l => !pending.includes(l)) }))
    }
  })().finally(() => { flushing = null })
  return flushing
}

export async function fetchCompletedLevels(game: GameKey): Promise<Set<number>> {
  const userId = await currentUserId().catch(() => null)
  const local = userId ? entryFor(readStore(), userId, game) : { done: [], pending: [] }
  try {
    const { data, error } = await supabase.from('game_level_progress').select('level').eq('game_key', game)
    if (error) throw error
    const merged = union(local.done, local.pending, (data ?? []).map(row => row.level as number))
    if (userId) {
      update(userId, game, e => ({ ...e, done: union(e.done, merged) }))
      void flushPendingProgress()
    }
    return new Set(merged)
  } catch {
    // Offline or the server is down: what this device knows is the best answer.
    return new Set(union(local.done, local.pending))
  }
}

export async function saveCompletedLevel(game: GameKey, level: number): Promise<void> {
  const userId = await currentUserId().catch(() => null)
  if (!userId) return
  update(userId, game, e => ({ done: union(e.done, [level]), pending: union(e.pending, [level]) }))
  await flushPendingProgress()
}

/** Level 1 is always open; any other opens once the level before it is completed. */
export function isUnlocked(completed: Set<number>, level: number): boolean {
  return level === 1 || completed.has(level - 1) || completed.has(level)
}
