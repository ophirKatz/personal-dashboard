import { beforeEach, describe, expect, it, vi } from 'vitest'

const saved = vi.hoisted(() => ({ config: vi.fn(), slots: vi.fn() }))
vi.mock('../../lib/userSettings', () => ({
  setModuleConfig: saved.config,
  setDashboardSlots: saved.slots,
}))

import {
  applyModuleSettings,
  enableModule,
  featureOn,
  getModuleState,
  markModulesReady,
  moduleOn,
  resetModuleStore,
  setFeatureEnabled,
  setModuleEnabled,
  setSlotCard,
  startModuleStore,
} from './moduleStore'
import { ALL_ENABLED, defaultSlotAssignments } from '../../lib/modules'

beforeEach(() => {
  saved.config.mockReset().mockResolvedValue(undefined)
  saved.slots.mockReset().mockResolvedValue(undefined)
  resetModuleStore()
  startModuleStore('user-1')
})

describe('module store', () => {
  it('starts with everything on and not yet read', () => {
    expect(getModuleState()).toMatchObject({ config: ALL_ENABLED, ready: false })
    expect(moduleOn('reading')).toBe(true)
    expect(featureOn('calendar.planner')).toBe(true)
  })

  it('is ready once the server has been read, or has failed to be', () => {
    markModulesReady()
    expect(getModuleState().ready).toBe(true)
    resetModuleStore()
    applyModuleSettings({ config: { disabledModules: ['reading'], disabledFeatures: [] }, slots: defaultSlotAssignments() })
    expect(getModuleState().ready).toBe(true)
    expect(moduleOn('reading')).toBe(false)
  })

  it('switches a module off straight away and saves it', async () => {
    const pending = setModuleEnabled('reading', false)
    expect(moduleOn('reading')).toBe(false)
    await pending
    expect(saved.config).toHaveBeenCalledWith({ disabledModules: ['reading'], disabledFeatures: [] })
  })

  it('switches a module back on', async () => {
    await setModuleEnabled('reading', false)
    await setModuleEnabled('reading', true)
    expect(moduleOn('reading')).toBe(true)
    expect(getModuleState().config.disabledModules).toEqual([])
  })

  it('does not switch a core module off', async () => {
    await setModuleEnabled('tasks', false)
    expect(moduleOn('tasks')).toBe(true)
    expect(getModuleState().config.disabledModules).toEqual([])
  })

  it('switches a feature off and on', async () => {
    await setFeatureEnabled('calendar.planner', false)
    expect(featureOn('calendar.planner')).toBe(false)
    expect(featureOn('calendar.templates')).toBe(true)
    await setFeatureEnabled('calendar.planner', true)
    expect(featureOn('calendar.planner')).toBe(true)
  })

  it('takes a change back when it fails to save', async () => {
    saved.config.mockRejectedValueOnce(new Error('offline'))
    await expect(setModuleEnabled('reading', false)).rejects.toThrow('offline')
    expect(moduleOn('reading')).toBe(true)
  })

  it('turns a module and one of its features on together', async () => {
    await setModuleEnabled('calendar', true)
    await setFeatureEnabled('calendar.planner', false)
    await setModuleEnabled('recipes', false)
    await enableModule('recipes')
    expect(moduleOn('recipes')).toBe(true)
    await enableModule('calendar', 'calendar.planner')
    expect(featureOn('calendar.planner')).toBe(true)
  })

  it('moves a card between slots and saves the slots', async () => {
    await setSlotCard('large1', 'focus')
    expect(getModuleState().slots.large1).toBe('focus')
    expect(getModuleState().slots.large3).toBe('workout')
    expect(saved.slots).toHaveBeenCalledTimes(1)
  })

  it('does not save a slot change that changes nothing', async () => {
    await setSlotCard('small1', 'workout')
    expect(saved.slots).not.toHaveBeenCalled()
  })

  it('forgets the previous user when a new one starts', async () => {
    await setModuleEnabled('reading', false)
    startModuleStore('user-2')
    expect(moduleOn('reading')).toBe(true)
  })
})
