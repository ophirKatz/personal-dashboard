import { supabase } from '../supabase'
import { resolveTodaySectionsOrder, type TodaySectionKey } from './todaySections'
import { DEFAULT_TOMORROW_BANNER_SETTINGS, normalizeTime, type TomorrowBannerSettings } from './tomorrowBanner'
import { normalizeDisplayName } from './greeting'
import { DEFAULT_BOTTOM_NAV_ITEMS, isNavItemKey, type MoreSection, type NavItemKey } from './navItems'
import { DEFAULT_LOCKED_PAGES, DEFAULT_LOCK_CODE, isValidCode, normalizeLockCode, normalizeLockedPages } from './pageLock'
import { resolveModuleConfig, resolveSlotAssignments, type ModuleConfig, type SlotAssignments } from './modules'

export type FocusPeriod = 'today' | 'week'

const DAILY_COLUMN: Record<FocusPeriod, 'auto_generate_focus_summaries_daily_today' | 'auto_generate_focus_summaries_daily_week'> = {
  today: 'auto_generate_focus_summaries_daily_today',
  week: 'auto_generate_focus_summaries_daily_week',
}

const ON_CHANGE_COLUMN: Record<FocusPeriod, 'auto_generate_focus_summaries_on_change_today' | 'auto_generate_focus_summaries_on_change_week'> = {
  today: 'auto_generate_focus_summaries_on_change_today',
  week: 'auto_generate_focus_summaries_on_change_week',
}

export async function getAutoGenerateFocusSummariesDaily(period: FocusPeriod): Promise<boolean> {
  const column = DAILY_COLUMN[period]
  const { data } = await supabase.from('user_settings').select(column).maybeSingle()
  return (data as Record<string, boolean> | null)?.[column] ?? true
}

export async function setAutoGenerateFocusSummariesDaily(period: FocusPeriod, enabled: boolean): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const column = DAILY_COLUMN[period]
  await supabase.from('user_settings').upsert({ user_id: user.id, [column]: enabled })
}

export async function getAutoGenerateFocusSummariesOnChange(period: FocusPeriod): Promise<boolean> {
  const column = ON_CHANGE_COLUMN[period]
  const { data } = await supabase.from('user_settings').select(column).maybeSingle()
  return (data as Record<string, boolean> | null)?.[column] ?? true
}

export async function setAutoGenerateFocusSummariesOnChange(period: FocusPeriod, enabled: boolean): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const column = ON_CHANGE_COLUMN[period]
  await supabase.from('user_settings').upsert({ user_id: user.id, [column]: enabled })
}

export async function getShowFocusSection(): Promise<boolean> {
  const { data } = await supabase.from('user_settings').select('show_focus_section').maybeSingle()
  return data?.show_focus_section ?? true
}

export async function setShowFocusSection(show: boolean): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  await supabase.from('user_settings').upsert({ user_id: user.id, show_focus_section: show })
}

export async function getDefaultFocusPeriod(): Promise<'today' | 'week'> {
  const { data } = await supabase.from('user_settings').select('default_focus_period').maybeSingle()
  return data?.default_focus_period ?? 'week'
}

export async function setDefaultFocusPeriod(period: 'today' | 'week'): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  await supabase.from('user_settings').upsert({ user_id: user.id, default_focus_period: period })
}

export async function getBottomNavItems(): Promise<NavItemKey[]> {
  const { data } = await supabase.from('user_settings').select('bottom_nav_items').maybeSingle()
  const stored = (data?.bottom_nav_items ?? []).filter(isNavItemKey)
  return stored.length === 3 ? stored : DEFAULT_BOTTOM_NAV_ITEMS
}

export async function setBottomNavItems(items: NavItemKey[]): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  await supabase.from('user_settings').upsert({ user_id: user.id, bottom_nav_items: items })
}

export async function getMoreSections(): Promise<MoreSection[] | null> {
  const { data } = await supabase.from('user_settings').select('more_sections').maybeSingle()
  const stored = data?.more_sections
  if (!Array.isArray(stored)) return null
  return stored
    .filter(s => s && typeof s.id === 'string' && typeof s.title === 'string' && Array.isArray(s.items))
    .map(s => ({ id: s.id, title: s.title, items: s.items.filter(isNavItemKey) }))
}

