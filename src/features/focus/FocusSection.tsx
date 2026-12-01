import { useEffect, useState } from 'react'
import { RefreshCw, Sparkles } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { supabase } from '../../supabase'
import type { FocusSummary } from '../../supabase'
import { getAutoGenerateFocusSummariesOnChange, getDefaultFocusPeriod } from '../../lib/userSettings'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../../components/ui/tabs'
import { parseFocusSummary } from './parseFocusSummary'
import { useModules } from '../modules/useModules'
import FocusCardView from './FocusCardView'

type Period = 'today' | 'week'

export default function FocusSection() {
  const [summaries, setSummaries] = useState<Record<Period, FocusSummary | null>>({ today: null, week: null })
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState<Period | null>(null)
  const [chosenTab, setTab] = useState<Period>('week')
  // Each summary is its own feature; the tab shown is the chosen one unless that was switched off.
  const { featureOn } = useModules()
  const periods: Period[] = [...(featureOn('focus.today') ? ['today' as const] : []), ...(featureOn('focus.week') ? ['week' as const] : [])]
  const tab: Period | undefined = periods.includes(chosenTab) ? chosenTab : periods[0]
  const [autoGenerate, setAutoGenerate] = useState<Record<Period, boolean> | null>(null)

  async function load() {
    const { data } = await supabase.from('focus_summaries').select('*').in('period', ['today', 'week'])
    const next: Record<Period, FocusSummary | null> = { today: null, week: null }
    for (const row of (data ?? []) as FocusSummary[]) {
      next[row.period] = row
    }
    setSummaries(next)
    setLoading(false)
  }

  useEffect(() => {
    load()
    Promise.all([getAutoGenerateFocusSummariesOnChange('today'), getAutoGenerateFocusSummariesOnChange('week')]).then(
      ([today, week]) => setAutoGenerate({ today, week }),
    )
    getDefaultFocusPeriod().then(setTab)
  }, [])

  async function refresh(period: Period) {
    setRefreshing(period)
    await supabase.functions.invoke('generate-focus-summary', { body: { period } })
    await load()
    setRefreshing(null)
  }

  // Auto-generate on first load (or on switching to a tab) if no cached summary exists yet,
  // unless the user disabled auto-generation in Settings (manual refresh always still works).
  useEffect(() => {
    if (tab && !loading && autoGenerate?.[tab] && !summaries[tab] && refreshing !== tab) {
      refresh(tab)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, tab, autoGenerate])

  function renderContent(period: Period) {
    const summary = summaries[period]
    const isRefreshing = refreshing === period
    const updatedAt = summary?.generated_at && (
      <p className="text-xs text-muted-foreground">
        Updated {formatDistanceToNow(new Date(summary.generated_at), { addSuffix: true })}
      </p>
    )

    if (loading || (isRefreshing && !summary)) {
      return (
        <div className="p-3.5 bg-card border border-border rounded-xl flex items-center gap-2 text-sm text-muted-foreground">
          <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin shrink-0" />
          Generating your focus summary…
        </div>
      )
    }

    if (summary?.status === 'error' && !summary.summary) {
      return (
        <div className="p-3.5 bg-card border border-border rounded-xl">
          <p className="text-sm text-destructive">Couldn't generate a summary. Try the refresh button.</p>
        </div>
      )
    }

    if (!summary?.summary) {
      return (
        <div className="p-3.5 bg-card border border-border rounded-xl">
          <p className="text-sm text-muted-foreground">No summary yet.</p>
        </div>
      )
    }

    const payload = parseFocusSummary(summary.summary)

    if (payload?.type === 'cards') {
      return (
        <div className="space-y-2">
          {payload.note && (
            <div className="flex items-start gap-2 px-0.5">
              <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <p className="text-sm leading-relaxed">{payload.note}</p>
            </div>
          )}
          {payload.cards.length === 0 ? (
            <div className="p-3.5 bg-card border border-border rounded-xl">
              <p className="text-sm text-muted-foreground">Nothing to focus on.</p>
            </div>
          ) : (
            payload.cards.map((card, i) => <FocusCardView key={i} card={card} />)
          )}
          {updatedAt}
        </div>
      )
    }

    return (
      <div className="p-3.5 bg-card border border-border rounded-xl space-y-2">
        <div className="flex items-start gap-2">
          <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <p className="text-sm whitespace-pre-line leading-relaxed">{payload?.type === 'text' ? payload.text : ''}</p>
        </div>
        {updatedAt}
      </div>
    )
  }

  if (!tab) return null

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">Focus</h2>
        <button
          onClick={() => refresh(tab)}
          disabled={refreshing === tab}
          className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground disabled:opacity-40"
          title="Regenerate"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing === tab ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <Tabs value={tab} onValueChange={v => setTab(v as Period)}>
        {periods.length > 1 && (
          <TabsList>
            <TabsTrigger value="today">Tomorrow</TabsTrigger>
            <TabsTrigger value="week">This Week</TabsTrigger>
          </TabsList>
        )}
        {periods.includes('today') && (
          <TabsContent value="today" className="mt-3">
            {renderContent('today')}
          </TabsContent>
        )}
        {periods.includes('week') && (
          <TabsContent value="week" className="mt-3">
            {renderContent('week')}
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}
