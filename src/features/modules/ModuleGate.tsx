import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { PowerOff } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { getFeature, getModule, type FeatureKey, type ModuleId } from '../../lib/modules'
import { enableModule } from './moduleStore'
import { useModules } from './useModules'

/**
 * Shows a page only while its module (and feature, if it names one) is on. Otherwise it says so and offers to
 * switch it back on: a bookmark, a notification or a Shortcut can still land on a page that has been switched off.
 */
export default function ModuleGate({ module, feature, children }: { module: ModuleId; feature?: FeatureKey; children: ReactNode }) {
  const { ready, moduleOn, featureOn } = useModules()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  // Not known yet: say nothing rather than flash a page that is about to be hidden.
  if (!ready) {
    return (
      <div className="flex justify-center pt-20">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (moduleOn(module) && (!feature || featureOn(feature))) return <>{children}</>

  const name = !moduleOn(module) || !feature ? getModule(module).label : getFeature(feature).label

  async function turnOn() {
    setBusy(true)
    setFailed(false)
    try {
      await enableModule(module, feature)
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }

  return (
    <div className="p-4 max-w-md mx-auto pt-20 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <PowerOff className="h-6 w-6" />
      </div>
      <h1 className="text-xl font-bold">{name} is switched off</h1>
      <p className="text-sm text-muted-foreground mt-1">Nothing is lost. Turn it back on to use it again.</p>
      {failed && <p className="text-sm text-destructive mt-3">Couldn't turn it on. Try again.</p>}
      <div className="mt-6 flex flex-col gap-2">
        <Button onClick={turnOn} disabled={busy}>{busy ? 'Turning on…' : `Turn on ${name}`}</Button>
        <Button asChild variant="ghost">
          <Link to="/">Back home</Link>
        </Button>
      </div>
    </div>
  )
}
