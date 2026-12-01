import {
  ALL_ENABLED,
  assignCard,
  defaultSlotAssignments,
  isFeatureEnabled,
  isModuleEnabled,
  resolveModuleConfig,
  resolveSlotAssignments,
  type CardId,
  type FeatureKey,
  type ModuleConfig,
  type ModuleId,
  type SlotAssignments,
  type SlotId,
} from '../../lib/modules'
import { setDashboardSlots, setModuleConfig, type ModuleSettings } from '../../lib/userSettings'

// Which modules and features are on, and which card is in each home screen slot.
//
// This lives outside React so plain functions (Google sync, alert checks) can ask the same question the
// components do. Components read it through useModules(). It is filled by <ModulesProvider>.

export type ModuleState = ModuleSettings & {
  /** The stored settings (or a cached copy of them) have been read. Until then everything reads as on. */
  ready: boolean
}

const INITIAL: ModuleState = { config: ALL_ENABLED, slots: defaultSlotAssignments(), ready: false }

let state: ModuleState = INITIAL
let userId: string | null = null
const listeners = new Set<() => void>()

function set(next: ModuleState) {
  state = next
  for (const listener of listeners) listener()
}

export function getModuleState(): ModuleState {
  return state
}

export function subscribeModules(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Plain-function access, for code that runs outside a component. */
export function moduleOn(id: ModuleId): boolean {
  return isModuleEnabled(state.config, id)
}

export function featureOn(key: FeatureKey): boolean {
  return isFeatureEnabled(state.config, key)
}

// A copy kept on the device, so the app opens with the right pages instead of flashing everything first.
const CACHE_PREFIX = 'module-settings:'

function readCache(id: string): ModuleSettings | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + id)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return { config: resolveModuleConfig(parsed?.config), slots: resolveSlotAssignments(parsed?.slots) }
  } catch {
    return null
  }
}

function writeCache(settings: ModuleSettings) {
  if (!userId) return
  try {
    localStorage.setItem(CACHE_PREFIX + userId, JSON.stringify(settings))
  } catch { /* storage unavailable: the app just starts without the cached copy */ }
}

/** Starts for a user: forgets the previous one's settings and shows the cached copy, if there is one. */
export function startModuleStore(id: string) {
  userId = id
  const cached = readCache(id)
  set(cached ? { ...cached, ready: true } : { ...INITIAL })
}

/** Takes the settings that were just read from the server. */
export function applyModuleSettings(settings: ModuleSettings) {
  set({ ...settings, ready: true })
  writeCache(settings)
}

/** The server couldn't be read: carry on with what there is. */
export function markModulesReady() {
  if (!state.ready) set({ ...state, ready: true })
}

export function resetModuleStore() {
  userId = null
  set(INITIAL)
}

// Shows a change straight away, saves it, and takes it back if saving fails (unless something newer has
// replaced it in the meantime).
async function commit(next: Partial<ModuleSettings>, save: () => Promise<void>) {
  const previous = state
  const applied: ModuleState = { ...state, ...next }
  set(applied)
  writeCache(applied)
  try {
    await save()
  } catch (error) {
    if (state === applied) {
      set(previous)
      writeCache(previous)
    }
    throw error
  }
}

function withModule(config: ModuleConfig, id: ModuleId, enabled: boolean): ModuleConfig {
  const rest = config.disabledModules.filter(m => m !== id)
  return { ...config, disabledModules: enabled ? rest : [...rest, id] }
}

function withFeature(config: ModuleConfig, key: FeatureKey, enabled: boolean): ModuleConfig {
  const rest = config.disabledFeatures.filter(f => f !== key)
  return { ...config, disabledFeatures: enabled ? rest : [...rest, key] }
}

export async function setModuleEnabled(id: ModuleId, enabled: boolean) {
  const config = resolveModuleConfig(withModule(state.config, id, enabled))
  await commit({ config }, () => setModuleConfig(config))
}

export async function setFeatureEnabled(key: FeatureKey, enabled: boolean) {
  const config = resolveModuleConfig(withFeature(state.config, key, enabled))
  await commit({ config }, () => setModuleConfig(config))
}

/** Switches a module on, and one of its features with it: what "Turn on" does on a page that is switched off. */
export async function enableModule(id: ModuleId, feature?: FeatureKey) {
  let config = withModule(state.config, id, true)
  if (feature) config = withFeature(config, feature, true)
  config = resolveModuleConfig(config)
  await commit({ config }, () => setModuleConfig(config))
}

export async function setSlotCard(slotId: SlotId, card: CardId | null) {
  const slots = assignCard(state.slots, slotId, card)
  if (slots === state.slots) return
  await commit({ slots }, () => setDashboardSlots(slots))
}

export async function resetSlots() {
  const slots = defaultSlotAssignments()
  await commit({ slots }, () => setDashboardSlots(slots))
}

export type { SlotAssignments }
