import { useEffect, type ReactNode } from 'react'
import { getModuleSettings } from '../../lib/userSettings'
import { applyModuleSettings, markModulesReady, resetModuleStore, startModuleStore } from './moduleStore'

/** Loads which modules and features are on, for the signed-in user, into the module store. */
export default function ModulesProvider({ userId, children }: { userId: string; children: ReactNode }) {
  useEffect(() => {
    startModuleStore(userId)
    let cancelled = false
    getModuleSettings().then(settings => {
      if (cancelled) return
      if (settings) applyModuleSettings(settings)
      else markModulesReady()
    })
    return () => {
      cancelled = true
      resetModuleStore()
    }
  }, [userId])

  return <>{children}</>
}