// Passing null resets to the default layout.
export async function setMoreSections(sections: MoreSection[] | null): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  await supabase.from('user_settings').upsert({ user_id: user.id, more_sections: sections })
}

export async function getTomorrowBannerSettings(): Promise<TomorrowBannerSettings> {
  const { data } = await supabase
    .from('user_settings')
    .select('tomorrow_banner_start, tomorrow_banner_end, tomorrow_banner_dismissed_at')
    .maybeSingle()
  return {
    start: normalizeTime(data?.tomorrow_banner_start, DEFAULT_TOMORROW_BANNER_SETTINGS.start),
    end: normalizeTime(data?.tomorrow_banner_end, DEFAULT_TOMORROW_BANNER_SETTINGS.end),
    dismissedAt: data?.tomorrow_banner_dismissed_at ?? null,
  }
}

export async function setTomorrowBannerTimes(start: string, end: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  await supabase.from('user_settings').upsert({ user_id: user.id, tomorrow_banner_start: start, tomorrow_banner_end: end })
}

export async function dismissTomorrowBanner(at: Date): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  await supabase.from('user_settings').upsert({ user_id: user.id, tomorrow_banner_dismissed_at: at.toISOString() })
}

export async function getTodaySectionsOrder(): Promise<TodaySectionKey[]> {
  const { data } = await supabase.from('user_settings').select('today_sections_order').maybeSingle()
  return resolveTodaySectionsOrder(data?.today_sections_order)
}

export async function setTodaySectionsOrder(order: TodaySectionKey[] | null): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  await supabase.from('user_settings').upsert({ user_id: user.id, today_sections_order: order })
}

export type LockSettings = { code: string; lockedPages: NavItemKey[] }

// Unlike the getters above, the page lock must not quietly fall back to
// defaults when the read fails - that would unlock everything - so errors throw.
export async function getLockSettings(): Promise<LockSettings> {
  const { data, error } = await supabase.from('user_settings').select('lock_code, locked_pages').maybeSingle()
  if (error) throw error
  // No settings row yet: the column defaults apply (code 0000, Wealth locked).
  if (!data) return { code: DEFAULT_LOCK_CODE, lockedPages: DEFAULT_LOCKED_PAGES }
  return { code: normalizeLockCode(data.lock_code), lockedPages: normalizeLockedPages(data.locked_pages) }
}

export async function setLockedPages(pages: NavItemKey[]): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not signed in')
  const { error } = await supabase.from('user_settings').upsert({ user_id: user.id, locked_pages: pages })
  if (error) throw error
}

export async function setLockCode(code: string): Promise<void> {
  if (!isValidCode(code)) throw new Error('The code must be 4 digits')
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not signed in')
  const { error } = await supabase.from('user_settings').upsert({ user_id: user.id, lock_code: code })
  if (error) throw error
}

/** The name the home page greets you with, or null if none is set (nothing is shown then). */
export async function getDisplayName(): Promise<string | null> {
  const { data, error } = await supabase.from('user_settings').select('display_name').maybeSingle()
  if (error) throw error
  return normalizeDisplayName(data?.display_name)
}

/** Saves the greeting name. A blank one clears it. */
export async function setDisplayName(name: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not signed in')
  const { error } = await supabase.from('user_settings').upsert({ user_id: user.id, display_name: normalizeDisplayName(name) })
  if (error) throw error
}

export type ModuleSettings = { config: ModuleConfig; slots: SlotAssignments }

// Null when the read fails, so the caller keeps what it already has instead of mistaking an error for
// "everything is on". No row yet is not a failure: it means the defaults.
export async function getModuleSettings(): Promise<ModuleSettings | null> {
  const { data, error } = await supabase.from('user_settings').select('module_config, dashboard_slots').maybeSingle()
  if (error) return null
  return { config: resolveModuleConfig(data?.module_config), slots: resolveSlotAssignments(data?.dashboard_slots) }
}

// These throw on failure: the caller shows the change right away and has to undo it if it didn't save.
export async function setModuleConfig(config: ModuleConfig): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not signed in')
  const { error } = await supabase.from('user_settings').upsert({ user_id: user.id, module_config: config })
  if (error) throw error
}

export async function setDashboardSlots(slots: SlotAssignments): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not signed in')
  const { error } = await supabase.from('user_settings').upsert({ user_id: user.id, dashboard_slots: slots })
  if (error) throw error
}
