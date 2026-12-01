import { describe, expect, it } from 'vitest'
import { ROUTE_COLORS, findRouteColor } from './routeColors'

describe('ROUTE_COLORS', () => {
  it('has a distinct key, name and colour for each', () => {
    for (const field of ['key', 'label', 'hex'] as const) {
      expect(new Set(ROUTE_COLORS.map(c => c[field])).size).toBe(ROUTE_COLORS.length)
    }
  })

  it('keeps keys short and lower-case, as the database column stores them', () => {
    for (const c of ROUTE_COLORS) expect(c.key).toMatch(/^[a-z]{1,30}$/)
  })
})

describe('findRouteColor', () => {
  it('finds a colour by its key', () => {
    expect(findRouteColor('purple')).toMatchObject({ key: 'purple', label: 'Purple' })
  })

  it('gives undefined for no colour, and for one that is not in the palette', () => {
    expect(findRouteColor(null)).toBeUndefined()
    expect(findRouteColor(undefined)).toBeUndefined()
    expect(findRouteColor('')).toBeUndefined()
    expect(findRouteColor('teal')).toBeUndefined()
  })
})
