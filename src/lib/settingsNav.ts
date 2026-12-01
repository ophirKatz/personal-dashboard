// The Settings page tree. Routes, back links and the list rows all read their
// paths and titles from here, so a page is renamed or moved in one place.
//
//   Settings
//   ├─ Accounts
//   ├─ Notifications
//   ├─ Security
//   │   ├─ Page lock
//   │   └─ Siri shortcuts
//   ├─ Modules
//   │   └─ (one page per module, at /settings/modules/<id>)
//   └─ Appearance
//       ├─ Home screen
//       ├─ Focus
//       ├─ Today card
//       ├─ Bottom bar
//       └─ More page

export type SettingsPageId =
  | 'accounts'
  | 'notifications'
  | 'security'
  | 'pageLock'
  | 'siriShortcuts'
  | 'modules'
  | 'appearance'
  | 'homeScreen'
  | 'focus'
  | 'todayCard'
  | 'bottomBar'
  | 'morePage'

export type SettingsPageDef = {
  path: string
  title: string
  /** null = a direct child of the Settings root. */
  parent: SettingsPageId | null
}

export const SETTINGS_ROOT = { path: '/settings', title: 'Settings' } as const

export const SETTINGS_PAGES: Record<SettingsPageId, SettingsPageDef> = {
  accounts: { path: '/settings/accounts', title: 'Accounts', parent: null },
  notifications: { path: '/settings/notifications', title: 'Notifications', parent: null },
  security: { path: '/settings/security', title: 'Security', parent: null },
  pageLock: { path: '/settings/security/page-lock', title: 'Page lock', parent: 'security' },
  siriShortcuts: { path: '/settings/security/siri-shortcuts', title: 'Siri shortcuts', parent: 'security' },
  modules: { path: '/settings/modules', title: 'Modules', parent: null },
  appearance: { path: '/settings/appearance', title: 'Appearance', parent: null },
  homeScreen: { path: '/settings/appearance/home-screen', title: 'Home screen', parent: 'appearance' },
  focus: { path: '/settings/appearance/focus', title: 'Focus', parent: 'appearance' },
  todayCard: { path: '/settings/appearance/today-card', title: 'Today card', parent: 'appearance' },
  bottomBar: { path: '/settings/appearance/bottom-bar', title: 'Bottom bar', parent: 'appearance' },
  morePage: { path: '/settings/appearance/more-page', title: 'More page', parent: 'appearance' },
}

export const SETTINGS_PAGE_IDS = Object.keys(SETTINGS_PAGES) as SettingsPageId[]

/** The route path relative to the `/settings/*` route, e.g. "security/page-lock". */
export function settingsRoutePath(id: SettingsPageId): string {
  return SETTINGS_PAGES[id].path.slice(`${SETTINGS_ROOT.path}/`.length)
}

/** Where the back link of a page goes: its parent page, or the Settings root. */
export function settingsBackTarget(id: SettingsPageId): { path: string; title: string } {
  const parent = SETTINGS_PAGES[id].parent
  return parent ? SETTINGS_PAGES[parent] : SETTINGS_ROOT
}

/** How many levels below the Settings root a path is: "/settings" is 0, "/settings/security/page-lock" is 2. */
export function settingsDepth(pathname: string): number {
  const segments = pathname.split('/').filter(Boolean)
  return Math.max(0, segments.length - 1)
}

export type SlideDirection = 'push' | 'pop'

/** Going deeper (or sideways) slides the new page in from the right; going up slides it in from the left. */
export function slideDirection(from: string, to: string): SlideDirection {
  return settingsDepth(to) < settingsDepth(from) ? 'pop' : 'push'
}
