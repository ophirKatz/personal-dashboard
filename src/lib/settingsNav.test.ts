import { describe, it, expect } from 'vitest'
import {
  SETTINGS_PAGES,
  SETTINGS_PAGE_IDS,
  SETTINGS_ROOT,
  settingsBackTarget,
  settingsDepth,
  settingsRoutePath,
  slideDirection,
} from './settingsNav'

describe('settings tree', () => {
  it('gives every page a unique path under /settings', () => {
    const paths = SETTINGS_PAGE_IDS.map(id => SETTINGS_PAGES[id].path)
    expect(new Set(paths).size).toBe(paths.length)
    for (const path of paths) expect(path.startsWith('/settings/')).toBe(true)
  })

  it('gives every page a unique title', () => {
    const titles = SETTINGS_PAGE_IDS.map(id => SETTINGS_PAGES[id].title)
    expect(new Set(titles).size).toBe(titles.length)
  })

  it('only points parents at pages that exist, and nests children under their parent path', () => {
    for (const id of SETTINGS_PAGE_IDS) {
      const { parent, path } = SETTINGS_PAGES[id]
      if (!parent) continue
      expect(SETTINGS_PAGES[parent]).toBeDefined()
      expect(path.startsWith(`${SETTINGS_PAGES[parent].path}/`)).toBe(true)
    }
  })

  it('keeps the tree at most three levels deep including the root', () => {
    for (const id of SETTINGS_PAGE_IDS) expect(settingsDepth(SETTINGS_PAGES[id].path)).toBeLessThanOrEqual(2)
  })

  it('matches each page depth to its parent chain', () => {
    for (const id of SETTINGS_PAGE_IDS) {
      const expected = SETTINGS_PAGES[id].parent ? 2 : 1
      expect(settingsDepth(SETTINGS_PAGES[id].path)).toBe(expected)
    }
  })
})

describe('settingsRoutePath', () => {
  it('drops the /settings prefix', () => {
    expect(settingsRoutePath('accounts')).toBe('accounts')
    expect(settingsRoutePath('pageLock')).toBe('security/page-lock')
  })
})

describe('settingsBackTarget', () => {
  it('goes to the Settings root for a top-level page', () => {
    expect(settingsBackTarget('security')).toMatchObject({ path: SETTINGS_ROOT.path, title: 'Settings' })
  })

  it('goes to the parent page for a nested one', () => {
    expect(settingsBackTarget('focus')).toMatchObject({ path: '/settings/appearance', title: 'Appearance' })
  })
})

describe('settingsDepth', () => {
  it('counts levels below the root, ignoring trailing slashes', () => {
    expect(settingsDepth('/settings')).toBe(0)
    expect(settingsDepth('/settings/')).toBe(0)
    expect(settingsDepth('/settings/security')).toBe(1)
    expect(settingsDepth('/settings/security/page-lock')).toBe(2)
  })
})

describe('slideDirection', () => {
  it('pushes when going deeper', () => {
    expect(slideDirection('/settings', '/settings/security')).toBe('push')
    expect(slideDirection('/settings/security', '/settings/security/page-lock')).toBe('push')
  })

  it('pops when going back up', () => {
    expect(slideDirection('/settings/security/page-lock', '/settings/security')).toBe('pop')
    expect(slideDirection('/settings/accounts', '/settings')).toBe('pop')
    expect(slideDirection('/settings/appearance/focus', '/settings')).toBe('pop')
  })

  it('pushes between pages at the same level', () => {
    expect(slideDirection('/settings/accounts', '/settings/security')).toBe('push')
  })
})
