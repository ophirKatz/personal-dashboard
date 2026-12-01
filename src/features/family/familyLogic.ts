// Pure helpers for the family pages (no React, no Supabase), so they can be unit-tested: which
// family to show, and remembering choices on this device.

export const MAX_FAMILY_NAME_LENGTH = 60
export const MAX_PERSON_NAME_LENGTH = 40

/** The family to show: the one picked last time if it is still there, otherwise the first. */
export function pickFamily<T extends { family: { id: string } }>(families: T[], savedId: string | null): T | null {
  return families.find(f => f.family.id === savedId) ?? families[0] ?? null
}

// What was last looked at, kept on this device so a page opens where the person left off.
// (The key predates the Family page, which is why it says baby.)
const FAMILY_KEY = 'baby-family'

export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>

export function defaultStore(): KeyValueStore | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function readChoice(key: string, store: KeyValueStore | null): string | null {
  try {
    return store?.getItem(key) || null
  } catch {
    return null
  }
}

export function writeChoice(key: string, value: string, store: KeyValueStore | null): void {
  try {
    store?.setItem(key, value)
  } catch {
    // Storage can be blocked (private windows); the choice just isn't remembered.
  }
}

export const savedFamilyId = (store: KeyValueStore | null = defaultStore()) => readChoice(FAMILY_KEY, store)
export const saveFamilyId = (id: string, store: KeyValueStore | null = defaultStore()) => writeChoice(FAMILY_KEY, id, store)
