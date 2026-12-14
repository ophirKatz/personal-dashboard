import { supabase } from '../../supabase'
import type { WealthGoal, WealthItem, WealthSnapshot } from '../../supabase'
import { fetchRates } from '../finance/currency'
import type { IlsRates } from './wealth'

// PostgREST returns at most 1000 rows per request, and every balance edit adds
// a snapshot, so page through them rather than silently truncating history.
const PAGE_SIZE = 1000

async function loadAllSnapshots(familyId: string | null): Promise<{ data: WealthSnapshot[]; error: string | null }> {
  const all: WealthSnapshot[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const query = supabase.from('wealth_snapshots').select('*')
    const { data, error } = await (familyId ? query.eq('family_id', familyId) : query.is('family_id', null))
      .order('recorded_on')
      .order('id')
      .range(from, from + PAGE_SIZE - 1)
    if (error) return { data: [], error: error.message }
    const rows = (data ?? []) as WealthSnapshot[]
    all.push(...rows)
    if (rows.length < PAGE_SIZE) return { data: all, error: null }
  }
}

export type WealthData = {
  items: WealthItem[]
  snapshots: WealthSnapshot[]
  goals: WealthGoal[]
}

/** Wealth recorded before families existed, still personal, waiting to be shared with the family. */
export type UnsharedWealth = {
  accounts: number
  goals: number
}

export const NOTHING_UNSHARED: UnsharedWealth = { accounts: 0, goals: 0 }

/**
 * The wealth of one family (or, with no family, the person's own). Row access is decided by the
 * database. Someone in a family also gets what is left of their personal wealth, so the page can
 * offer to share it.
 */
export async function loadWealth(
  familyId: string | null,
): Promise<{ data: WealthData; unshared: UnsharedWealth; error: string | null }> {
  const itemsQuery = supabase.from('wealth_items').select('*')
  const goalsQuery = supabase.from('wealth_goals').select('*')

  const [itemsRes, snapshotsRes, goalsRes, personalItems, personalGoals] = await Promise.all([
    (familyId ? itemsQuery.eq('family_id', familyId) : itemsQuery.is('family_id', null)).order('created_at'),
    loadAllSnapshots(familyId),
    (familyId ? goalsQuery.eq('family_id', familyId) : goalsQuery.is('family_id', null)).order('created_at'),
    familyId ? supabase.from('wealth_items').select('id').is('family_id', null) : null,
    familyId ? supabase.from('wealth_goals').select('id').is('family_id', null) : null,
  ])
  const error =
    itemsRes.error?.message ?? snapshotsRes.error ?? goalsRes.error?.message ??
    personalItems?.error?.message ?? personalGoals?.error?.message ?? null
  return {
    data: {
      items: (itemsRes.data ?? []) as WealthItem[],
      snapshots: snapshotsRes.data,
      goals: (goalsRes.data ?? []) as WealthGoal[],
    },
    unshared: { accounts: personalItems?.data?.length ?? 0, goals: personalGoals?.data?.length ?? 0 },
    error,
  }
}

/** Moves the person's personal wealth into the family, for good. Each account keeps its owner. */
export async function shareWealth(familyId: string): Promise<void> {
  const { error } = await supabase.rpc('share_wealth', { p_family_id: familyId })
  if (error) throw error
}

/** How much of each currency one shekel buys, or null if the rate service is unreachable. */
export async function loadIlsRates(): Promise<IlsRates> {
  try {
    return (await fetchRates('ils')) ?? null
  } catch {
    return null
  }
}
