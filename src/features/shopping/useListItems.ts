import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, type ShoppingItem } from '../../supabase'
import { loadItems, removeItem, setItemChecked, uncheckAll as uncheckAllOnList } from './shoppingApi'

export type ItemsState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: ShoppingItem[] }

const byCreated = (a: ShoppingItem, b: ShoppingItem) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)

/**
 * One list's items, kept live: what another member adds, ticks or removes shows up without a
 * reload. Changes made here are shown at once and put back if the database refuses them.
 */
export function useListItems(listId: string | null) {
  const [state, setState] = useState<ItemsState>({ status: 'loading' })
  const alive = useRef(true)

  const load = useCallback(
    async (quiet: boolean) => {
      if (!listId) return
      try {
        const items = await loadItems(listId)
        if (alive.current) setState({ status: 'ready', items })
      } catch {
        if (alive.current && !quiet) setState({ status: 'error' })
      }
    },
    [listId],
  )

  useEffect(() => {
    alive.current = true
    setState({ status: 'loading' })
    load(false)
    return () => {
      alive.current = false
    }
  }, [load])

  const patch = useCallback((change: (items: ShoppingItem[]) => ShoppingItem[]) => {
    setState(s => (s.status === 'ready' ? { status: 'ready', items: change(s.items) } : s))
  }, [])

  // Live changes from everyone using the list (the database only sends the rows this person may see).
  useEffect(() => {
    if (!listId) return
    const channel = supabase
      .channel(`shopping-items-${listId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'shopping_items', filter: `list_id=eq.${listId}` },
        payload => {
          if (payload.eventType === 'DELETE') {
            const id = (payload.old as { id?: string }).id
            if (id) patch(items => items.filter(i => i.id !== id))
            return
          }
          const row = payload.new as ShoppingItem
          // An item moved to another list arrives as an update with the other list_id.
          if (row.list_id !== listId) {
            patch(items => items.filter(i => i.id !== row.id))
            return
          }
          patch(items => [...items.filter(i => i.id !== row.id), row].sort(byCreated))
        },
      )
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [listId, patch])

  // Coming back to the app: catch up on anything missed while the connection was asleep.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === 'visible') load(true)
    }
    document.addEventListener('visibilitychange', again)
    window.addEventListener('online', again)
    return () => {
      document.removeEventListener('visibilitychange', again)
      window.removeEventListener('online', again)
    }
  }, [load])

  const toggle = useCallback(
    async (item: ShoppingItem) => {
      patch(items => items.map(i => (i.id === item.id ? { ...i, checked: !item.checked } : i)))
      try {
        await setItemChecked(item.id, !item.checked)
      } catch {
        patch(items => items.map(i => (i.id === item.id ? { ...i, checked: item.checked } : i)))
        throw new Error("Couldn't save that change.")
      }
    },
    [patch],
  )

  const remove = useCallback(
    async (item: ShoppingItem) => {
      patch(items => items.filter(i => i.id !== item.id))
      try {
        await removeItem(item.id)
      } catch {
        patch(items => [...items, item].sort(byCreated))
        throw new Error("Couldn't remove that item.")
      }
    },
    [patch],
  )

  const uncheckAll = useCallback(async () => {
    if (!listId) return
    patch(items => items.map(i => ({ ...i, checked: false })))
    try {
      await uncheckAllOnList(listId)
    } catch {
      await load(true)
      throw new Error("Couldn't uncheck the items.")
    }
  }, [listId, patch, load])

  /** Items saved elsewhere (the drawer, a photo import) are added straight away, without waiting for the live update. */
  const added = useCallback((newItems: ShoppingItem[]) => {
    patch(items => [...items.filter(i => !newItems.some(n => n.id === i.id)), ...newItems].sort(byCreated))
  }, [patch])

  const refresh = useCallback(() => load(true), [load])

  return { state, toggle, remove, uncheckAll, added, refresh }
}
