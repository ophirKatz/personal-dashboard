// Pure helpers for the OAuth consent page: Claude (or another MCP client) sends the user here with
// ?authorization_id=..., and the id has to survive the Google sign-in redirect when they are signed out.

export const CONSENT_PATH = '/oauth/consent'

const PENDING_KEY = 'oauth.pendingAuthorization'
const PENDING_TTL_MS = 10 * 60 * 1000
const ID = /^[A-Za-z0-9_-]{8,128}$/

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function defaultStore(): Store | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

/** The authorization id in a consent URL's query string, or null if it is missing or malformed. */
export function authorizationIdFromSearch(search: string): string | null {
  const id = new URLSearchParams(search).get('authorization_id')
  return id && ID.test(id) ? id : null
}

export function rememberPendingAuthorization(id: string, store: Store | null = defaultStore(), now = Date.now()): void {
  try {
    store?.setItem(PENDING_KEY, JSON.stringify({ id, at: now }))
  } catch {
    // Storage can be blocked; the person just starts the connection again.
  }
}

/** The remembered id, once: forgotten as it is read, and stale ones are ignored. */
export function takePendingAuthorization(store: Store | null = defaultStore(), now = Date.now()): string | null {
  try {
    const raw = store?.getItem(PENDING_KEY)
    if (!raw) return null
    store?.removeItem(PENDING_KEY)
    const { id, at } = JSON.parse(raw) as { id?: unknown; at?: unknown }
    if (typeof id !== 'string' || typeof at !== 'number' || now - at > PENDING_TTL_MS) return null
    return ID.test(id) ? id : null
  } catch {
    return null
  }
}

export function consentUrl(id: string): string {
  return `${CONSENT_PATH}?authorization_id=${encodeURIComponent(id)}`
}

/** Only follow redirects back to a client over https, or to localhost for local tools. */
export function isSafeRedirect(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))
  } catch {
    return false
  }
}
