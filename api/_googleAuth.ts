import type { VercelRequest } from '@vercel/node'
import { createClient, SupabaseClient } from '@supabase/supabase-js'

type GoogleTokenRow = {
  id: string
  email: string
  refresh_token: string
  access_token: string | null
  access_token_expires_at: string | null
}

type GoogleAuth = {
  ok: true
  supabase: SupabaseClient
  userId: string
  accessToken: string
  // The google_accounts row the token belongs to, so callers can tell which account an event
  // they create (or are asked to change) lives on.
  accountId: string
  // That account's address, so the app can tell the user which account needs attention.
  accountEmail: string
}

type Failure = { ok: false; status: number; error: string }

type UserAuth = { ok: true; supabase: SupabaseClient; userId: string; userEmail: string | undefined } | Failure

// Who is asking: the signed-in user, and a client scoped to them (RLS keeps them to their own rows).
export async function authenticateUser(req: VercelRequest): Promise<UserAuth> {
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY
  if (!supabaseUrl || !supabaseAnonKey || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return { ok: false, status: 500, error: 'MISSING_CONFIG' }
  }

  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' }
  }
  const userJwt = authHeader.slice('Bearer '.length)

  // Scoped client: RLS enforces that this user can only ever see their own row.
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${userJwt}` } },
  })

  const { data: userData, error: userError } = await supabase.auth.getUser(userJwt)
  if (userError || !userData.user) {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' }
  }
  return { ok: true, supabase, userId: userData.user.id, userEmail: userData.user.email?.toLowerCase() }
}

const TOKEN_COLUMNS = 'id, email, refresh_token, access_token, access_token_expires_at'

// A usable access token for one of the user's Google accounts: the one with `accountId`, or (without it)
// the user's primary one. Tasks and Drive are scoped to one account per user, so they take the primary.
// The primary account is the one that matches the user's Supabase auth email; if no email match is found,
// the first account by created_at, for backward compatibility.
export async function googleTokenFor(user: Extract<UserAuth, { ok: true }>, accountId?: string | null): Promise<GoogleAuth | Failure> {
  const { supabase, userId, userEmail } = user
  const clientId = process.env.GOOGLE_CLIENT_ID!
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET!
  let tokenRow: GoogleTokenRow | null = null

  if (accountId) {
    const { data } = await supabase
      .from('google_accounts')
      .select(TOKEN_COLUMNS)
      .eq('id', accountId)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .maybeSingle<GoogleTokenRow>()
    tokenRow = data
  } else {
    if (userEmail) {
      const { data: emailMatch } = await supabase
        .from('google_accounts')
        .select(TOKEN_COLUMNS)
        .eq('user_id', userId)
        .eq('email', userEmail)
        .is('deleted_at', null)
        .maybeSingle<GoogleTokenRow>()
      tokenRow = emailMatch
    }

    if (!tokenRow) {
      const { data: firstAccount } = await supabase
        .from('google_accounts')
        .select(TOKEN_COLUMNS)
        .eq('user_id', userId)
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle<GoogleTokenRow>()
      tokenRow = firstAccount
    }
  }

  if (!tokenRow) {
    return { ok: false, status: 404, error: 'NOT_CONNECTED' }
  }

  let accessToken = tokenRow.access_token
  const expiresAt = tokenRow.access_token_expires_at ? new Date(tokenRow.access_token_expires_at).getTime() : 0
  const needsRefresh = !accessToken || expiresAt - Date.now() < 60_000

  if (needsRefresh) {
    let refreshRes: Response
    try {
      refreshRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: tokenRow.refresh_token,
          grant_type: 'refresh_token',
        }),
      })
    } catch {
      return { ok: false, status: 502, error: 'UPSTREAM_ERROR' }
    }

    if (!refreshRes.ok) {
      return { ok: false, status: 502, error: 'REFRESH_FAILED' }
    }

    const refreshed = await refreshRes.json()
    accessToken = refreshed.access_token
    const newExpiresAt = new Date(Date.now() + (refreshed.expires_in ?? 3600) * 1000).toISOString()

    await supabase
      .from('google_accounts')
      .update({ access_token: accessToken, access_token_expires_at: newExpiresAt, updated_at: new Date().toISOString() })
      .eq('id', tokenRow.id)
  }

  return { ok: true, supabase, userId, accessToken: accessToken!, accountId: tokenRow.id, accountEmail: tokenRow.email }
}

// The signed-in user's primary Google account, ready to call Google with.
export async function authenticateGoogleRequest(req: VercelRequest): Promise<GoogleAuth | Failure> {
  const user = await authenticateUser(req)
  return user.ok ? googleTokenFor(user) : user
}
