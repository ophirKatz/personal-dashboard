import { describe, expect, it } from 'vitest'
import { authorizationIdFromSearch, consentUrl, isSafeRedirect, rememberPendingAuthorization, takePendingAuthorization } from './consent'

function memoryStore() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

describe('authorizationIdFromSearch', () => {
  it('reads a well-formed id', () => {
    expect(authorizationIdFromSearch('?authorization_id=abc123_DEF-456')).toBe('abc123_DEF-456')
  })
  it('rejects a missing, short or odd id', () => {
    expect(authorizationIdFromSearch('')).toBeNull()
    expect(authorizationIdFromSearch('?authorization_id=ab')).toBeNull()
    expect(authorizationIdFromSearch('?authorization_id=<script>alert(1)</script>')).toBeNull()
  })
})

describe('pending authorization', () => {
  it('is handed back once', () => {
    const s = memoryStore()
    rememberPendingAuthorization('abc12345', s, 1000)
    expect(takePendingAuthorization(s, 2000)).toBe('abc12345')
    expect(takePendingAuthorization(s, 2000)).toBeNull()
  })
  it('expires after ten minutes', () => {
    const s = memoryStore()
    rememberPendingAuthorization('abc12345', s, 0)
    expect(takePendingAuthorization(s, 11 * 60 * 1000)).toBeNull()
  })
  it('ignores garbage', () => {
    const s = memoryStore()
    s.setItem('oauth.pendingAuthorization', 'not json')
    expect(takePendingAuthorization(s)).toBeNull()
  })
})

describe('consentUrl', () => {
  it('round-trips through authorizationIdFromSearch', () => {
    expect(authorizationIdFromSearch(consentUrl('abc12345').split('?')[1].replace(/^/, '?'))).toBe('abc12345')
  })
})

describe('isSafeRedirect', () => {
  it('allows https and localhost only', () => {
    expect(isSafeRedirect('https://claude.ai/api/mcp/auth_callback?code=x')).toBe(true)
    expect(isSafeRedirect('http://localhost:6274/callback')).toBe(true)
    expect(isSafeRedirect('http://evil.example/cb')).toBe(false)
    expect(isSafeRedirect('javascript:alert(1)')).toBe(false)
    expect(isSafeRedirect('nonsense')).toBe(false)
  })
})
