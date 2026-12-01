import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { HeartHandshake, Plus, Users } from 'lucide-react'
import { Button } from '../components/ui/button'
import { cn } from '../utils'
import BabyTracker from '../features/baby/BabyTracker'
import { ageLabel } from '../features/baby/babyEvents'
import { pickBaby, saveBabyId, savedBabyId } from '../features/baby/babyLogic'
import { useBabies } from '../features/baby/useBabies'
import { useNow } from '../features/baby/useNow'
import { useFamily } from '../features/family/useFamily'

const SUBTITLE = 'Feeds, diapers and sleep, shared with your partner'

// One baby's log at a time. Who is in the family, and which babies it has, is managed on the Family page.
export default function Baby() {
  const { state: familyState, reload: reloadFamily, reloadMembers } = useFamily()
  const familyId = familyState.status === 'ready' ? (familyState.current?.family.id ?? null) : null
  const { state: babiesState, reload: reloadBabies } = useBabies(familyId)
  const [searchParams, setSearchParams] = useSearchParams()
  const now = useNow(60_000)

  // One status for the page: loading until both the family and its babies are in.
  const status =
    familyState.status === 'error' || (familyId && babiesState.status === 'error')
      ? 'error'
      : familyState.status === 'loading' || (familyId && babiesState.status === 'loading')
        ? 'loading'
        : 'ready'
  const current = familyState.status === 'ready' ? familyState.current : null
  const babies = babiesState.status === 'ready' ? babiesState.babies : []
  const baby = status === 'ready' ? pickBaby(babies, searchParams.get('baby'), savedBabyId()) : null

  function reload() {
    if (familyState.status === 'error') reloadFamily()
    else reloadBabies()
  }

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
        {status === 'ready' && current && (
          <Button asChild variant="outline" size="sm" className="mt-1 shrink-0 rounded-lg">
            <Link to="/family">
              <Users className="h-3.5 w-3.5" /> Family
            </Link>
          </Button>
        )}
      </div>

      {status === 'loading' && (
        <div className="flex justify-center pt-16">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      )}

      {status === 'error' && (
        <div className="mx-auto max-w-xs space-y-3 pt-16 text-center">
          <p className="font-medium">Couldn't load the baby tracker</p>
          <button type="button" onClick={reload} className="rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-accent">
            Try again
          </button>
        </div>
      )}

      {status === 'ready' && !current && (
        <div className="mx-auto max-w-xs space-y-3 pt-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <HeartHandshake className="h-7 w-7" />
          </div>
          <p className="font-medium">Set up your family first</p>
          <p className="text-sm text-muted-foreground">
            A baby's log is shared with your family. Create one, or open the invite link someone sent you.
          </p>
          <Button asChild className="rounded-xl">
            <Link to="/family">Set up a family</Link>
          </Button>
        </div>
      )}

      {status === 'ready' && current && !baby && (
        <div className="mx-auto max-w-xs space-y-3 pt-12 text-center">
          <p className="font-medium">No babies in {current.family.name} yet</p>
          <p className="text-sm text-muted-foreground">Add a baby to start logging.</p>
          <Button asChild className="rounded-xl">
            <Link to="/family">
              <Plus className="h-4 w-4" /> Add a baby
            </Link>
          </Button>
        </div>
      )}

      {status === 'ready' && current && familyState.status === 'ready' && baby && (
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
            userId={familyState.userId}
            members={familyState.members}
            onReloadMembers={reloadMembers}
          />
        </>
      )}
    </div>
  )
}
