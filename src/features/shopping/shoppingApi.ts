// Everything the shopping pages say to Supabase. Who can use which list is decided by the database
// (supabase/migrations/20261202_add_shopping_lists.sql), not here: these calls just ask.
import { supabase, type ShoppingItem } from '../../supabase'
import type { ShoppingList } from './shoppingLists'

const LIST_COLUMNS = 'id, name, owner_id, family_id, position, created_at, archived_at'
const ITEM_COLUMNS = 'id, user_id, list_id, name, checked, created_at'

/** Every list the person can use: their own and their families', archived ones included. */
export async function loadLists(): Promise<ShoppingList[]> {
  const { data, error } = await supabase.from('shopping_lists').select(LIST_COLUMNS).order('position').order('created_at')
  if (error) throw error
  return (data ?? []) as ShoppingList[]
}

/** A new list: the caller's own (familyId null) or the family's. */
export async function createList(input: { name: string; ownerId: string; familyId: string | null; position: number }): Promise<ShoppingList> {
  const row: Record<string, unknown> = { name: input.name, position: input.position }
  if (input.familyId) row.family_id = input.familyId
  else row.owner_id = input.ownerId
  const { data, error } = await supabase.from('shopping_lists').insert(row).select(LIST_COLUMNS).single()
  if (error) throw error
  return data as ShoppingList
}

export async function renameList(id: string, name: string): Promise<void> {
  const { error } = await supabase.from('shopping_lists').update({ name }).eq('id', id)
  if (error) throw error
}

/** Archiving keeps the list and its items; nothing is removed. */
export async function setListArchived(id: string, archived: boolean): Promise<void> {
  const { error } = await supabase
    .from('shopping_lists')
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq('id', id)
  if (error) throw error
}

/** Moves one of the caller's own lists into their family. One way: it stays the family's. */
export async function shareList(listId: string, familyId: string): Promise<void> {
  const { error } = await supabase.rpc('share_shopping_list', { p_list_id: listId, p_family_id: familyId })
  if (error) throw error
}

export async function loadDefaultListId(userId: string): Promise<string | null> {
  const { data, error } = await supabase.from('user_settings').select('default_shopping_list_id').eq('user_id', userId).maybeSingle()
  if (error) throw error
  return (data?.default_shopping_list_id as string | null | undefined) ?? null
}

export async function setDefaultListId(userId: string, listId: string): Promise<void> {
  const { error } = await supabase.from('user_settings').upsert({ user_id: userId, default_shopping_list_id: listId })
  if (error) throw error
}

export async function loadItems(listId: string): Promise<ShoppingItem[]> {
  const { data, error } = await supabase.from('shopping_items').select(ITEM_COLUMNS).eq('list_id', listId).order('created_at')
  if (error) throw error
  return (data ?? []) as ShoppingItem[]
}

/** Adds an item; with no list it goes to the person's default list (the database picks it). */
export async function addItem(input: { name: string; userId: string; listId: string | null }): Promise<ShoppingItem> {
  const row: Record<string, unknown> = { name: input.name, user_id: input.userId }
  if (input.listId) row.list_id = input.listId
  const { data, error } = await supabase.from('shopping_items').insert(row).select(ITEM_COLUMNS).single()
  if (error) throw error
  return data as ShoppingItem
}

export async function renameItem(id: string, name: string): Promise<void> {
  const { error } = await supabase.from('shopping_items').update({ name }).eq('id', id)
  if (error) throw error
}

export async function setItemChecked(id: string, checked: boolean): Promise<void> {
  const { error } = await supabase.from('shopping_items').update({ checked }).eq('id', id)
  if (error) throw error
}

export async function removeItem(id: string): Promise<void> {
  const { error } = await supabase.from('shopping_items').delete().eq('id', id)
  if (error) throw error
}

/** Unticks every item on one list (on a family list, everyone's items, not only the caller's). */
export async function uncheckAll(listId: string): Promise<void> {
  const { error } = await supabase.from('shopping_items').update({ checked: false }).eq('list_id', listId).eq('checked', true)
  if (error) throw error
}

/** How many items are left on a list. */
export async function countToBuy(listId: string): Promise<number> {
  const { count, error } = await supabase
    .from('shopping_items')
    .select('id', { count: 'exact', head: true })
    .eq('list_id', listId)
    .eq('checked', false)
  if (error) throw error
  return count ?? 0
}
