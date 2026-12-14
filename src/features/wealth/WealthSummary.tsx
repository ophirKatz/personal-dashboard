import { formatMoneyRounded, ownerLabel } from './wealth'
import type { OwnerFilter, OwnerOption } from './wealth'
import { cn } from '../../utils'

type Props = {
  owner: OwnerFilter
  /** Everyone an account can belong to; people with nothing yet still show (as zero). */
  options: OwnerOption[]
  total: number
  byOwner: Record<string, number>
  /** False while exchange rates are still loading and foreign balances can't be totalled yet. */
  ready: boolean
}

export default function WealthSummary({ owner, options, total, byOwner, ready }: Props) {
  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <div>
        <p className="text-xs font-medium text-muted-foreground">
          {owner === 'all' ? 'Total wealth' : `${ownerLabel(options, owner)}'s wealth`}
        </p>
        {ready ? (
          <p className="text-3xl font-bold tabular-nums">{formatMoneyRounded(total)}</p>
        ) : (
          <div className="mt-1 h-9 w-40 animate-pulse rounded bg-muted" />
        )}
      </div>

      {owner === 'all' && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-2 border-t border-border pt-3">
          {options.map(o => (
            <div key={o.key} className="min-w-0">
              <p className="truncate text-xs text-muted-foreground">{o.label}</p>
              <p className={cn('truncate text-sm font-semibold tabular-nums', !ready && 'text-muted-foreground')}>
                {ready ? formatMoneyRounded(byOwner[o.key] ?? 0) : '—'}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
