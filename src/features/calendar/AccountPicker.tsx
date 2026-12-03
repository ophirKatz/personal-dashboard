import { useState } from 'react'
import { cn } from '../../utils'
import { haptic } from '../../lib/haptics'
import type { GoogleAccount } from '../../lib/googleAccounts'

const STORAGE_KEY = 'calendar.newEventAccount'

function remembered(): string | null {
  try { return localStorage.getItem(STORAGE_KEY) } catch { return null }
}

// Which Google account a new event is added to. `accounts` has the primary one first, which is where
// it starts; the last pick is remembered on this device. Null with a single account: the server uses the primary.
export function useNewEventAccount(accounts: GoogleAccount[]): { accountId: string | null; setAccountId: (id: string) => void } {
  const [picked, setPicked] = useState<string | null>(remembered)
  const accountId = accounts.length < 2 ? null : accounts.find(a => a.id === picked)?.id ?? accounts[0].id
  function setAccountId(id: string) {
    setPicked(id)
    try { localStorage.setItem(STORAGE_KEY, id) } catch { /* the choice just isn't remembered */ }
  }
  return { accountId, setAccountId }
}

// Chips for choosing which connected Google account the event goes to. Not shown with a single account.
export default function AccountPicker({ accounts, value, onChange, className }: { accounts: GoogleAccount[]; value: string | null; onChange: (id: string) => void; className?: string }) {
  if (accounts.length < 2) return null
  return (
    <div role="radiogroup" aria-label="Google account" data-testid="account-picker" className={cn('flex flex-wrap gap-2', className)}>
      {accounts.map(account => {
        const on = account.id === value
        return (
          <button
            key={account.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => { haptic('selection'); onChange(account.id) }}
            className={cn(
              'flex min-h-9 max-w-full items-center gap-2 rounded-full border px-3 text-sm transition-colors',
              on ? 'border-primary bg-primary/10 font-medium' : 'border-input text-muted-foreground hover:bg-accent',
            )}
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: account.color }} />
            <span className="truncate">{account.email}</span>
          </button>
        )
      })}
    </div>
  )
}
