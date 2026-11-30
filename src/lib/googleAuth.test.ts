import { beforeEach, describe, expect, it, vi } from 'vitest'

const signInWithOAuth = vi.fn()
vi.mock('../supabase', () => ({ supabase: { auth: { signInWithOAuth } } }))

const { connectGoogle, connectGoogleDrive, DRIVE_SCOPE, GOOGLE_SCOPES } = await import('./googleAuth')

beforeEach(() => {
  signInWithOAuth.mockReset()
  vi.stubGlobal('window', { location: { origin: 'https://app.test' } })
})

function requested() {
  return signInWithOAuth.mock.calls[0][0].options
}

describe('Google sign-in scopes', () => {
  it('does not ask for Drive on a normal sign-in, so Drive is optional', async () => {
    await connectGoogle()
    expect(requested().scopes).toBe(GOOGLE_SCOPES)
    expect(requested().scopes).not.toContain(DRIVE_SCOPE)
    expect(requested().scopes).toContain('calendar.events')
    expect(requested().scopes).toContain('auth/tasks')
  })

  it('asks for Drive on top of the usual scopes only when the user opts in', async () => {
    await connectGoogleDrive()
    expect(requested().scopes.split(' ')).toEqual([...GOOGLE_SCOPES.split(' '), DRIVE_SCOPE])
  })

  it.each([
    ['sign-in', connectGoogle],
    ['Drive opt-in', connectGoogleDrive],
  ])('keeps permissions already granted on a %s, so reconnecting Calendar does not drop Drive', async (_label, connect) => {
    await connect()
    expect(requested().queryParams).toMatchObject({ access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' })
    expect(signInWithOAuth.mock.calls[0][0].provider).toBe('google')
    expect(requested().redirectTo).toBe('https://app.test')
  })
})
