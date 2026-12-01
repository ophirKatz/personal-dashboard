import { describe, expect, it } from 'vitest'
import { FEATURE_DEPENDENCIES, MODULE_DEPENDENCIES, RENAMED_FEATURES, featureOn, loadModuleConfigs, moduleOn } from '../../supabase/functions/_shared/modules'
import { FEATURE_KEYS, MODULE_IDS, RENAMED_FEATURES as CLIENT_RENAMED_FEATURES, getFeature, getModule } from './modules'

// Fake of the one query the helper makes.
function clientWith(rows: unknown[] | null, error: unknown = null) {
  return { from: () => ({ select: () => Promise.resolve({ data: rows, error }) }) }
}

describe('server-side module config (supabase/functions/_shared/modules.ts)', () => {
  it('keeps the dependencies in step with the registry', () => {
    const expected: typeof FEATURE_DEPENDENCIES = {}
    for (const key of FEATURE_KEYS) {
      const { requires, requiresFeatures } = getFeature(key)
      if (requires?.length || requiresFeatures?.length) {
        expected[key] = {
          ...(requires?.length ? { modules: [...requires] } : {}),
          ...(requiresFeatures?.length ? { features: [...requiresFeatures] } : {}),
        }
      }
    }
    expect(FEATURE_DEPENDENCIES).toEqual(expected)

    const modules: typeof MODULE_DEPENDENCIES = {}
    for (const id of MODULE_IDS) {
      const requires = getModule(id).requires
      if (requires?.length) modules[id] = [...requires]
    }
    expect(MODULE_DEPENDENCIES).toEqual(modules)
    expect(RENAMED_FEATURES).toEqual(CLIENT_RENAMED_FEATURES)
  })

  it('turns a module off with a module it needs, and reads a renamed feature by its old key', async () => {
    const configs = await loadModuleConfigs(clientWith([
      { user_id: 'a', module_config: { disabledModules: ['family'] } },
      { user_id: 'b', module_config: { disabledFeatures: ['baby.sharing'] } },
    ]))
    expect(moduleOn(configs, 'a', 'baby')).toBe(false)
    expect(moduleOn(configs, 'b', 'baby')).toBe(true)
    expect(featureOn(configs, 'b', 'family.sharing')).toBe(false)
  })

  it('reads nothing set, an unreadable table and junk as everything on', async () => {
    for (const client of [clientWith([]), clientWith(null, { message: 'no such column' }), clientWith([{ user_id: 'a', module_config: 'x' }])]) {
      const configs = await loadModuleConfigs(client)
      expect(featureOn(configs, 'a', 'habits.pushNudges')).toBe(true)
      expect(moduleOn(configs, 'a', 'habits')).toBe(true)
    }
  })

  it('reads what each user switched off', async () => {
    const configs = await loadModuleConfigs(clientWith([
      { user_id: 'a', module_config: { disabledModules: ['weather'], disabledFeatures: ['habits.pushNudges', 7] } },
      { user_id: 'b', module_config: null },
    ]))
    expect(featureOn(configs, 'a', 'weather.rainAlert')).toBe(false)
    expect(featureOn(configs, 'a', 'habits.pushNudges')).toBe(false)
    expect(featureOn(configs, 'a', 'friends.reminders')).toBe(true)
    expect(featureOn(configs, 'b', 'weather.rainAlert')).toBe(true)
    expect(featureOn(configs, 'nobody', 'weather.rainAlert')).toBe(true)
  })

  it('turns a module\'s features off with it, and keeps core modules on', async () => {
    const configs = await loadModuleConfigs(clientWith([{ user_id: 'a', module_config: { disabledModules: ['friends', 'tasks'] } }]))
    expect(featureOn(configs, 'a', 'friends.reminders')).toBe(false)
    expect(featureOn(configs, 'a', 'tasks.googleSync')).toBe(true)
    expect(moduleOn(configs, 'a', 'tasks')).toBe(true)
  })

  it('follows the dependencies between features', async () => {
    const configs = await loadModuleConfigs(clientWith([
      { user_id: 'a', module_config: { disabledModules: ['friends'] } },
      { user_id: 'b', module_config: { disabledFeatures: ['calendar.googleSync'] } },
    ]))
    expect(featureOn(configs, 'a', 'calendar.friendLinks')).toBe(false)
    expect(featureOn(configs, 'a', 'calendar.templates')).toBe(true)
    expect(featureOn(configs, 'b', 'calendar.planner')).toBe(false)
  })
})
