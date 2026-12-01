import { describe, it, expect, vi } from 'vitest'

// The games utilities module talks to Supabase (and reads a storage URL as it loads); only its list of
// utilities matters here.
vi.mock('../supabase', () => ({
  supabase: { from: vi.fn(), storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) } },
}))

import {
  ALL_ENABLED,
  CARDS,
  CARD_IDS,
  CORE_MODULE_IDS,
  DASHBOARD_SLOTS,
  FEATURE_KEYS,
  MODULES,
  MODULE_GROUPS,
  MODULE_IDS,
  cardsForSlot,
  enabledNavKeys,
  enabledTodaySections,
  featureKey,
  getFeature,
  getModule,
  isCardAvailable,
  isFeatureEnabled,
  isModuleEnabled,
  isFeatureKey,
  resolveModuleConfig,
  splitFeatureKey,
  type ModuleConfig,
} from './modules'
import { ALL_NAV_KEYS } from './navItems'
import { DEFAULT_TODAY_SECTIONS_ORDER } from './todaySections'
import { PDF_TOOLS } from '../features/pdf-tools/tools'
import { GAME_UTILITIES } from '../features/games/utilities'

const off = (partial: Partial<ModuleConfig>): ModuleConfig => ({ ...ALL_ENABLED, ...partial })

describe('module registry', () => {
  it('puts every module in a known group', () => {
    const groups = MODULE_GROUPS.map(g => g.id)
    for (const id of MODULE_IDS) expect(groups).toContain(getModule(id).group)
  })

  it('has exactly Tasks and Calendar as core modules', () => {
    expect(CORE_MODULE_IDS.sort()).toEqual(['calendar', 'tasks'])
  })

  it('gives every nav page to exactly one module or feature', () => {
    const owned: string[] = []
    for (const id of MODULE_IDS) {
      owned.push(...getModule(id).navKeys)
      for (const featureId of Object.keys(getModule(id).features)) {
        const navKey = getFeature(featureKey(id, featureId as never)).navKey
        if (navKey) owned.push(navKey)
      }
    }
    expect([...owned].sort()).toEqual([...ALL_NAV_KEYS].sort())
  })

  it('gives every Today-card section to exactly one module', () => {
    const owned = MODULE_IDS.flatMap(id => getModule(id).todaySections ?? [])
    expect([...owned].sort()).toEqual([...DEFAULT_TODAY_SECTIONS_ORDER].sort())
  })

  it('only requires modules that exist, that are not core, and not its own', () => {
    for (const key of FEATURE_KEYS) {
      const { moduleId } = splitFeatureKey(key)
      for (const required of getFeature(key).requires ?? []) {
        expect(MODULES[required]).toBeDefined()
        expect(getModule(required).core).not.toBe(true)
        expect(required).not.toBe(moduleId)
      }
    }
  })

  it('lists a feature key once, with a label', () => {
    expect(new Set(FEATURE_KEYS).size).toBe(FEATURE_KEYS.length)
    for (const key of FEATURE_KEYS) expect(getFeature(key).label.length).toBeGreaterThan(0)
  })

  it('has a feature for every PDF tool and every game utility', () => {
    expect(Object.keys(getModule('pdf').features).sort()).toEqual(PDF_TOOLS.map(t => t.key).sort())
    expect(Object.keys(getModule('games').features).sort()).toEqual(GAME_UTILITIES.map(u => u.key).sort())
  })
})

describe('resolveModuleConfig', () => {
  it('reads nothing stored as everything on', () => {
    for (const stored of [null, undefined, 'x', 3, [], {}]) expect(resolveModuleConfig(stored)).toEqual(ALL_ENABLED)
  })

  it('drops unknown and duplicate entries', () => {
    const config = resolveModuleConfig({
      disabledModules: ['reading', 'reading', 'nope', 5],
      disabledFeatures: ['calendar.planner', 'calendar.planner', 'calendar.nope', 'nope.x'],
    })
    expect(config).toEqual({ disabledModules: ['reading'], disabledFeatures: ['calendar.planner'] })
  })

  it('never switches off a core module', () => {
    expect(resolveModuleConfig({ disabledModules: ['tasks', 'calendar', 'habits'] }).disabledModules).toEqual(['habits'])
  })

  it('ignores a stored value that is not a list', () => {
    expect(resolveModuleConfig({ disabledModules: 'reading', disabledFeatures: { a: 1 } })).toEqual(ALL_ENABLED)
  })
})

