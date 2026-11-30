import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../../supabase'
import { loadBabies, loadMembers, loadMyFamilies, type MyFamily } from './babyApi'
import type { Baby, FamilyMember } from './babyEvents'
import { pickFamily, saveFamilyId, savedFamilyId } from './familyLogic'

export type FamilyState =
  | { status: 'loading' }
  | { status: 'error' }
  | {
      status: 'ready'
      userId: string
      /** The signed-in person's first name from their Google profile, to save typing it. */
      suggestedName: string
      /** Every family the person is in; `current` is the one being shown (null if they are in none). */
      families: MyFamily[]
      current: MyFamily | null
      babies: Baby[]
      members: FamilyMember[]
    }

function firstName(meta: Record<string, unknown> | undefined): string {
  const full = meta?.full_name ?? meta?.name
  return typeof full === 'string' ? (full.trim().split(/\s+/)[0] ?? '') : ''
}

/**
 * The signed-in person's family: who is in it and which babies it has. Shared by the Baby page
 * and the Family page, which each load it on their own.
 *
 * Changes are made by asking the database and then calling `refresh`, rather than patching local
 * state, so what is shown is always what is stored (and the other parent's changes arrive the
 * same way, whenever the app comes back to the foreground).
 */
export function useFamily() {
  const [state, setState] = useState<FamilyState>({ status: 'loading' })
  const alive = useRef(true)
  const identity = useRef<{ userId: string; suggestedName: string } | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state

  const load = useCallback(async (preferId: string | null, quiet: boolean) => {
    try {
      if (!identity.current) {
        const { data, error } = await supabase.auth.getUser()
        if (error || !data.user) throw error ?? new Error('Not signed in')
        identity.current = { userId: data.user.id, suggestedName: firstName(data.user.user_metadata) }
      }
      const { userId, suggestedName } = identity.current
      const families = await loadMyFamilies(userId)
      const current = pickFamily(families, preferId ?? savedFamilyId())
      const [babies, members] = current
        ? await Promise.all([loadBabies(current.family.id), loadMembers(current.family.id)])
        : [[] as Baby[], [] as FamilyMember[]]
      if (!alive.current) return
      if (current) saveFamilyId(current.family.id)
      setState({ status: 'ready', userId, suggestedName, families, current, babies, members })
    } catch {
      if (!alive.current) return
      // A failed background refresh leaves what is already on screen.
      if (!quiet) setState({ status: 'error' })
    }
  }, [])

  useEffect(() => {
    alive.current = true
    load(null, false)
    return () => {
      alive.current = false
    }
  }, [load])

  const currentId = () => {
    const s = stateRef.current
    return s.status === 'ready' ? (s.current?.family.id ?? null) : null
  }

  /** Loads everything again, showing the spinner (or the error) like the first time. */
  const reload = useCallback(() => {
    setState({ status: 'loading' })
    return load(currentId(), false)
  }, [load])

  /** Loads everything again without disturbing the screen. */
  const refresh = useCallback(() => load(currentId(), true), [load])

  /** Just the people, e.g. when an entry turns up from someone who joined since this screen opened. */
  const reloadMembers = useCallback(async () => {
    const id = currentId()
    if (!id) return
    try {
      const members = await loadMembers(id)
      if (!alive.current) return
      setState(s => (s.status === 'ready' && s.current?.family.id === id ? { ...s, members } : s))
    } catch {
      // Names are a nicety; keep what is shown.
    }
  }, [])

  const selectFamily = useCallback(
    (id: string) => {
      saveFamilyId(id)
      return load(id, true)
    },
    [load],
  )

  // The other parent may have added a baby or changed something while the app was in the background.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', again)
    window.addEventListener('online', again)
    return () => {
      document.removeEventListener('visibilitychange', again)
      window.removeEventListener('online', again)
    }
  }, [refresh])

  return { state, reload, refresh, reloadMembers, selectFamily }
}
