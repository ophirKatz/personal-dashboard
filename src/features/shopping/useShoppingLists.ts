import { useCallback, useEffect, useRef, useState } from 'react'
import { createList, loadDefaultListId, loadLists } from './shoppingApi'
import { visibleLists, type ShoppingList } from './shoppingLists'

export type ListsState =
  | { status: 'loading' }
  | { status: 'error' }
  | {
      status: 'ready'
      /** Every list the person can use, archived ones included. */
      all: ShoppingList[]
      /** The ones to show, in order. */
      shown: ShoppingList[]
      defaultId: string | null
    }

/**
 * The signed-in person's shopping lists. Someone with no list to show (a new account) gets a
 * personal list called Shopping, so the page always has somewhere to put items.
 */
export function useShoppingLists(userId: string | null, familyListsOn: boolean) {
  const [state, setState] = useState<ListsState>({ status: 'loading' })
  const alive = useRef(true)

  const load = useCallback(
    async (quiet: boolean) => {
      if (!userId) return
      try {
        let [all, defaultId] = await Promise.all([loadLists(), loadDefaultListId(userId)])
        if (visibleLists(all, familyListsOn).length === 0) {
          all = [...all, await createList({ name: 'Shopping', ownerId: userId, familyId: null, position: 0 })]
        }
        if (!alive.current) return
        setState({ status: 'ready', all, shown: visibleLists(all, familyListsOn), defaultId })
      } catch {
        if (alive.current && !quiet) setState({ status: 'error' })
      }
    },
    [userId, familyListsOn],
  )

  useEffect(() => {
    alive.current = true
    load(false)
    return () => {
      alive.current = false
    }
  }, [load])

  // Another member may have added, renamed or archived a family list meanwhile.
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

  const reload = useCallback(() => {
    setState({ status: 'loading' })
    return load(false)
  }, [load])

  const refresh = useCallback(() => load(true), [load])

  return { state, reload, refresh }
}
