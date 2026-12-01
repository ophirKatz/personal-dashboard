import { useCallback, useEffect, useRef, useState } from 'react'
import { loadBabies } from './babyApi'
import type { Baby } from './babyEvents'

export type BabiesState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; babies: Baby[] }

/**
 * A family's babies (removed ones left out). Loads again when the family changes, and when the app
 * comes back to the foreground, since another member may have added one meanwhile.
 */
export function useBabies(familyId: string | null) {
  const [state, setState] = useState<BabiesState>({ status: 'loading' })
  const alive = useRef(true)

  const load = useCallback(
    async (quiet: boolean) => {
      if (!familyId) {
        setState({ status: 'ready', babies: [] })
        return
      }
      try {
        const babies = await loadBabies(familyId)
        if (alive.current) setState({ status: 'ready', babies })
      } catch {
        // A failed background refresh leaves what is already on screen.
        if (alive.current && !quiet) setState({ status: 'error' })
      }
    },
    [familyId],
  )

  useEffect(() => {
    alive.current = true
    setState({ status: 'loading' })
    load(false)
    return () => {
      alive.current = false
    }
  }, [load])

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

  /** Loads again, showing the spinner (or the error) like the first time. */
  const reload = useCallback(() => {
    setState({ status: 'loading' })
    return load(false)
  }, [load])

  /** Loads again without disturbing the screen. */
  const refresh = useCallback(() => load(true), [load])

  return { state, reload, refresh }
}
