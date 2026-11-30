// Pure helpers for the family and baby pages (no React, no Supabase), so they can be unit-tested:
// which family and which baby to show, remembering the choice, and checking a baby's details.
import { isValid, parseISO } from 'date-fns'
import type { Baby } from './babyEvents'

export const MAX_BABY_NAME_LENGTH = 60
export const MAX_FAMILY_NAME_LENGTH = 60
export const MAX_PERSON_NAME_LENGTH = 40

/** The family to show: the one picked last time if it is still there, otherwise the first. */
export function pickFamily<T extends { family: { id: string } }>(families: T[], savedId: string | null): T | null {
  return families.find(f => f.family.id === savedId) ?? families[0] ?? null
}

/** The baby to show: the one asked for (a link, a switch), else the one used last, else the first. */
export function pickBaby(babies: Baby[], requestedId: string | null, savedId: string | null): Baby | null {
  return babies.find(b => b.id === requestedId) ?? babies.find(b => b.id === savedId) ?? babies[0] ?? null
}

export type BabyInput = { name: string; birthDate: string }

/** The first thing wrong with a baby's details, in words for the person typing them, or null. */
export function validateBabyInput({ name, birthDate }: BabyInput): string | null {
  const trimmed = name.trim()
  if (!trimmed) return "Enter the baby's name."
  if (trimmed.length > MAX_BABY_NAME_LENGTH) return `The name can be up to ${MAX_BABY_NAME_LENGTH} characters.`
  if (birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return 'Pick a valid birth date, or leave it empty.'
  if (birthDate && !isValid(parseISO(birthDate))) return 'Pick a valid birth date, or leave it empty.'
  return null
}

// What was last looked at, kept on this device so /baby opens where the person left off.
const FAMILY_KEY = 'baby-family'
const BABY_KEY = 'baby-baby'

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>

function defaultStore(): KeyValueStore | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

function read(key: string, store: KeyValueStore | null): string | null {
  try {
    return store?.getItem(key) || null
  } catch {
    return null
  }
}

function write(key: string, value: string, store: KeyValueStore | null): void {
  try {
    store?.setItem(key, value)
  } catch {
    // Storage can be blocked (private windows); the choice just isn't remembered.
  }
}

export const savedFamilyId = (store: KeyValueStore | null = defaultStore()) => read(FAMILY_KEY, store)
export const saveFamilyId = (id: string, store: KeyValueStore | null = defaultStore()) => write(FAMILY_KEY, id, store)
export const savedBabyId = (store: KeyValueStore | null = defaultStore()) => read(BABY_KEY, store)
export const saveBabyId = (id: string, store: KeyValueStore | null = defaultStore()) => write(BABY_KEY, id, store)
