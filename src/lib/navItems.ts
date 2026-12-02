import { CheckSquare, Calendar, CalendarRange, Folder, TrendingUp, Mountain, ShoppingCart, ArrowLeftRight, ChartCandlestick, Wallet, Users, ChefHat, Dices, BookOpen, Swords, Dumbbell, FileText, UtensilsCrossed, Baby, HeartHandshake } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type NavItemKey = 'todos' | 'calendar' | 'planner' | 'files' | 'habits' | 'climbing' | 'shopping' | 'converter' | 'stocks' | 'wealth' | 'friends' | 'recipes' | 'games' | 'reading' | 'runescape' | 'workout' | 'pdf' | 'meals' | 'baby' | 'family'

export const NAV_ITEMS: Record<NavItemKey, { to: string; icon: LucideIcon; label: string }> = {
  todos: { to: '/todos', icon: CheckSquare, label: 'Tasks' },
  calendar: { to: '/calendar', icon: Calendar, label: 'Calendar' },
  planner: { to: '/planner', icon: CalendarRange, label: 'Week planner' },
  files: { to: '/files', icon: Folder, label: 'Files' },
  habits: { to: '/habits', icon: TrendingUp, label: 'Habits' },
  climbing: { to: '/climbing', icon: Mountain, label: 'Climbing' },
  shopping: { to: '/shopping', icon: ShoppingCart, label: 'Shopping' },
  converter: { to: '/converter', icon: ArrowLeftRight, label: 'Converter' },
  stocks: { to: '/stocks', icon: ChartCandlestick, label: 'Stocks' },
  wealth: { to: '/wealth', icon: Wallet, label: 'Wealth' },
  friends: { to: '/friends', icon: Users, label: 'Friends' },
  recipes: { to: '/recipes', icon: ChefHat, label: 'Recipes' },
  meals: { to: '/meals', icon: UtensilsCrossed, label: 'Meal ideas' },
  games: { to: '/games', icon: Dices, label: 'Games' },
  reading: { to: '/reading', icon: BookOpen, label: 'Reading' },
  runescape: { to: '/runescape', icon: Swords, label: 'RuneScape' },
  workout: { to: '/workout', icon: Dumbbell, label: 'Workout' },
  pdf: { to: '/pdf-tools', icon: FileText, label: 'PDF tools' },
  baby: { to: '/baby', icon: Baby, label: 'Baby' },
  family: { to: '/family', icon: HeartHandshake, label: 'Family' },
}

export const ALL_NAV_KEYS = Object.keys(NAV_ITEMS) as NavItemKey[]

// Sections shown in the mobile "More" grid. Users can customize these (stored
// in user_settings.more_sections); this is the layout used until they do.
export type MoreSection = { id: string; title: string; items: NavItemKey[] }

export const DEFAULT_MORE_SECTIONS: MoreSection[] = [
  { id: 'leisure', title: 'Leisure', items: ['climbing', 'reading', 'runescape', 'workout', 'games'] },
  { id: 'money', title: 'Money', items: ['wealth', 'converter', 'stocks'] },
  { id: 'other', title: 'Everything else', items: [] },
]

export const MORE_SECTIONS_CHANGED_EVENT = 'more-sections-changed'

// Normalizes a stored layout against the pages that currently belong in "More":
// drops unknown/duplicate/bottom-bar keys, and appends any page not placed in a
// section (e.g. one added to the app later) to the last section.
export function resolveMoreSections(stored: MoreSection[] | null | undefined, moreKeys: NavItemKey[]): MoreSection[] {
  const sections = (stored && stored.length > 0 ? stored : DEFAULT_MORE_SECTIONS).map(s => ({ ...s, items: [] as NavItemKey[] }))
  const source = stored && stored.length > 0 ? stored : DEFAULT_MORE_SECTIONS
  const placed = new Set<NavItemKey>()
  source.forEach((s, i) => {
    for (const key of s.items) {
      if (moreKeys.includes(key) && !placed.has(key)) {
        placed.add(key)
        sections[i].items.push(key)
      }
    }
  })
  const last = sections[sections.length - 1]
  for (const key of moreKeys) if (!placed.has(key)) last.items.push(key)
  return sections
}

export const DEFAULT_BOTTOM_NAV_ITEMS: NavItemKey[] = ['todos', 'calendar', 'files']

// The bottom bar holds Home, up to this many pages, and More. It can hold fewer (even none).
export const MAX_BOTTOM_NAV_ITEMS = 3

export const BOTTOM_NAV_ITEMS_CHANGED_EVENT = 'bottom-nav-items-changed'

export function isNavItemKey(value: string): value is NavItemKey {
  return (ALL_NAV_KEYS as string[]).includes(value)
}

// Reads what's stored in user_settings.bottom_nav_items. Anything that isn't a list means the user never chose,
// so the default applies; an empty list is a real choice (no pages next to Home) and is kept. Unknown and
// repeated keys are dropped and the list is capped, so it never ends up longer than the bar has room for.
export function normalizeBottomNavItems(stored: unknown): NavItemKey[] {
  if (!Array.isArray(stored)) return [...DEFAULT_BOTTOM_NAV_ITEMS]
  const keys = stored.filter((k): k is NavItemKey => typeof k === 'string' && isNavItemKey(k))
  return [...new Set(keys)].slice(0, MAX_BOTTOM_NAV_ITEMS)
}

// Applies a choice made in slot `index` of the bottom bar settings (`null` = "None"). The list stays packed,
// so no gap is left in the bar: clearing a slot shifts the later pages up, and picking a page for an empty slot
// appends it.
export function setBottomNavSlot(items: NavItemKey[], index: number, key: NavItemKey | null): NavItemKey[] {
  if (key === null) return items.filter((_, i) => i !== index)
  if (index < items.length) return items.map((k, i) => (i === index ? key : k))
  return [...items, key].slice(0, MAX_BOTTOM_NAV_ITEMS)
}
