import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./_supabaseAuth.js', () => ({ authenticateRequest: vi.fn() }))
vi.mock('./_googleAuth.js', () => ({ googleTokenFor: vi.fn() }))
const { authenticateRequest } = await import('./_supabaseAuth.js')
const { default: handler } = await import('./mcp')
const { default: metadata } = await import('./oauth-protected-resource')

function res() {
  const r = { code: 0, body: undefined as unknown, headers: {} as Record<string, string>, ended: false,
    status(c: number) { r.code = c; return r }, json(b: unknown) { r.body = b; return r }, end() { r.ended = true; return r },
    setHeader(k: string, v: string) { r.headers[k] = v } }
  return r
}
const req = (over: Record<string, unknown> = {}) => ({ method: 'POST', headers: { host: 'app.example.com', 'x-forwarded-proto': 'https' }, body: { jsonrpc: '2.0', id: 1, method: 'ping' }, ...over })

beforeEach(() => vi.mocked(authenticateRequest).mockReset())

describe('/api/mcp', () => {
  it('answers a signed-out caller with where to sign in', async () => {
    vi.mocked(authenticateRequest).mockResolvedValue({ ok: false, status: 401, error: 'UNAUTHORIZED' })
    const r = res()
    await handler(req() as never, r as never)
    expect(r.code).toBe(401)
    expect(r.headers['WWW-Authenticate']).toBe('Bearer resource_metadata="https://app.example.com/.well-known/oauth-protected-resource"')
  })
  it('serves a signed-in ping', async () => {
    vi.mocked(authenticateRequest).mockResolvedValue({ ok: true, supabase: {} as never, userId: 'u' })
    const r = res()
    await handler(req() as never, r as never)
    expect(r.code).toBe(200)
    expect(r.body).toEqual({ jsonrpc: '2.0', id: 1, result: {} })
  })
  it('accepts a lone notification with 202', async () => {
    vi.mocked(authenticateRequest).mockResolvedValue({ ok: true, supabase: {} as never, userId: 'u' })
    const r = res()
    await handler(req({ body: { jsonrpc: '2.0', method: 'notifications/initialized' } }) as never, r as never)
    expect(r.code).toBe(202)
  })
  it('handles preflight without auth, and refuses GET', async () => {
    const a = res()
    await handler(req({ method: 'OPTIONS' }) as never, a as never)
    expect(a.code).toBe(204)
    const b = res()
    await handler(req({ method: 'GET' }) as never, b as never)
    expect(b.code).toBe(405)
    expect(authenticateRequest).not.toHaveBeenCalled()
  })
})

describe('/.well-known/oauth-protected-resource', () => {
  it('names the resource and Supabase Auth as its authorization server', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://abc.supabase.co/')
    const r = res()
    metadata(req({ method: 'GET' }) as never, r as never)
    expect(r.body).toMatchObject({ resource: 'https://app.example.com/api/mcp', authorization_servers: ['https://abc.supabase.co/auth/v1'] })
  })
})
