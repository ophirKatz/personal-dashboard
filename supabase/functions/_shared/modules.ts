// Which modules and features a user has switched off (user_settings.module_config), for the functions that
// act on a user's behalf in the background: they must not send a push, call the AI or sync Google for
// something the user has hidden. Mirrors src/lib/modules.ts; a test keeps the dependencies below in step.
//
// What is stored is what is switched OFF, so no setting, or a setting that can't be read (e.g. before
// the migration that adds the column is applied), means everything is on.

// The client is only used for one select, and its generic types are not worth reproducing here.
// deno-lint-ignore no-explicit-any
type SupabaseLike = { from: (table: string) => any }

export type UserModuleConfig = { disabledModules: Set<string>; disabledFeatures: Set<string> }
export type ModuleConfigs = Map<string, UserModuleConfig>

// Always on, whatever is stored.
const CORE_MODULES = new Set(['tasks', 'calendar'])

// Modules that only work while another module is on.
export const MODULE_DEPENDENCIES: Record<string, string[]> = {
  baby: ['family'],
}

// Features that moved to another module, by their old key: a stored "off" for the old key still counts.
export const RENAMED_FEATURES: Record<string, string> = {
  'baby.sharing': 'family.sharing',
}

// Features that only work while another module, or another feature, is on.
export const FEATURE_DEPENDENCIES: Record<string, { modules?: string[]; features?: string[] }> = {
  'tasks.friendLinks': { modules: ['friends'] },
  'tasks.moveToFamily': { modules: ['family'] },
  'calendar.friendLinks': { modules: ['friends'] },
  'meals.recipeLink': { modules: ['recipes'] },
  'shopping.familyLists': { modules: ['family'] },
  'recipes.addToShopping': { modules: ['shopping'] },
  'calendar.planner': { features: ['calendar.googleSync'] },
  'calendar.invites': { features: ['calendar.googleSync'] },
}

export async function loadModuleConfigs(supabase: SupabaseLike): Promise<ModuleConfigs> {
  const configs: ModuleConfigs = new Map()
  const { data, error } = await supabase.from('user_settings').select('user_id, module_config')
  if (error) return configs
  for (const row of data ?? []) {
    const { user_id, module_config } = row as { user_id: string; module_config: unknown }
    const raw = (typeof module_config === 'object' && module_config !== null ? module_config : {}) as Record<string, unknown>
    const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [])
    configs.set(user_id, {
      disabledModules: new Set(strings(raw.disabledModules)),
      disabledFeatures: new Set(strings(raw.disabledFeatures).map(f => RENAMED_FEATURES[f] ?? f)),
    })
  }
  return configs
}

export function moduleOn(configs: ModuleConfigs, userId: string, module: string): boolean {
  if (CORE_MODULES.has(module)) return true
  if (configs.get(userId)?.disabledModules.has(module)) return false
  return (MODULE_DEPENDENCIES[module] ?? []).every(m => moduleOn(configs, userId, m))
}

/** "module.feature", e.g. "habits.pushNudges". */
export function featureOn(configs: ModuleConfigs, userId: string, key: string): boolean {
  const module = key.slice(0, key.indexOf('.'))
  if (!moduleOn(configs, userId, module) || configs.get(userId)?.disabledFeatures.has(key)) return false
  const needs = FEATURE_DEPENDENCIES[key]
  return (needs?.modules ?? []).every(m => moduleOn(configs, userId, m))
    && (needs?.features ?? []).every(f => featureOn(configs, userId, f))
}
