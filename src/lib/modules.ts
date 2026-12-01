import type { NavItemKey } from './navItems'
import type { TodaySectionKey } from './todaySections'

// The app's modules and the features inside them: what the user can switch on and off in Settings.
//
// - A module is a domain of the app (Reading, Climbing, ...). Tasks and Calendar are core: always on.
// - A feature is an optional part of a module. Whatever isn't listed as a feature is the module's basics,
//   on whenever the module is.
// - A feature can `requires` other modules: friend links on tasks and events exist only while Friends is on.
// - Switching something off hides it and nothing else: its data stays, and switching it back on restores it.
//
// What gets stored is what the user switched OFF (see ModuleConfig), so a module or feature added later is
// on for everyone until they choose otherwise.

export type ModuleId =
  | 'tasks' | 'calendar'
  | 'habits' | 'files' | 'pdf'
  | 'friends' | 'baby'
  | 'climbing' | 'workout' | 'reading' | 'runescape' | 'games'
  | 'recipes' | 'meals' | 'shopping'
  | 'wealth' | 'converter' | 'stocks'
  | 'focus' | 'weather'

export type ModuleGroup = 'core' | 'productivity' | 'people' | 'leisure' | 'food' | 'money' | 'home'

/** The order and titles the groups are listed in. */
export const MODULE_GROUPS: { id: ModuleGroup; title: string }[] = [
  { id: 'core', title: 'Core' },
  { id: 'productivity', title: 'Productivity' },
  { id: 'people', title: 'People & family' },
  { id: 'leisure', title: 'Health & leisure' },
  { id: 'food', title: 'Food' },
  { id: 'money', title: 'Money' },
  { id: 'home', title: 'Home screen' },
]

/** Something outside the app a feature needs before it does anything. */
export type Connection = 'google' | 'googleDrive'

export type FeatureDef = {
  label: string
  description?: string
  /** Modules that must be on for this feature to be on: an integration with another module. */
  requires?: readonly ModuleId[]
  needs?: Connection
  /** The feature is a page of its own in the nav, rather than part of one of the module's pages. */
  navKey?: NavItemKey
}

export type ModuleDef = {
  label: string
  description: string
  group: ModuleGroup
  /** Core modules can't be switched off. Their features can. */
  core?: boolean
  /** The module's pages in the nav. A page that is a feature of the module is on the feature instead. */
  navKeys: readonly NavItemKey[]
  /** The sections of the Today card the module fills. */
  todaySections?: readonly TodaySectionKey[]
  features: Record<string, FeatureDef>
}

