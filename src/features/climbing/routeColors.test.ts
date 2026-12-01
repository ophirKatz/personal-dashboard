import { describe, expect, it } from 'vitest'
import { PRESET_ROUTE_COLORS, isHexColor, labelKey } from './routeColors'

describe('PRESET_ROUTE_COLORS', () => {
  it('has a distinct name and colour for each, and every colour is valid', () => {
    for (const field of ['label', 'hex'] as const) {
      expect(new Set(PRESET_ROUTE_COLORS.map(c => c[field].toLowerCase())).size).toBe(PRESET_ROUTE_COLORS.length)
    }
    for (const c of PRESET_ROUTE_COLORS) expect(isHexColor(c.hex)).toBe(true)
  })

  it('fits the 30 characters a colour name may have', () => {
    for (const c of PRESET_ROUTE_COLORS) expect(c.label.length).toBeLessThanOrEqual(30)
  })
})

describe('isHexColor', () => {
  it('takes #rrggbb in either case', () => {
    expect(isHexColor('#3b82f6')).toBe(true)
    expect(isHexColor('#3B82F6')).toBe(true)
  })

  it('rejects anything else', () => {
    for (const v of ['', 'blue', '#fff', '3b82f6', '#3b82f', '#3b82f66', '#3b82fg', ' #3b82f6']) expect(isHexColor(v)).toBe(false)
  })
})

describe('labelKey', () => {
  it('ignores case and outer spaces, like the database', () => {
    expect(labelKey('  The CAVE ')).toBe('the cave')
    expect(labelKey('Cave')).toBe(labelKey(' cave'))
  })
})
