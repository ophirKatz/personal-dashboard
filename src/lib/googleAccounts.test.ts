import { describe, expect, it, vi } from 'vitest'

vi.mock('../supabase', () => ({ supabase: {} }))
import { primaryAccount, primaryFirst } from './googleAccounts'

const accounts = [{ email: 'work@x.co' }, { email: 'Me@x.co' }, { email: 'old@x.co' }]

describe('the primary Google account', () => {
  it('is the one that matches the login email, whatever its case', () => {
    expect(primaryAccount(accounts, 'me@x.co')).toBe(accounts[1])
  })
  it('is the first one connected when none matches', () => {
    expect(primaryAccount(accounts, 'other@x.co')).toBe(accounts[0])
    expect(primaryAccount(accounts, undefined)).toBe(accounts[0])
    expect(primaryAccount([], 'me@x.co')).toBeUndefined()
  })
  it('goes first in the list, the rest keep their order', () => {
    expect(primaryFirst(accounts, 'me@x.co').map(a => a.email)).toEqual(['Me@x.co', 'work@x.co', 'old@x.co'])
    expect(primaryFirst([], 'me@x.co')).toEqual([])
  })
})
