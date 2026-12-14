import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, X } from 'lucide-react'
import type { WealthGoal, WealthItem } from '../supabase'
import { Fab } from '../components/ui/fab'
import { cn, today } from '../utils'
import AccountsList from '../features/wealth/AccountsList'
import AddItemDrawer from '../features/wealth/AddItemDrawer'
import EditItemDrawer from '../features/wealth/EditItemDrawer'
import GoalsList from '../features/wealth/GoalsList'
import NetWorthChart from '../features/wealth/NetWorthChart'
import WealthGoalDrawer from '../features/wealth/WealthGoalDrawer'
import ShareWealthBanner from '../features/wealth/ShareWealthBanner'
import WealthSummary from '../features/wealth/WealthSummary'
import { useModules } from '../features/modules/useModules'
import { useFamily } from '../features/family/useFamily'
import { NOTHING_UNSHARED, loadIlsRates, loadWealth } from '../features/wealth/data'
import type { UnsharedWealth, WealthData } from '../features/wealth/data'
import {
  buildNetWorthSeries,
  buildOwnerOptions,
  filterByOwner,
  groupByCategory,
  itemValues,
  parseOwnerFilter,
  snapshotsForItem,
  sumIls,
  totalsByOwner,
  unconvertedCount,
  usedOwnerKeys,
} from '../features/wealth/wealth'
import type { IlsRates, OwnerFilter } from '../features/wealth/wealth'
import { Button } from '../components/ui/button'

type Tab = 'accounts' | 'goals' | 'trend'

const TABS: { key: Tab; label: string }[] = [
  { key: 'accounts', label: 'Accounts' },
  { key: 'goals', label: 'Goals' },
  { key: 'trend', label: 'Trend' },
]

function parseTab(raw: string | null): Tab {
  return TABS.some(t => t.key === raw) ? (raw as Tab) : 'accounts'
}

const EMPTY: WealthData = { items: [], snapshots: [], goals: [] }

