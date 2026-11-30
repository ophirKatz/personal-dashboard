import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Plus, Users } from 'lucide-react'
import { Button } from '../components/ui/button'
import { cn } from '../utils'
import BabyTracker from '../features/baby/BabyTracker'
import FamilySetup from '../features/baby/FamilySetup'
import { ageLabel } from '../features/baby/babyEvents'
import { pickBaby, saveBabyId, savedBabyId } from '../features/baby/familyLogic'
import { useFamily } from '../features/baby/useFamily'
import { useNow } from '../features/baby/useNow'

const SUBTITLE = 'Feeds, diapers and sleep, shared with your partner'

// One baby's log at a time. Who is in the family, and which babies it has, is managed on the Family page.
export default function Baby() {
  const { state, reload, reloadMembers } = useFamily()
  const [searchParams, setSearchParams] = useSearchParams()
  const now = useNow(60_000)

  const babies = state.status === 'ready' ? state.babies : []
  const baby = state.status === 'ready' ? pickBaby(babies, searchParams.get('baby'), savedBabyId()) : null

  // Remember the baby being looked at, so /baby opens on it next time.
  const shownId = baby?.id
  useEffect(() => {
    if (shownId) saveBabyId(shownId)
  }, [shownId])

  function chooseBaby(id: string) {
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev)
        next.set('baby', id)
        return next
      },
      { replace: true },
    )
  }

  return (
    <div className="mx-auto max-w-2xl p-4">
      <div className="mb-6 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold">{baby ? baby.name : 'Baby'}</h1>
          <p className="text-sm text-muted-foreground">{baby ? (ageLabel(baby.birth_date, new Date(now)) ?? SUBTITLE) : SUBTITLE}</p>
        </div>
        {state.status === 'ready' && state.current && (
          <Button asChild variant="outline" size="sm" className="mt-1 shrink-0 rounded-lg">
            <Link to="/family">
              <Users className="h-3.5 w-3.5" /> Family
            </Link>
          </Button>
        )}
      </div>

      {state.status === 'loading' && (
        <div className="flex justify-center pt-16">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      )}

      {state.status === 'error' && (
        <div className="mx-auto max-w-xs space-y-3 pt-16 text-center">
          <p className="font-medium">Couldn't load the baby tracker</p>
          <button type="button" onClick={reload} className="rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-accent">
            Try again
          </button>
        </div>
      )}

      {state.status === 'ready' && !state.current && <FamilySetup suggestedName={state.suggestedName} onCreated={reload} />}

      {state.status === 'ready' && state.current && !baby && (
        <div className="mx-auto max-w-xs space-y-3 pt-12 text-center">
          <p className="font-medium">No babies in {state.current.family.name} yet</p>
          <p className="text-sm text-muted-foreground">
            {state.current.role === 'parent' ? 'Add a baby to start logging.' : 'A parent needs to add a baby first.'}
          </p>
          {state.current.role === 'parent' && (
            <Button asChild className="rounded-xl">
              <Link to="/family">
                <Plus className="h-4 w-4" /> Add a baby
              </Link>
            </Button>
          )}
        </div>
      )}

      {state.status === 'ready' && state.current && baby && (
        <>
          {babies.length > 1 && (
            <div className="-mt-2 mb-5 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Baby">
              {babies.map(b => (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={b.id === baby.id}
                  onClick={() => chooseBaby(b.id)}
                  className={cn(
                    'min-h-9 shrink-0 whitespace-nowrap rounded-full border px-4 text-sm',
                    b.id === baby.id ? 'border-primary bg-primary/10 font-semibold text-foreground' : 'border-border text-muted-foreground',
                  )}
                >
                  {b.name}
                </button>
              ))}
            </div>
          )}
          <BabyTracker
            key={baby.id}
            baby={baby}
            babies={babies}
            role={state.current.role}
            userId={state.userId}
            members={state.members}
            onReloadMembers={reloadMembers}
          />
        </>
      )}
    </div>
  )
}
