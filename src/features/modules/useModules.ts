import { useMemo, useSyncExternalStore } from 'react'
import { enabledNavKeys, isFeatureEnabled, isModuleEnabled, type FeatureKey, type ModuleId } from '../../lib/modules'
import { ALL_NAV_KEYS, type NavItemKey } from '../../lib/navItems'
import { getModuleState, subscribeModules } from './moduleStore'

export function useModules() {
  const state = useSyncExternalStore(subscribeModules, getModuleState)
  return {
    ...state,
    moduleOn: (id: ModuleId) => isModuleEnabled(state.config, id),
    featureOn: (key: FeatureKey) => isFeatureEnabled(state.config, key),
  }
}

/** The nav pages that are on, in the app's usual order. */
export function useEnabledNavKeys(): NavItemKey[] {
  const { config } = useSyncExternalStore(subscribeModules, getModuleState)
  return useMemo(() => {
    const on = new Set(enabledNavKeys(config))
    return ALL_NAV_KEYS.filter(key => on.has(key))
  }, [config])
}
