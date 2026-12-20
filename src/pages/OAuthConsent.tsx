import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { supabase } from '../supabase'
import { Button } from '../components/ui/button'
import { authorizationIdFromSearch, isSafeRedirect } from '../features/oauth/consent'

type Details = { authorizationId: string; clientName: string; redirectUri: string }
type State =
  | { kind: 'loading' }
  | { kind: 'ask'; details: Details }
  | { kind: 'error'; message: string }

// Where Supabase Auth sends people to approve an app that wants into their account (Settings in the
// Supabase dashboard: Authentication > OAuth Server > Authorization path). Today that is Claude, through MCP.
export default function OAuthConsent() {
  const { search } = useLocation()
  const authorizationId = authorizationIdFromSearch(search)
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [busy, setBusy] = useState(false)

  function go(url: string) {
    if (isSafeRedirect(url)) window.location.assign(url)
    else setState({ kind: 'error', message: 'The app asked to be sent somewhere unsafe, so nothing was approved.' })
  }

  useEffect(() => {
    if (!authorizationId) {
      setState({ kind: 'error', message: 'This link is missing its authorization request. Start the connection again from the app.' })
      return
    }
    let cancelled = false
    supabase.auth.oauth.getAuthorizationDetails(authorizationId).then(({ data, error }) => {
      if (cancelled) return
      if (error || !data) {
        setState({ kind: 'error', message: 'This authorization request is invalid or has expired. Start the connection again from the app.' })
      } else if ('authorization_id' in data) {
        setState({ kind: 'ask', details: { authorizationId: data.authorization_id, clientName: data.client.name || 'An app', redirectUri: data.redirect_uri } })
      } else {
        go(data.redirect_url) // already approved earlier
      }
    })
    return () => { cancelled = true }
  }, [authorizationId])

  async function decide(approve: boolean) {
    if (state.kind !== 'ask') return
    setBusy(true)
    const id = state.details.authorizationId
    const { data, error } = approve ? await supabase.auth.oauth.approveAuthorization(id) : await supabase.auth.oauth.denyAuthorization(id)
    if (error || !data) {
      setBusy(false)
      setState({ kind: 'error', message: 'Could not record your answer. Start the connection again from the app.' })
      return
    }
    go(data.redirect_url)
  }

  return (
    <div className="mx-auto max-w-sm space-y-6 px-4 pt-16 text-center">
      <ShieldCheck className="mx-auto h-10 w-10 text-primary" />
      {state.kind === 'loading' && <p className="text-sm text-muted-foreground">Checking the request…</p>}
      {state.kind === 'error' && <p className="text-sm text-destructive">{state.message}</p>}
      {state.kind === 'ask' && (
        <>
          <div className="space-y-2">
            <h1 className="text-xl font-bold">Connect {state.details.clientName}?</h1>
            <p className="text-sm text-muted-foreground">
              {state.details.clientName} will be able to read, add, change and delete your tasks and calendar events. You can revoke access later from your Supabase auth settings.
            </p>
            <p className="break-all text-xs text-muted-foreground">Returns to {state.details.redirectUri}</p>
          </div>
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1 rounded-xl" disabled={busy} onClick={() => decide(false)}>Deny</Button>
            <Button className="flex-1 rounded-xl" disabled={busy} onClick={() => decide(true)}>Allow</Button>
          </div>
        </>
      )}
    </div>
  )
}
