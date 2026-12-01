// Pure helpers for shopping lists (no React, no Supabase), so they can be unit-tested. Which lists
// are shown, which one is the default, which one to open, and checking a list's name.
import { defaultStore, readChoice, writeChoice, type KeyValueStore } from '../family/familyLogic'

/** A list belongs to one person (owner_id) or to a family (family_id), never both. */
export type ShoppingList = {
  id: string
  name: string
  owner_id: string | null
  family_id: string | null
  position: number
  created_at: string
  archived_at: string | null
}

export const MAX_LIST_NAME_LENGTH = 40

export const isFamilyList = (list: ShoppingList) => list.family_id !== null

function byOrder(a: ShoppingList, b: ShoppingList): number {
  return a.position - b.position || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)
}

/**
 * The lists to show: not archived, the person's own first and then the family's, each in their own
 * order. Family lists are left out while family lists are switched off (they are kept, just hidden).
 */
export function visibleLists(lists: ShoppingList[], familyListsOn: boolean): ShoppingList[] {
  const active = lists.filter(l => !l.archived_at && (familyListsOn || !isFamilyList(l)))
  return [...active.filter(l => !isFamilyList(l)).sort(byOrder), ...active.filter(isFamilyList).sort(byOrder)]
}

/**
 * Where an item goes when no list is named (the home screen's quick add, Siri, photo import from
 * elsewhere). Mirrors the database's shopping_item_default_list trigger: the chosen default while it
 * is still there, otherwise the person's first own list.
 */
export function defaultList(lists: ShoppingList[], defaultId: string | null, userId: string): ShoppingList | null {
  const chosen = lists.find(l => l.id === defaultId && !l.archived_at)
  if (chosen) return chosen
  return lists.filter(l => l.owner_id === userId && !l.archived_at).sort(byOrder)[0] ?? null
}

/** The list to open: the one asked for (a link), else the one open last time, else the default, else the first. */
export function pickList(
  shown: ShoppingList[],
  requestedId: string | null,
  savedId: string | null,
  fallback: ShoppingList | null,
): ShoppingList | null {
  return (
    shown.find(l => l.id === requestedId) ??
    shown.find(l => l.id === savedId) ??
    shown.find(l => l.id === fallback?.id) ??
    shown[0] ??
    null
  )
}

/** The first thing wrong with a list's name, in words for the person typing it, or null. */
export function validateListName(name: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Give the list a name.'
  if (trimmed.length > MAX_LIST_NAME_LENGTH) return `The name can be up to ${MAX_LIST_NAME_LENGTH} characters.`
  return null
}

const LIST_KEY = 'shopping-list'

export const savedListId = (store: KeyValueStore | null = defaultStore()) => readChoice(LIST_KEY, store)
export const saveListId = (id: string, store: KeyValueStore | null = defaultStore()) => writeChoice(LIST_KEY, id, store)
