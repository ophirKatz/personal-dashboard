import { supabase } from '../supabase'
import { connectGoogle } from './googleAuth'

export type GoogleAccount = {
  id: string
  email: string
  color: string
  created_at: string
}

export const ACCOUNT_COLOR_PALETTE = ['#3b82f6', '#ef4444', '#22c55e', '#f59e0b', '#a855f7', '#06b6d4']

export function nextAccountColor(existingCount: number): string {
  return ACCOUNT_COLOR_PALETTE[existingCount % ACCOUNT_COLOR_PALETTE.length]
}

export async function listGoogleAccounts(): Promise<GoogleAccount[]> {
  const { data } = await supabase
    .from('google_accounts')
    .select('id, email, color, created_at')
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
  return data ?? []
}

const DEFAULT_GOOGLE_BADGE = { email: 'Google', color: '#3b82f6' }

// Looks up the connected account a synced calendar event came from, for
// rendering its color-coded badge. Falls back to a generic "Google" badge
// for events synced before accounts had per-row colors.
export function accountBadge(accountId: string | null, accounts: Map<string, GoogleAccount>): { email: string; color: string } {
  if (!accountId) return DEFAULT_GOOGLE_BADGE
  const account = accounts.get(accountId)
  return account ? { email: account.email, color: account.color } : DEFAULT_GOOGLE_BADGE
}

// Used by the login flow (App.tsx) to register/refresh the primary account —
// the one whose Google sign-in is also used to log into the dashboard.
export async function upsertPrimaryGoogleAccount(params: {
  userId: string
  email: string
  refreshToken: string
  accessToken: string | null
}): Promise<void> {
  const { data: existing } = await supabase
    .from('google_accounts')
    .select('color')
    .eq('user_id', params.userId)
    .eq('email', params.email)
    .maybeSingle()

  let color = existing?.color
  if (!color) {
    const { count } = await supabase
      .from('google_accounts')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', params.userId)
      .is('deleted_at', null)
    color = nextAccountColor(count ?? 0)
  }

  await supabase.from('google_accounts').upsert(
    {
      user_id: params.userId,
      email: params.email,
      color,
      refresh_token: params.refreshToken,
      access_token: params.accessToken,
      access_token_expires_at: new Date(Date.now() + 3500 * 1000).toISOString(),
      updated_at: new Date().toISOString(),
      deleted_at: null,
    },
    { onConflict: 'user_id,email' },
  )
}

// Kicks off a standalone OAuth flow (separate from app login) so a second
// Google account can be connected for Calendar without changing who's
// signed into the dashboard.
// Returns whether the browser is being redirected to Google. Callers should
// reset any "connecting" UI state when this resolves false, since no
// navigation will happen in that case.
//
// With `email` the flow is for renewing that account's permissions (Google offers that login).
export async function connectGoogleAccount(email?: string): Promise<boolean> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return false

  const res = await fetch(`/api/google-connect-start${email ? `?hint=${encodeURIComponent(email)}` : ''}`, {
    headers: { Authorization: `Bearer ${session.access_token}` },
  })
  if (!res.ok) return false

  const { url } = await res.json()
  window.location.href = url
  return true
}

// The account new events go to unless the user picks another: the one that matches the login email
// (the same rule the server uses), else the first one connected.
export function primaryAccount<T extends Pick<GoogleAccount, 'email'>>(accounts: T[], loginEmail: string | null | undefined): T | undefined {
  const login = loginEmail?.toLowerCase()
  return accounts.find(a => a.email.toLowerCase() === login) ?? accounts[0]
}

// The accounts with the primary one first.
export function primaryFirst<T extends Pick<GoogleAccount, 'email'>>(accounts: T[], loginEmail: string | null | undefined): T[] {
  const primary = primaryAccount(accounts, loginEmail)
  return primary ? [primary, ...accounts.filter(a => a !== primary)] : accounts
}

// Asks the user to let the app change the calendar of the Google account `email` (null: the one they
// sign in with). The login account re-consents through the sign-in; any other one through the
// connect-another-account flow, since signing in again would renew the wrong account.
export async function allowCalendarAccess(email: string | null | undefined): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (email && user?.email && email.toLowerCase() !== user.email.toLowerCase()) {
    await connectGoogleAccount(email)
    return
  }
  await connectGoogle()
}

export async function disconnectGoogleAccount(id: string): Promise<void> {
  await supabase
    .from('google_accounts')
    .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', id)
}

export async function updateAccountColor(id: string, color: string): Promise<void> {
  await supabase
    .from('google_accounts')
    .update({ color, updated_at: new Date().toISOString() })
    .eq('id', id)
}
