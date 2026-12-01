import { CloudSun, Puzzle, Sparkles, type LucideIcon } from 'lucide-react'
import { getModule, type ModuleGroup, type ModuleId } from '../../lib/modules'
import { NAV_ITEMS } from '../../lib/navItems'

// Modules that have a page take its nav icon; the home-screen-only ones need their own.
const OWN_ICON: Partial<Record<ModuleId, LucideIcon>> = { focus: Sparkles, weather: CloudSun }

export function moduleIcon(id: ModuleId): LucideIcon {
  const nav = getModule(id).navKeys[0]
  return nav ? NAV_ITEMS[nav].icon : OWN_ICON[id] ?? Puzzle
}

export const GROUP_COLOR: Record<ModuleGroup, string> = {
  core: 'bg-zinc-500',
  productivity: 'bg-blue-500',
  people: 'bg-pink-500',
  leisure: 'bg-orange-500',
  food: 'bg-emerald-500',
  money: 'bg-teal-500',
  home: 'bg-purple-500',
}
