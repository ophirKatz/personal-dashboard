import { Link } from 'react-router-dom'
import { Button } from '../components/ui/button'
import { cn } from '../utils'
import BabiesSection from '../features/baby/BabiesSection'
import { useBabies } from '../features/baby/useBabies'
import { useNow } from '../features/baby/useNow'
import FamilySetup from '../features/family/FamilySetup'
import { isAdmin } from '../features/family/familyTypes'
import FamilySettingsSection from '../features/family/sections/FamilySettingsSection'
import FamilyListsSection from '../features/shopping/FamilyListsSection'
import InviteSection from '../features/family/sections/InviteSection'
import PeopleSection from '../features/family/sections/PeopleSection'
import { useFamily } from '../features/family/useFamily'
import { useModules } from '../features/modules/useModules'

// The family: who is in it, how to invite more people, and what it shares (each feature that shares
// with the family adds its own section while it is switched on).
export default function Family() {
  const { state, reload, refresh, selectFamily } = useFamily()
  const { moduleOn, featureOn } = useModules()
  const sharingOn = featureOn('family.sharing')
  const babyOn = moduleOn('baby')
  const familyListsOn = featureOn('shopping.familyLists')
  const now = useNow(60_000)

  const current = state.status === 'ready' ? state.current : null
  const admin = isAdmin(current?.role)
  // Only load the babies while the Baby module is on.
  const babies = useBabies(babyOn ? (current?.family.id ?? null) : null)

  return (
    <div className="mx-auto max-w-2xl p-4">
      <div className="mb-6 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold">{current ? current.family.name : 'Family'}</h1>
          <p className="text-sm text-muted-foreground">The people you share with, and what you share</p>
        </div>
        {current && babyOn && (
          <Button asChild variant="outline" size="sm" className="mt-1 shrink-0 rounded-lg">
            <Link to="/baby">Baby log</Link>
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
          <p className="font-medium">Couldn't load your family</p>
          <button type="button" onClick={reload} className="rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-accent">
            Try again
          </button>
        </div>
      )}

      {state.status === 'ready' && !current && <FamilySetup suggestedName={state.suggestedName} onCreated={reload} />}

      {state.status === 'ready' && current && (
        <div className="space-y-6">
          {state.families.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Family">
              {state.families.map(f => (
                <button
                  key={f.family.id}
                  type="button"
                  aria-pressed={f.family.id === current.family.id}
                  onClick={() => selectFamily(f.family.id)}
                  className={cn(
                    'min-h-9 shrink-0 whitespace-nowrap rounded-full border px-4 text-sm',
                    f.family.id === current.family.id ? 'border-primary bg-primary/10 font-semibold' : 'border-border text-muted-foreground',
                  )}
                >
                  {f.family.name}
                </button>
              ))}
            </div>
          )}

          <PeopleSection
            familyId={current.family.id}
            userId={state.userId}
            role={current.role}
            members={state.members}
            onChanged={refresh}
            onLeft={reload}
          />

          {admin && sharingOn && <InviteSection familyId={current.family.id} familyName={current.family.name} now={now} />}

          {familyListsOn && <FamilyListsSection key={`lists-${current.family.id}`} familyId={current.family.id} />}

          {babyOn && babies.state.status === 'ready' && (
            <BabiesSection familyId={current.family.id} babies={babies.state.babies} now={now} onChanged={babies.refresh} />
          )}

          {admin && <FamilySettingsSection key={current.family.id} familyId={current.family.id} familyName={current.family.name} onChanged={refresh} />}

          <p className="px-1 text-xs text-muted-foreground">
            Only the people listed above can see what this family shares. There is no public link to it, and each invite link
            only adds one person.
          </p>
        </div>
      )}
    </div>
  )
}
