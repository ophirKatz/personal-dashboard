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
  assignCard,
  cardsForSlot,
  defaultSlotAssignments,
  resolveSlotAssignments,
  visibleSlots,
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

  it('gives the Family page its own module, with the invites optional, and makes Baby need it', () => {
    expect(getModule('family').navKeys).toEqual(['family'])
    expect(Object.keys(getModule('family').features)).toEqual(['sharing'])
    expect(getModule('baby').requires).toEqual(['family'])
  })

  it('only makes modules require modules that exist, are not core, not themselves, and never in a loop', () => {
    for (const id of MODULE_IDS) {
      const seen = new Set<string>([id])
      const walk = (m: typeof id) => {
        for (const other of getModule(m).requires ?? []) {
          expect(MODULES[other]).toBeDefined()
          expect(getModule(other).core).not.toBe(true)
          expect(seen.has(other)).toBe(false)
          seen.add(other)
          walk(other)
        }
      }
      walk(id)
    }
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

  it('only requires features that exist, never itself, and never in a loop', () => {
    for (const key of FEATURE_KEYS) {
      const seen = new Set<string>([key])
      const walk = (k: string) => {
        for (const other of getFeature(k as never).requiresFeatures ?? []) {
          expect(isFeatureKey(other)).toBe(true)
          expect(seen.has(other)).toBe(false)
          seen.add(other)
          walk(other)
        }
      }
      walk(key)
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

  it('reads a feature that moved by its old key', () => {
    expect(resolveModuleConfig({ disabledFeatures: ['baby.sharing'] }).disabledFeatures).toEqual(['family.sharing'])
    expect(resolveModuleConfig({ disabledFeatures: ['baby.sharing', 'family.sharing'] }).disabledFeatures).toEqual(['family.sharing'])
  })

  it('ignores a stored value that is not a list', () => {
    expect(resolveModuleConfig({ disabledModules: 'reading', disabledFeatures: { a: 1 } })).toEqual(ALL_ENABLED)
  })
})

describe('enabled state', () => {
  it('turns a module off with a module it requires, without forgetting its own setting', () => {
    expect(isModuleEnabled(off({ disabledModules: ['family'] }), 'baby')).toBe(false)
    expect(isModuleEnabled(off({ disabledModules: ['baby'] }), 'family')).toBe(true)
    expect(enabledNavKeys(off({ disabledModules: ['family'] }))).not.toContain('baby')
  })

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

  it('takes the week planner off with Google Calendar sync, since it makes its events there', () => {
    const config = off({ disabledFeatures: ['calendar.googleSync'] })
    expect(isFeatureEnabled(config, 'calendar.planner')).toBe(false)
    expect(enabledNavKeys(config)).not.toContain('planner')
    expect(isFeatureEnabled(config, 'calendar.templates')).toBe(true)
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

describe('slot assignments', () => {
  it('starts with each slot on its default card', () => {
    expect(defaultSlotAssignments()).toEqual({
      small1: 'shoppingLink', small2: 'climbingLink', today: 'todayCard', large1: 'workout', large2: 'reading', large3: 'focus',
    })
  })

  it('reads nothing stored as the defaults', () => {
    for (const stored of [null, undefined, 'x', 4, []]) expect(resolveSlotAssignments(stored)).toEqual(defaultSlotAssignments())
  })

  it('keeps a slot the user emptied empty', () => {
    expect(resolveSlotAssignments({ large2: null }).large2).toBeNull()
  })

  it('keeps a valid choice', () => {
    expect(resolveSlotAssignments({ large1: 'focus', large3: 'workout' })).toMatchObject({ large1: 'focus', large3: 'workout' })
  })

  it('drops a card of the wrong size, an unknown card and a card chosen twice, falling back to the defaults', () => {
    const resolved = resolveSlotAssignments({ small1: 'workout', small2: 'nope', large1: 'reading', large2: 'reading' })
    expect(resolved.small1).toBe('shoppingLink')
    expect(resolved.small2).toBe('climbingLink')
    expect(resolved.large1).toBe('reading')
    // 'reading' is taken by large1, so large2 can't also be it: its default (reading) is taken, leaving it empty.
    expect(resolved.large2).toBeNull()
  })

  it('never lets the pinned slot change or its card be used elsewhere', () => {
    const resolved = resolveSlotAssignments({ today: 'focus', large1: 'todayCard' })
    expect(resolved.today).toBe('todayCard')
    expect(resolved.large1).toBe('workout')
  })

  it('never uses a card in two slots', () => {
    const cards = Object.values(resolveSlotAssignments({ large1: 'focus', large2: 'focus', large3: 'focus' })).filter(Boolean)
    expect(new Set(cards).size).toBe(cards.length)
  })

  it('swaps with the slot that already holds the card', () => {
    const next = assignCard(defaultSlotAssignments(), 'large1', 'focus')
    expect(next.large1).toBe('focus')
    expect(next.large3).toBe('workout')
  })

  it('swaps places even with an empty slot, and can empty a slot', () => {
    const emptied = assignCard(defaultSlotAssignments(), 'large2', null)
    expect(emptied.large2).toBeNull()
    const moved = assignCard(emptied, 'large2', 'focus')
    expect(moved.large2).toBe('focus')
    expect(moved.large3).toBeNull()
  })

  it('ignores a card of the wrong size, and the pinned slot', () => {
    const base = defaultSlotAssignments()
    expect(assignCard(base, 'small1', 'workout')).toBe(base)
    expect(assignCard(base, 'today', null)).toBe(base)
  })

  it('hides a card whose module is off but keeps it in its slot', () => {
    const assignments = defaultSlotAssignments()
    const shown = visibleSlots(off({ disabledModules: ['workout'] }), assignments)
    expect(shown.find(s => s.slot.id === 'large1')?.card).toBeNull()
    expect(assignments.large1).toBe('workout')
    expect(visibleSlots(ALL_ENABLED, assignments).find(s => s.slot.id === 'large1')?.card).toBe('workout')
  })
})