export const MODULES = {
  tasks: {
    label: 'Tasks',
    description: 'To-dos with due dates, priorities, recurrence and reminders.',
    group: 'core',
    core: true,
    navKeys: ['todos'],
    todaySections: ['tasks'],
    features: {
      googleSync: { label: 'Google Tasks sync', needs: 'google' },
      voiceAdd: { label: 'Add by voice (Siri)' },
      friendLinks: {
        label: 'Friend links',
        description: 'Link friends to a task; completing it logs an interaction with them.',
        requires: ['friends'],
      },
    },
  },
  calendar: {
    label: 'Calendar',
    description: 'List, days and month views of your events.',
    group: 'core',
    core: true,
    navKeys: ['calendar'],
    todaySections: ['events', 'next_up'],
    features: {
      googleSync: { label: 'Google Calendar sync', needs: 'google' },
      planner: {
        label: 'Week planner',
        description: 'Plan a week of events from presets.',
        navKey: 'planner',
        needs: 'google',
      },
      templates: { label: 'Templates & quick lists', description: 'Saved event templates and quick-add choices.' },
      friendLinks: {
        label: 'Friend links',
        description: 'Link friends to events, suggest them in quick add, and invite them from the week planner.',
        requires: ['friends'],
      },
    },
  },

  habits: {
    label: 'Habits',
    description: 'Habits with streaks and a heatmap.',
    group: 'productivity',
    navKeys: ['habits'],
    todaySections: ['habits'],
    features: {
      pushNudges: { label: 'Push nudges' },
    },
  },
  files: {
    label: 'Files',
    description: 'Files from your Google Drive folders.',
    group: 'productivity',
    navKeys: ['files'],
    features: {
      starred: { label: 'Starred files' },
    },
  },
  pdf: {
    label: 'PDF tools',
    description: 'Edit PDFs in the browser or on the server.',
    group: 'productivity',
    navKeys: ['pdf'],
    // Keys match PdfToolKey in features/pdf-tools/tools.ts.
    features: {
      merge: { label: 'Merge PDF' },
      split: { label: 'Split PDF' },
      extract: { label: 'Extract pages' },
      remove: { label: 'Remove pages' },
      rotate: { label: 'Rotate PDF' },
      'images-to-pdf': { label: 'Images to PDF' },
      watermark: { label: 'Watermark' },
      compress: { label: 'Compress PDF' },
    },
  },

  friends: {
    label: 'Friends',
    description: 'Friends, when you last saw them, and who is overdue.',
    group: 'people',
    navKeys: ['friends'],
    features: {
      reminders: { label: 'Overdue reminders', description: 'A notice on the home screen when you are overdue to see someone.' },
      aiSummaries: { label: 'AI summaries', description: 'A summary of your interactions with a friend.' },
    },
  },
  baby: {
    label: 'Baby',
    description: 'Log feeds, sleep and diapers, with a timeline.',
    group: 'people',
    navKeys: ['baby'],
    features: {
      family: { label: 'Family sharing', description: 'Invite others to log for the same baby.' },
    },
  },

  climbing: {
    label: 'Climbing',
    description: 'Log sessions and attempts, with history and stats.',
    group: 'leisure',
    navKeys: ['climbing'],
    features: {
      sessionDetection: { label: 'Detect sessions from the calendar', description: 'Finds the next session and tells you when one is unlogged.' },
      sharing: { label: 'Share a session' },
      voiceLogging: { label: 'Log by voice (Siri)' },
    },
  },
  workout: {
    label: 'Workout',
    description: 'Home workouts: log, history and stats.',
    group: 'leisure',
    navKeys: ['workout'],
    features: {
      stats: { label: 'Stats & heatmap' },
      distanceTracking: { label: 'Distance tracking' },
      missedTracking: { label: 'Missed-workout tracking', description: 'Carries workouts you skipped over to the next days, with reminders.' },
    },
  },
  reading: {
    label: 'Reading',
    description: 'A reading list in folders, with the book you are on.',
    group: 'leisure',
    navKeys: ['reading'],
    features: {
      bookSearch: { label: 'Book search' },
      currentlyReading: { label: 'Currently reading', description: 'The book you are on, with a reading-day streak.' },
    },
  },
  runescape: {
    label: 'RuneScape',
    description: 'Character progress, goals and guides.',
    group: 'leisure',
    navKeys: ['runescape'],
    features: {
      goals: { label: 'Goals' },
      quests: { label: 'Quests & guides' },
      areas: { label: 'Areas & diaries' },
      archaeology: { label: 'Archaeology' },
      pvm: { label: 'PvM path' },
      abilityBars: { label: 'Ability bars' },
    },
  },
  games: {
    label: 'Games',
    description: 'Small utilities for game night.',
    group: 'leisure',
    navKeys: ['games'],
    // One feature per utility, keyed like GameUtilityKey in features/games/utilities.ts.
    features: {
      dice: { label: 'Dice roller' },
    },
  },

  recipes: {
    label: 'Recipes',
    description: 'Your recipes, in collections.',
    group: 'food',
    navKeys: ['recipes'],
    features: {
      aiImport: { label: 'Import with AI', description: 'Make a recipe from a prompt or pasted text.' },
      collections: { label: 'Collections' },
      servingsScaler: { label: 'Servings scaler' },
    },
  },
  meals: {
    label: 'Meal ideas',
    description: 'Ideas for what to eat.',
    group: 'food',
    navKeys: ['meals'],
    features: {
      randomPicker: { label: 'Random picker' },
      shareLink: { label: 'Share a pick link', description: 'Let someone else choose a meal, without signing in.' },
      recipeLink: { label: 'Link a recipe', requires: ['recipes'] },
    },
  },
  shopping: {
    label: 'Shopping',
    description: 'A shopping list to tick off.',
    group: 'food',
    navKeys: ['shopping'],
    features: {
      photoImport: { label: 'Import from a photo' },
      voiceAdd: { label: 'Add by voice (Siri)' },
    },
  },

  wealth: {
    label: 'Wealth',
    description: 'Accounts and net worth.',
    group: 'money',
    navKeys: ['wealth'],
    features: {
      goals: { label: 'Goals' },
      trend: { label: 'Net-worth trend' },
    },
  },
  converter: {
    label: 'Converter',
    description: 'Currency converter.',
    group: 'money',
    navKeys: ['converter'],
    features: {
      alerts: { label: 'Rate alerts' },
    },
  },
  stocks: {
    label: 'Stocks',
    description: 'A stock quote.',
    group: 'money',
    navKeys: ['stocks'],
    features: {
      priceAlert: { label: 'Price alert' },
    },
  },

  focus: {
    label: 'Focus',
    description: 'AI summaries of what is coming up. Shown on the home screen only.',
    group: 'home',
    navKeys: [],
    features: {
      today: { label: 'Tomorrow summary' },
      week: { label: 'Week summary' },
    },
  },
  weather: {
    label: 'Weather',
    description: 'The weather in the Today card. Shown on the home screen only.',
    group: 'home',
    navKeys: [],
    features: {
      rainAlert: { label: 'Rain alert' },
    },
  },
} as const satisfies Record<ModuleId, ModuleDef>

