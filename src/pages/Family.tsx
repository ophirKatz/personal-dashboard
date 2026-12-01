import { Link } from 'react-router-dom'
import { Button } from '../components/ui/button'
import { cn } from '../utils'
import FamilySetup from '../features/baby/FamilySetup'
import BabiesSection from '../features/baby/family/BabiesSection'
import FamilySettingsSection from '../features/baby/family/FamilySettingsSection'
import InviteSection from '../features/baby/family/InviteSection'
import PeopleSection from '../features/baby/family/PeopleSection'
import { useFamily } from '../features/baby/useFamily'
import { useModules } from '../features/modules/useModules'
import { useNow } from '../features/baby/useNow'

// The top level: who is in the family, which babies it has, and what applies to all of it. Each
// baby's log and history live on the Baby page.
export default function Family() {
  const { state, reload, refresh, selectFamily } = useFamily()
  // Invites are the optional part of the page; the people and babies are the module itself.
  const sharingOn = useModules().featureOn('baby.sharing')
  const now = useNow(60_000)

  const current = state.status === 'ready' ? state.current : null
  const isParent = current?.role === 'parent'

  return (
    <div className="mx-auto max-w-2xl p-4">
      <div className="mb-6 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold">{current ? current.family.name : 'Family'}</h1>
          <p className="text-sm text-muted-foreground">The people and babies you log for, together</p>
        </div>
        {current && (
          <Button asChild variant="outline" size="sm" className="mt-1 shrink-0 rounded-lg">
            <Link to="/baby">Open log</Link>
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

          {isParent && sharingOn && <InviteSection familyId={current.family.id} familyName={current.family.name} now={now} />}

          <BabiesSection familyId={current.family.id} babies={state.babies} isParent={isParent} now={now} onChanged={refresh} />

          {isParent && <FamilySettingsSection key={current.family.id} familyId={current.family.id} familyName={current.family.name} onChanged={refresh} />}

          <p className="px-1 text-xs text-muted-foreground">
            Only the people listed above can see these babies and their logs. There is no public link to them, and the invite links
            only add a person once.
          </p>
        </div>
      )}
    </div>
  )
}
