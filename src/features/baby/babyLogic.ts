// Pure helpers for the baby pages (no React, no Supabase), so they can be unit-tested: which baby
// to show, remembering the choice, and checking a baby's details.
import { isValid, parseISO } from 'date-fns'
import { defaultStore, readChoice, writeChoice, type KeyValueStore } from '../family/familyLogic'
import type { Baby } from './babyEvents'

export const MAX_BABY_NAME_LENGTH = 60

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

const BABY_KEY = 'baby-baby'

export const savedBabyId = (store: KeyValueStore | null = defaultStore()) => readChoice(BABY_KEY, store)
export const saveBabyId = (id: string, store: KeyValueStore | null = defaultStore()) => writeChoice(BABY_KEY, id, store)