describe('enabled state', () => {
  it('has every module and feature on by default, which is what existing users get', () => {
    for (const id of MODULE_IDS) expect(isModuleEnabled(ALL_ENABLED, id)).toBe(true)
    for (const key of FEATURE_KEYS) expect(isFeatureEnabled(ALL_ENABLED, key)).toBe(true)
    expect(enabledNavKeys(ALL_ENABLED).sort()).toEqual([...ALL_NAV_KEYS].sort())
  })

  it('keeps core modules on even when listed as off', () => {
    expect(isModuleEnabled(off({ disabledModules: ['tasks'] }), 'tasks')).toBe(true)
  })

  it('turns a module off along with all of its features and pages', () => {
    const config = off({ disabledModules: ['recipes'] })
    expect(isModuleEnabled(config, 'recipes')).toBe(false)
    expect(isFeatureEnabled(config, 'recipes.aiImport')).toBe(false)
    expect(enabledNavKeys(config)).not.toContain('recipes')
  })

  it('turns one feature off without touching the rest of its module', () => {
    const config = off({ disabledFeatures: ['workout.distanceTracking'] })
    expect(isFeatureEnabled(config, 'workout.distanceTracking')).toBe(false)
    expect(isFeatureEnabled(config, 'workout.stats')).toBe(true)
    expect(isModuleEnabled(config, 'workout')).toBe(true)
  })

  it('turns the friend links on tasks and events off with Friends, and back on with it', () => {
    const without = off({ disabledModules: ['friends'] })
    expect(isFeatureEnabled(without, 'tasks.friendLinks')).toBe(false)
    expect(isFeatureEnabled(without, 'calendar.friendLinks')).toBe(false)
    expect(isFeatureEnabled(without, 'tasks.googleSync')).toBe(true)
    expect(isFeatureEnabled(ALL_ENABLED, 'tasks.friendLinks')).toBe(true)
  })

  it('turns the recipe link on meals off with Recipes', () => {
    expect(isFeatureEnabled(off({ disabledModules: ['recipes'] }), 'meals.recipeLink')).toBe(false)
    expect(isFeatureEnabled(off({ disabledModules: ['recipes'] }), 'meals.randomPicker')).toBe(true)
  })

  it('takes the week planner out of the nav when that feature is off, but not Calendar', () => {
    const nav = enabledNavKeys(off({ disabledFeatures: ['calendar.planner'] }))
    expect(nav).not.toContain('planner')
    expect(nav).toContain('calendar')
  })

  it('drops a module\'s Today-card section when it is off', () => {
    expect(enabledTodaySections(ALL_ENABLED).sort()).toEqual([...DEFAULT_TODAY_SECTIONS_ORDER].sort())
    expect(enabledTodaySections(off({ disabledModules: ['habits'] }))).not.toContain('habits')
  })

  it('recognises feature keys', () => {
    expect(isFeatureKey('calendar.planner')).toBe(true)
    expect(isFeatureKey('pdf.images-to-pdf')).toBe(true)
    expect(isFeatureKey('calendar')).toBe(false)
    expect(isFeatureKey(7)).toBe(false)
  })
})

describe('home screen cards', () => {
  it('ties every card to a module that exists, and a feature of that same module', () => {
    for (const id of CARD_IDS) {
      const { owner, feature } = CARDS[id]
      if (owner !== 'core') expect(MODULES[owner]).toBeDefined()
      if (feature) {
        expect(isFeatureKey(feature)).toBe(true)
        expect(splitFeatureKey(feature).moduleId).toBe(owner)
      }
    }
  })

  it('fills each slot by default with a card of its size, using each card once', () => {
    const defaults = DASHBOARD_SLOTS.flatMap(s => (s.default ? [s.default] : []))
    expect(new Set(defaults).size).toBe(defaults.length)
    for (const slot of DASHBOARD_SLOTS) {
      if (slot.default) expect(CARDS[slot.default].size).toBe(slot.size)
      if (slot.pinned) expect(slot.default).toBe(slot.pinned)
    }
  })

  it('has unique slot ids', () => {
    const ids = DASHBOARD_SLOTS.map(s => s.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('offers every card by default', () => {
    for (const id of CARD_IDS) expect(isCardAvailable(ALL_ENABLED, id)).toBe(true)
  })

  it('withdraws a card when its module or its feature is off', () => {
    expect(isCardAvailable(off({ disabledModules: ['shopping'] }), 'shoppingLink')).toBe(false)
    expect(isCardAvailable(off({ disabledFeatures: ['reading.currentlyReading'] }), 'reading')).toBe(false)
    expect(isCardAvailable(off({ disabledFeatures: ['reading.bookSearch'] }), 'reading')).toBe(true)
  })

  it('offers a slot only cards of its size, and none that are off or pinned', () => {
    const [small1] = DASHBOARD_SLOTS
    const large1 = DASHBOARD_SLOTS.find(s => s.id === 'large1')!
    const today = DASHBOARD_SLOTS.find(s => s.id === 'today')!
    expect(cardsForSlot(ALL_ENABLED, small1).sort()).toEqual(['climbingLink', 'shoppingLink'])
    expect(cardsForSlot(ALL_ENABLED, large1).sort()).toEqual(['focus', 'reading', 'workout'])
    expect(cardsForSlot(off({ disabledModules: ['workout'] }), large1).sort()).toEqual(['focus', 'reading'])
    expect(cardsForSlot(off({ disabledModules: ['workout'] }), today)).toEqual(['todayCard'])
  })
})
