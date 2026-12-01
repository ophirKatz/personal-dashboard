import { describe, expect, it } from 'vitest'
import { defaultList, pickList, saveListId, savedListId, validateListName, visibleLists, type ShoppingList } from './shoppingLists'

const ME = 'me'
const list = (id: string, over: Partial<ShoppingList> = {}): ShoppingList => ({
  id,
  name: id,
  owner_id: ME,
  family_id: null,
  position: 0,
  created_at: '2026-12-01T00:00:00Z',
  archived_at: null,
  ...over,
})

const groceries = list('groceries')
const pharmacy = list('pharmacy', { created_at: '2026-12-02T00:00:00Z' })
const house = list('house', { owner_id: null, family_id: 'fam', created_at: '2026-11-01T00:00:00Z' })
const old = list('old', { archived_at: '2026-12-03T00:00:00Z' })

describe('visibleLists', () => {
  it('shows own lists first, then family lists, each oldest first, and never archived ones', () => {
    expect(visibleLists([house, pharmacy, old, groceries], true).map(l => l.id)).toEqual(['groceries', 'pharmacy', 'house'])
  })

  it('follows the order the person set over the creation date', () => {
    const first = list('first', { position: -1, created_at: '2026-12-09T00:00:00Z' })
    expect(visibleLists([groceries, first], true).map(l => l.id)).toEqual(['first', 'groceries'])
  })

  it('hides family lists while family lists are switched off', () => {
    expect(visibleLists([house, groceries], false).map(l => l.id)).toEqual(['groceries'])
  })
})

describe('defaultList', () => {
  it('uses the chosen default, a family list included', () => {
    expect(defaultList([groceries, house], 'house', ME)?.id).toBe('house')
  })

  it("falls back to the person's first own list when the default is gone, archived or unset", () => {
    expect(defaultList([pharmacy, groceries, house], 'missing', ME)?.id).toBe('groceries')
    expect(defaultList([groceries, old], 'old', ME)?.id).toBe('groceries')
    expect(defaultList([pharmacy, groceries], null, ME)?.id).toBe('groceries')
  })

  it("never falls back to a family list or someone else's list", () => {
    expect(defaultList([house, list('theirs', { owner_id: 'them' })], null, ME)).toBeNull()
  })
})

describe('pickList', () => {
  const shown = [groceries, pharmacy, house]

  it('prefers the list asked for, then the one open last time, then the default, then the first', () => {
    expect(pickList(shown, 'house', 'pharmacy', groceries)?.id).toBe('house')
    expect(pickList(shown, null, 'pharmacy', groceries)?.id).toBe('pharmacy')
    expect(pickList(shown, 'gone', 'gone', house)?.id).toBe('house')
    expect(pickList(shown, null, null, null)?.id).toBe('groceries')
  })

  it('only opens a list that is shown', () => {
    expect(pickList([groceries], 'house', null, house)?.id).toBe('groceries')
    expect(pickList([], 'house', null, house)).toBeNull()
  })
})

describe('validateListName', () => {
  it('needs a name that is not blank or too long', () => {
    expect(validateListName(' Pharmacy ')).toBeNull()
    expect(validateListName('   ')).toMatch(/name/)
    expect(validateListName('x'.repeat(41))).toMatch(/40 characters/)
  })
})

describe('remembering the open list', () => {
  it('saves and reads it back, and survives no storage', () => {
    const values = new Map<string, string>()
    const store = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, v) }
    saveListId('house', store)
    expect(savedListId(store)).toBe('house')
    expect(savedListId(null)).toBeNull()
  })
})
