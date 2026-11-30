import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Palette, Plus, X } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { haptic } from '../../../lib/haptics'
import {
  ACCOUNT_COLOR_PALETTE,
  connectGoogleAccount,
  disconnectGoogleAccount,
  listGoogleAccounts,
  updateAccountColor,
  type GoogleAccount,
} from '../../../lib/googleAccounts'
import { SettingsCard, SettingsPage, SettingsSection, SettingsSpinner } from '../primitives'

const GOOGLE_CONNECT_MESSAGES: Record<string, string> = {
  success: 'Google account connected.',
  denied: 'Connection was cancelled.',
  expired: 'That connection link expired. Please try again.',
  no_refresh_token: 'Google did not grant offline access. Please try again and accept all permissions.',
  error: 'Something went wrong connecting that account. Please try again.',
}

export default function AccountsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [googleAccounts, setGoogleAccounts] = useState<GoogleAccount[]>([])
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null)
  const [colorPickerId, setColorPickerId] = useState<string | null>(null)
  const [connectMessage, setConnectMessage] = useState<string | null>(null)
  const connectStatus = searchParams.get('google_connect')

  useEffect(() => {
    listGoogleAccounts().then(accounts => {
      setGoogleAccounts(accounts)
      setLoading(false)
    })
  }, [])

  useEffect(() => {
    if (!connectStatus) return
    setConnecting(false)
    setConnectMessage(connectStatus)
    const next = new URLSearchParams(searchParams)
    next.delete('google_connect')
    setSearchParams(next, { replace: true })
    // Refresh accounts list after successful connection
    if (connectStatus === 'success') {
      listGoogleAccounts().then(accounts => {
        setGoogleAccounts(accounts)
      })
    }
  }, [connectStatus])

  // If the user backs out of the Google redirect (e.g. taps the browser back
  // button) the page can be restored from the bfcache with `connecting` still
  // true, since no remount or callback redirect ever happens in that case.
  useEffect(() => {
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) setConnecting(false)
    }
    window.addEventListener('pageshow', handlePageShow)
    return () => window.removeEventListener('pageshow', handlePageShow)
  }, [])

  async function handleConnect() {
    setConnecting(true)
    setConnectMessage(null)
    haptic('selection')
    const redirected = await connectGoogleAccount()
    if (!redirected) setConnecting(false)
  }

  async function handleDisconnect(id: string) {
    setDisconnectingId(id)
    haptic('selection')
    await disconnectGoogleAccount(id)
    setGoogleAccounts(accounts => accounts.filter(a => a.id !== id))
    setDisconnectingId(null)
  }

  async function handleUpdateColor(id: string, color: string) {
    setColorPickerId(null)
    haptic('selection')
    await updateAccountColor(id, color)
    setGoogleAccounts(accounts => accounts.map(a => (a.id === id ? { ...a, color } : a)))
  }

  return (
    <SettingsPage id="accounts">
      <SettingsSection
        title="Google accounts"
        footer="Calendar events from every connected account are shown together, color-coded by account."
      >
        <SettingsCard>
          {connectMessage && (
            <p className={`text-sm mb-3 ${connectMessage === 'success' ? 'text-primary' : 'text-destructive'}`}>
              {GOOGLE_CONNECT_MESSAGES[connectMessage] ?? GOOGLE_CONNECT_MESSAGES.error}
            </p>
          )}

          {loading ? (
            <SettingsSpinner />
          ) : (
            <div className="space-y-2 mb-4">
              {googleAccounts.map((account, i) => (
                <div key={account.id} className="flex items-center gap-2 p-3 rounded-xl border border-border">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: account.color }} />
                      <p className="text-sm font-medium truncate">{account.email}</p>
                    </div>
                    {i === 0 && <p className="text-xs text-muted-foreground">Primary · also used for Tasks &amp; Drive</p>}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <div className="relative">
                      <button
                        onClick={() => setColorPickerId(colorPickerId === account.id ? null : account.id)}
                        className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
                        title="Change account color"
                      >
                        <Palette className="h-4 w-4" />
                      </button>
                      {colorPickerId === account.id && (
                        <div className="absolute top-full right-0 mt-2 p-3 bg-card border border-border rounded-lg shadow-lg z-10 grid grid-cols-3 gap-2">
                          {ACCOUNT_COLOR_PALETTE.map(color => (
                            <button
                              key={color}
                              onClick={() => handleUpdateColor(account.id, color)}
                              className="w-7 h-7 rounded-full hover:ring-2 hover:ring-offset-1 ring-foreground transition-all"
                              style={{ backgroundColor: color }}
                              title={`Select ${color}`}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      onClick={() => handleDisconnect(account.id)}
                      disabled={disconnectingId === account.id}
                      className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-destructive transition-colors"
                      title="Disconnect account"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <Button onClick={handleConnect} disabled={connecting} variant="outline" className="w-full">
            <Plus className="h-4 w-4 mr-1.5" />
            {connecting ? 'Redirecting…' : 'Connect another Google account'}
          </Button>
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  )
}