function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { key: T; label: string }[]
  value: T
  onChange: (next: T) => void
  label: string
}) {
  return (
    <div className="flex gap-1 overflow-x-auto rounded-xl bg-muted p-1" role="group" aria-label={label}>
      {options.map(o => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          onClick={() => onChange(o.key)}
          className={cn(
            'flex-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-medium transition-colors',
            value === o.key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Waits for the family (the data's owner), then shows the page for it. */
export default function Wealth() {
  const { state: family, reload } = useFamily()

  if (family.status === 'loading') {
    return <div className="flex justify-center py-12"><div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" /></div>
  }
  if (family.status === 'error') {
    // Writing without knowing the family would put the data in the wrong place, so don't guess.
    return (
      <div className="mx-auto max-w-xs space-y-3 px-4 pt-20 text-center">
        <p className="font-medium">Couldn't load your family</p>
        <p className="text-sm text-muted-foreground">Wealth belongs to your family, so it can't open until that loads.</p>
        <Button variant="outline" className="rounded-xl" onClick={reload}>Try again</Button>
      </div>
    )
  }
  return (
    <WealthPage
      userId={family.userId}
      familyId={family.current?.family.id ?? null}
      familyName={family.current?.family.name ?? ''}
      members={family.members}
    />
  )
}

type PageProps = {
  userId: string
  /** The family the wealth belongs to; null for someone who isn't in one. */
  familyId: string | null
  familyName: string
  members: { user_id: string; display_name: string; removed_at: string | null }[]
}

function WealthPage({ userId, familyId, familyName, members }: PageProps) {
  // Owner filter + tab live in the URL so they survive a reload.
  const [searchParams, setSearchParams] = useSearchParams()
  // Accounts are the page; Goals and Trend are features that can be switched off.
  const { featureOn } = useModules()
  const shownTabs = TABS.filter(t => t.key === 'accounts' || (t.key === 'goals' ? featureOn('wealth.goals') : featureOn('wealth.trend')))
  const parsedTab = parseTab(searchParams.get('tab'))
  const tab = shownTabs.some(t => t.key === parsedTab) ? parsedTab : 'accounts'

  const [data, setData] = useState<WealthData>(EMPTY)
  const [unshared, setUnshared] = useState<UnsharedWealth>(NOTHING_UNSHARED)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)

  const [rates, setRates] = useState<IlsRates>(null)
  const [ratesStatus, setRatesStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  const [showAddItem, setShowAddItem] = useState(false)
  const [editingItemId, setEditingItemId] = useState<string | null>(null)
  const [showAddGoal, setShowAddGoal] = useState(false)
  const [editingGoal, setEditingGoal] = useState<WealthGoal | null>(null)

  const load = useCallback(async () => {
    const { data, unshared, error } = await loadWealth(familyId)
    if (error) setError(error)
    else {
      setData(data)
      setUnshared(unshared)
    }
    setLoading(false)
  }, [familyId])

  function refreshRates() {
    setRatesStatus('loading')
    loadIlsRates().then(r => {
      setRates(r)
      setRatesStatus(r ? 'ready' : 'error')
    })
  }

  useEffect(() => { load() }, [load])
  useEffect(() => { refreshRates() }, [])

  const { items, snapshots, goals } = data
  const owners = useMemo(
    () => buildOwnerOptions(members, usedOwnerKeys(items, goals), userId),
    [members, items, goals, userId],
  )
  const owner = parseOwnerFilter(searchParams.get('owner'), owners)

  function updateParams(next: { owner?: OwnerFilter; tab?: Tab }) {
    const params = new URLSearchParams(searchParams)
    if (next.owner !== undefined) {
      if (next.owner === 'all') params.delete('owner')
      else params.set('owner', next.owner)
    }
    if (next.tab !== undefined) {
      if (next.tab === 'accounts') params.delete('tab')
      else params.set('tab', next.tab)
    }
    setSearchParams(params, { replace: true })
  }

  const todayStr = today()

  const values = useMemo(() => itemValues(items, snapshots, rates), [items, snapshots, rates])
  const visible = useMemo(() => filterByOwner(values, owner), [values, owner])
  const groups = useMemo(() => groupByCategory(visible), [visible])
  const series = useMemo(() => buildNetWorthSeries(items, snapshots, rates, owner), [items, snapshots, rates, owner])

  const hasForeign = values.some(v => v.snapshot && v.snapshot.currency !== 'ils')
  // Don't flash a partial total while rates for foreign balances are still loading.
  const totalsReady = !loading && (ratesStatus !== 'loading' || !hasForeign)
  const unconverted = ratesStatus === 'error' ? unconvertedCount(visible) : 0

  const editingItem: WealthItem | null = items.find(i => i.id === editingItemId) ?? null

  function handleItemSaved(warn?: string) {
    if (warn) setWarning(warn)
    load()
  }

  const filterOptions = [{ key: 'all', label: 'All' }, ...owners.map(o => ({ key: o.key, label: o.label }))]
  const otherPeople = members.filter(m => m.removed_at === null && m.user_id !== userId)

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 pb-28">
      <div>
        <h1 className="text-2xl font-bold">Wealth</h1>
        <p className="text-sm text-muted-foreground">Accounts, goals & net worth</p>
      </div>

      <Segmented
        label="Filter by owner"
        options={filterOptions}
        value={owner}
        onChange={o => updateParams({ owner: o })}
      />

      {familyId && unshared.accounts + unshared.goals > 0 && (
        <ShareWealthBanner familyId={familyId} familyName={familyName} unshared={unshared} others={otherPeople} onShared={load} />
      )}

      <WealthSummary owner={owner} options={owners} total={sumIls(visible)} byOwner={totalsByOwner(values)} ready={totalsReady} />

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss"><X className="h-4 w-4" /></button>
        </div>
      )}

      {warning && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-100 dark:bg-amber-500/15 p-3 text-sm text-amber-800 dark:text-amber-300">
          <span>{warning}</span>
          <button type="button" onClick={() => setWarning(null)} aria-label="Dismiss"><X className="h-4 w-4" /></button>
        </div>
      )}

      {unconverted > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-100 dark:bg-amber-500/15 p-3 text-sm text-amber-800 dark:text-amber-300">
          <span>
            Exchange rates unavailable — {unconverted} non-₪ {unconverted === 1 ? 'account is' : 'accounts are'} left out of the totals.
          </span>
          <button type="button" onClick={refreshRates} className="shrink-0 font-medium underline">Retry</button>
        </div>
      )}

      {shownTabs.length > 1 && <Segmented label="Section" options={shownTabs} value={tab} onChange={t => updateParams({ tab: t })} />}

      {loading ? (
        <div className="flex justify-center py-12"><div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" /></div>
      ) : tab === 'accounts' ? (
        <AccountsList
          groups={groups}
          owners={owners}
          hasItems={items.length > 0}
          todayStr={todayStr}
          onOpen={item => setEditingItemId(item.id)}
        />
      ) : tab === 'goals' ? (
        <GoalsList goals={goals} owners={owners} values={values} todayStr={todayStr} onOpen={setEditingGoal} />
      ) : (
        <NetWorthChart series={series} />
      )}

      {tab === 'accounts' && (
        <Fab onClick={() => setShowAddItem(true)} aria-label="Add account">
          <Plus className="h-6 w-6" />
        </Fab>
      )}
      {tab === 'goals' && (
        <Fab onClick={() => setShowAddGoal(true)} aria-label="Add goal">
          <Plus className="h-6 w-6" />
        </Fab>
      )}

      {showAddItem && (
        <AddItemDrawer
          open={showAddItem}
          onClose={() => setShowAddItem(false)}
          userId={userId}
          familyId={familyId}
          owners={owners}
          defaultOwner={owner === 'all' ? userId : owner}
          onSaved={handleItemSaved}
        />
      )}

      {editingItem && (
        <EditItemDrawer
          key={editingItem.id}
          open
          onClose={() => setEditingItemId(null)}
          userId={userId}
          item={editingItem}
          owners={owners}
          snapshots={snapshotsForItem(snapshots, editingItem.id)}
          rates={rates}
          linkedGoalCount={goals.filter(g => g.item_id === editingItem.id).length}
          onChanged={load}
        />
      )}

      {(showAddGoal || editingGoal) && (
        <WealthGoalDrawer
          key={editingGoal?.id ?? 'new'}
          open
          onClose={() => { setShowAddGoal(false); setEditingGoal(null) }}
          userId={userId}
          familyId={familyId}
          owners={owners}
          goal={editingGoal}
          defaultScope={owner === 'all' ? owners.filter(o => !o.left).map(o => o.key) : [owner]}
          items={items}
          onSaved={load}
        />
      )}
    </div>
  )
}
