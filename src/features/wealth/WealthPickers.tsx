import { Banknote, Bitcoin, GraduationCap, Hourglass, House, Landmark, PiggyBank, TrendingUp, Vault, Wallet } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '../../utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select'
import { CURRENCIES } from '../finance/currency'
import { WEALTH_CATEGORIES, categoryOf } from './wealth'
import type { OwnerOption } from './wealth'

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  bank: Landmark,
  savings: PiggyBank,
  investment: TrendingUp,
  pension: Hourglass,
  study_fund: GraduationCap,
  provident_fund: Vault,
  crypto: Bitcoin,
  real_estate: House,
  cash: Banknote,
  other: Wallet,
}

export function categoryIcon(key: string): LucideIcon {
  return CATEGORY_ICONS[categoryOf(key).key]
}

const SHARED_STYLE = 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
// People take these in turn, in the order of the owner list.
const PERSON_STYLES = [
  'bg-sky-100 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300',
  'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300',
  'bg-violet-100 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300',
  'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300',
]

/** The tag shown on a card: the owner's family name, or Shared. */
export function OwnerChip({ owner, className }: { owner: OwnerOption | undefined; className?: string }) {
  const style = !owner || owner.tone < 0 ? SHARED_STYLE : PERSON_STYLES[owner.tone % PERSON_STYLES.length]
  return (
    <span className={cn('max-w-32 truncate rounded-full px-2 py-0.5 text-[11px] font-medium leading-none', style, className)}>
      {owner?.label ?? 'Former member'}
    </span>
  )
}

function pillClass(on: boolean) {
  return cn(
    'h-10 rounded-full border px-3 text-sm font-medium transition-colors',
    on
      ? 'border-primary bg-primary text-primary-foreground'
      : 'border-input bg-background text-muted-foreground hover:bg-accent',
  )
}

/** Pick exactly one owner (an account belongs to one family member, or is Shared). */
export function OwnerPicker({
  options,
  value,
  onChange,
}: {
  options: OwnerOption[]
  value: string
  onChange: (owner: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Owner">
      {options.map(o => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          onClick={() => onChange(o.key)}
          className={pillClass(value === o.key)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Pick one or more owners (a goal counts wealth from every owner selected). */
export function ScopePicker({
  options,
  value,
  onToggle,
}: {
  options: OwnerOption[]
  value: string[]
  onToggle: (owner: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Whose wealth counts">
      {options.map(o => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value.includes(o.key)}
          onClick={() => onToggle(o.key)}
          className={pillClass(value.includes(o.key))}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** The built-in account types. */
export function CategoryPicker({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Account type">
      {WEALTH_CATEGORIES.map(category => {
        const Icon = categoryIcon(category.key)
        const on = categoryOf(value).key === category.key
        return (
          <button
            key={category.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(category.key)}
            className={cn(pillClass(on), 'inline-flex items-center gap-1.5')}
          >
            <Icon className="h-3.5 w-3.5" />
            {category.label}
          </button>
        )
      })}
    </div>
  )
}

// Shekel first: it's the default and by far the most used.
const CURRENCY_OPTIONS = [...CURRENCIES].sort((a, b) => (a.code === 'ils' ? -1 : b.code === 'ils' ? 1 : 0))

export function CurrencySelect({ value, onChange, className }: { value: string; onChange: (code: string) => void; className?: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={cn('w-28 shrink-0', className)} aria-label="Currency">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-64">
        {CURRENCY_OPTIONS.map(c => (
          <SelectItem key={c.code} value={c.code}>
            {c.flag} {c.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
