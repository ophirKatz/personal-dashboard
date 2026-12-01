import { afterEach, describe, expect, it, vi } from 'vitest'

// Records which tables are read, and answers each with one row.
const read = vi.hoisted(() => ({ tables: [] as string[] }))
vi.mock('../../supabase', () => ({
  supabase: {
    from: (table: string) => {
      read.tables.push(table)
      const rows = table === 'climbing_sections'
        ? [{ id: 's1', label: 'Cave' }]
        : [{ id: 'c1', label: 'Red', hex: '#ff0000', position: 0 }]
      const result = Promise.resolve({ data: rows, error: null })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const query: any = { select: () => query, order: () => query, then: (a: any, b: any) => result.then(a, b) }
      return query
    },
  },
}))

import { loadClimbingOptions } from './climbingOptions'
import { applyModuleSettings, resetModuleStore } from '../modules/moduleStore'
import { ALL_ENABLED, defaultSlotAssignments, type ModuleConfig } from '../../lib/modules'

const withConfig = (config: ModuleConfig) => applyModuleSettings({ config, slots: defaultSlotAssignments() })

afterEach(() => {
  read.tables.length = 0
  resetModuleStore()
})

describe('loadClimbingOptions and the module settings', () => {
  it('reads both with everything on', async () => {
    withConfig(ALL_ENABLED)
    const options = await loadClimbingOptions()
    expect(read.tables.sort()).toEqual(['climbing_route_colors', 'climbing_sections'])
    expect(options.sections.map(s => s.label)).toEqual(['Cave'])
    expect(options.colors.map(c => c.label)).toEqual(['Red'])
  })

  it('neither reads nor offers the sections when that feature is off', async () => {
    withConfig({ disabledModules: [], disabledFeatures: ['climbing.sections'] })
    const options = await loadClimbingOptions()
    expect(read.tables).toEqual(['climbing_route_colors'])
    expect(options.sections).toEqual([])
    expect(options.colors).toHaveLength(1)
  })

  it('neither reads nor offers the colors when that feature is off', async () => {
    withConfig({ disabledModules: [], disabledFeatures: ['climbing.routeColors'] })
    const options = await loadClimbingOptions()
    expect(read.tables).toEqual(['climbing_sections'])
    expect(options.colors).toEqual([])
    expect(options.sections).toHaveLength(1)
  })

  it('offers neither with the whole Climbing module off', async () => {
    withConfig({ disabledModules: ['climbing'], disabledFeatures: [] })
    expect(await loadClimbingOptions()).toEqual({ sections: [], colors: [] })
    expect(read.tables).toEqual([])
  })
})