type FeatureIdOf<M extends ModuleId> = Extract<keyof (typeof MODULES)[M]['features'], string>

/** "module.feature", e.g. "calendar.planner". */
export type FeatureKey = { [M in ModuleId]: `${M}.${FeatureIdOf<M>}` }[ModuleId]

const MODULE_DEFS: Record<ModuleId, ModuleDef> = MODULES

export const MODULE_IDS = Object.keys(MODULE_DEFS) as ModuleId[]
export const CORE_MODULE_IDS = MODULE_IDS.filter(id => MODULE_DEFS[id].core)

export function getModule(id: ModuleId): ModuleDef {
  return MODULE_DEFS[id]
}

export function featureKey<M extends ModuleId>(moduleId: M, featureId: FeatureIdOf<M>): FeatureKey {
  return `${moduleId}.${featureId}` as FeatureKey
}

export function splitFeatureKey(key: FeatureKey): { moduleId: ModuleId; featureId: string } {
  const dot = key.indexOf('.')
  return { moduleId: key.slice(0, dot) as ModuleId, featureId: key.slice(dot + 1) }
}

export const FEATURE_KEYS: FeatureKey[] = MODULE_IDS.flatMap(moduleId =>
  Object.keys(MODULE_DEFS[moduleId].features).map(featureId => `${moduleId}.${featureId}` as FeatureKey),
)

export function getFeature(key: FeatureKey): FeatureDef {
  const { moduleId, featureId } = splitFeatureKey(key)
  return MODULE_DEFS[moduleId].features[featureId]
}

export function isModuleId(value: unknown): value is ModuleId {
  return typeof value === 'string' && (MODULE_IDS as string[]).includes(value)
}

export function isFeatureKey(value: unknown): value is FeatureKey {
  return typeof value === 'string' && (FEATURE_KEYS as string[]).includes(value)
}

// What the user has switched off. Empty means everything is on, which is what every user starts with.
export type ModuleConfig = {
  disabledModules: ModuleId[]
  disabledFeatures: FeatureKey[]
}

export const ALL_ENABLED: ModuleConfig = { disabledModules: [], disabledFeatures: [] }

export const MODULE_CONFIG_CHANGED_EVENT = 'module-config-changed'

// Normalizes a stored config: drops anything unknown or duplicated, and ignores an attempt to switch off a
// core module, so a bad or outdated value can never leave the app without its essentials.
export function resolveModuleConfig(stored: unknown): ModuleConfig {
  const raw = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<Record<keyof ModuleConfig, unknown>>
  const modules = Array.isArray(raw.disabledModules) ? raw.disabledModules : []
  const features = Array.isArray(raw.disabledFeatures) ? raw.disabledFeatures : []
  return {
    disabledModules: [...new Set(modules.filter(isModuleId).filter(id => !MODULE_DEFS[id].core))],
    disabledFeatures: [...new Set(features.filter(isFeatureKey))],
  }
}

export function isModuleEnabled(config: ModuleConfig, id: ModuleId): boolean {
  return MODULE_DEFS[id].core === true || !config.disabledModules.includes(id)
}

