import { describe, it, expect } from 'vitest'
import { DEFAULT_BOTTOM_NAV_ITEMS, MAX_BOTTOM_NAV_ITEMS, normalizeBottomNavItems, setBottomNavSlot, type NavItemKey } from './navItems'

describe('normalizeBottomNavItems', () => {
  it('falls back to the default when nothing usable is stored', () => {
    expect(normalizeBottomNavItems(undefined)).toEqual(DEFAULT_BOTTOM_NAV_ITEMS)
    expect(normalizeBottomNavItems(null)).toEqual(DEFAULT_BOTTOM_NAV_ITEMS)
    expect(normalizeBottomNavItems('todos')).toEqual(DEFAULT_BOTTOM_NAV_ITEMS)
  })

  it('keeps a full, a partial and an empty bottom bar as chosen', () => {
    expect(normalizeBottomNavItems(['todos', 'calendar', 'files'])).toEqual(['todos', 'calendar', 'files'])
    expect(normalizeBottomNavItems(['runescape', 'todos'])).toEqual(['runescape', 'todos'])
    expect(normalizeBottomNavItems(['calendar'])).toEqual(['calendar'])
    expect(normalizeBottomNavItems([])).toEqual([])
  })

  it('drops unknown and repeated keys, and caps the list', () => {
    expect(normalizeBottomNavItems(['todos', 'nope', 7, 'todos', 'calendar'])).toEqual(['todos', 'calendar'])
    expect(normalizeBottomNavItems(['todos', 'calendar', 'files', 'habits'])).toHaveLength(MAX_BOTTOM_NAV_ITEMS)
  })

  it('hands out a copy of the default, not the shared list', () => {
    expect(normalizeBottomNavItems(null)).not.toBe(DEFAULT_BOTTOM_NAV_ITEMS)
  })
})

describe('setBottomNavSlot', () => {
  const full: NavItemKey[] = ['todos', 'calendar', 'files']

  it('replaces the page in a filled slot', () => {
    expect(setBottomNavSlot(full, 1, 'runescape')).toEqual(['todos', 'runescape', 'files'])
  })

  it('clears a slot and shifts the later pages up so the bar has no gap', () => {
    expect(setBottomNavSlot(full, 0, null)).toEqual(['calendar', 'files'])
    expect(setBottomNavSlot(full, 1, null)).toEqual(['todos', 'files'])
    expect(setBottomNavSlot(full, 2, null)).toEqual(['todos', 'calendar'])
  })

  it('can clear every slot', () => {
    let items = full
    for (let i = 0; i < 3; i++) items = setBottomNavSlot(items, 0, null)
    expect(items).toEqual([])
  })

  it('adds a page to the end when an empty slot is filled, whichever empty slot was used', () => {
    expect(setBottomNavSlot([], 0, 'files')).toEqual(['files'])
    expect(setBottomNavSlot(['todos'], 2, 'files')).toEqual(['todos', 'files'])
    expect(setBottomNavSlot([], 2, 'files')).toEqual(['files'])
  })

  it('never grows past the number of slots', () => {
    expect(setBottomNavSlot(full, 3, 'habits')).toEqual(full)
  })

  it('clearing an empty slot changes nothing', () => {
    expect(setBottomNavSlot(['todos'], 2, null)).toEqual(['todos'])
  })

  it('leaves the list it was given untouched', () => {
    const original: NavItemKey[] = ['todos', 'calendar']
    setBottomNavSlot(original, 0, null)
    setBottomNavSlot(original, 1, 'files')
    setBottomNavSlot(original, 2, 'files')
    expect(original).toEqual(['todos', 'calendar'])
  })
})