/** On when its module is, it isn't switched off, and every module it requires is on. */
export function isFeatureEnabled(config: ModuleConfig, key: FeatureKey): boolean {
  const { moduleId } = splitFeatureKey(key)
  if (!isModuleEnabled(config, moduleId) || config.disabledFeatures.includes(key)) return false
  return (getFeature(key).requires ?? []).every(id => isModuleEnabled(config, id))
}

/** The nav pages that are currently available: a module's pages while it is on, a feature's page while it is on. */
export function enabledNavKeys(config: ModuleConfig): NavItemKey[] {
  const keys: NavItemKey[] = []
  for (const id of MODULE_IDS) {
    if (!isModuleEnabled(config, id)) continue
    keys.push(...MODULE_DEFS[id].navKeys)
    for (const featureId of Object.keys(MODULE_DEFS[id].features)) {
      const key = `${id}.${featureId}` as FeatureKey
      const navKey = getFeature(key).navKey
      if (navKey && isFeatureEnabled(config, key)) keys.push(navKey)
    }
  }
  return keys
}

/** Which Today-card sections have a module behind them that is on. */
export function enabledTodaySections(config: ModuleConfig): TodaySectionKey[] {
  return MODULE_IDS.filter(id => isModuleEnabled(config, id)).flatMap(id => MODULE_DEFS[id].todaySections ?? [])
}

// ---------------------------------------------------------------------------------------------------------------
// Home screen cards
//
// The home screen has fixed slots, each of one size. A user picks which card goes in each slot out of the cards of
// that size. A card is on offer only while the module (and feature, if it names one) it belongs to is on.

export type CardSize = 'small' | 'large'

export type CardId = 'todayCard' | 'shoppingLink' | 'climbingLink' | 'workout' | 'reading' | 'focus'

export type CardDef = {
  label: string
  size: CardSize
  /** The module the card belongs to; 'core' for a card that is part of the app's essentials. */
  owner: ModuleId | 'core'
  /** A feature of the owner the card is also tied to. */
  feature?: FeatureKey
}

export const CARDS: Record<CardId, CardDef> = {
  todayCard: { label: 'Today', size: 'large', owner: 'core' },
  shoppingLink: { label: 'Shopping', size: 'small', owner: 'shopping' },
  climbingLink: { label: 'Climbing', size: 'small', owner: 'climbing' },
  workout: { label: 'Workout', size: 'large', owner: 'workout' },
  reading: { label: 'Currently reading', size: 'large', owner: 'reading', feature: 'reading.currentlyReading' },
  focus: { label: 'Focus', size: 'large', owner: 'focus' },
}

export const CARD_IDS = Object.keys(CARDS) as CardId[]

export type SlotId = 'small1' | 'small2' | 'today' | 'large1' | 'large2' | 'large3'

export type SlotDef = {
  id: SlotId
  size: CardSize
  /** A pinned slot always holds this card and can't be changed. */
  pinned?: CardId
  /** The card in the slot until the user picks another; null is an empty slot. */
  default: CardId | null
}

/** The slots in the order they appear on the home screen. */
export const DASHBOARD_SLOTS: readonly SlotDef[] = [
  { id: 'small1', size: 'small', default: 'shoppingLink' },
  { id: 'small2', size: 'small', default: 'climbingLink' },
  { id: 'today', size: 'large', pinned: 'todayCard', default: 'todayCard' },
  { id: 'large1', size: 'large', default: 'workout' },
  { id: 'large2', size: 'large', default: 'reading' },
  { id: 'large3', size: 'large', default: 'focus' },
]

export function isCardAvailable(config: ModuleConfig, id: CardId): boolean {
  const card = CARDS[id]
  if (card.owner !== 'core' && !isModuleEnabled(config, card.owner)) return false
  return card.feature === undefined || isFeatureEnabled(config, card.feature)
}

/** The cards a user can put in a slot: the right size, available, and not pinned elsewhere. */
export function cardsForSlot(config: ModuleConfig, slot: SlotDef): CardId[] {
  if (slot.pinned) return [slot.pinned]
  const pinned = DASHBOARD_SLOTS.flatMap(s => (s.pinned ? [s.pinned] : []))
  return CARD_IDS.filter(id => CARDS[id].size === slot.size && !pinned.includes(id) && isCardAvailable(config, id))
}
