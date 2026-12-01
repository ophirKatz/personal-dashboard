import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { haptic } from '../../../lib/haptics'
import { Switch } from '../../../components/ui/switch'
import { MODULE_GROUPS, MODULE_IDS, featureKey, getModule, type FeatureKey, type ModuleId } from '../../../lib/modules'
import { SETTINGS_PAGES } from '../../../lib/settingsNav'
import { setModuleEnabled } from '../../modules/moduleStore'
import { GROUP_COLOR, moduleIcon } from '../../modules/moduleIcons'
import { useModules } from '../../modules/useModules'
import { IconTile, SettingsList, SettingsPage, SettingsSection } from '../primitives'

function featuresSummary(id: ModuleId, featureOn: (key: FeatureKey) => boolean): string | null {
  const featureIds = Object.keys(getModule(id).features)
  if (featureIds.length === 0) return null
  const on = featureIds.filter(f => featureOn(featureKey(id, f as never))).length
  return on === featureIds.length ? `${on} feature${on === 1 ? '' : 's'}` : `${on} of ${featureIds.length} features on`
}

export default function ModulesPage() {
  const { moduleOn, featureOn } = useModules()
  const [error, setError] = useState<string | null>(null)

  async function toggle(id: ModuleId) {
    haptic('selection')
    setError(null)
    try {
      await setModuleEnabled(id, !moduleOn(id))
    } catch {
      setError("Couldn't save that change.")
    }
  }

  return (
    <SettingsPage id="modules">
      <p className="text-sm text-muted-foreground -mt-3">
        Switch off what you don't use. A module that's off disappears from the navigation, the home screen, notifications and
        shortcuts. Nothing is deleted: switch it back on and everything is there.
      </p>
      {error && <p className="text-sm text-destructive -mt-3">{error}</p>}

      {MODULE_GROUPS.map(group => {
        const ids = MODULE_IDS.filter(id => getModule(id).group === group.id)
        if (ids.length === 0) return null
        return (
          <SettingsSection key={group.id} title={group.title}>
            <SettingsList>
              {ids.map(id => {
                const def = getModule(id)
                const on = moduleOn(id)
                const summary = featuresSummary(id, featureOn)
                const missing = (def.requires ?? []).filter(other => !moduleOn(other)).map(other => getModule(other).label)
                return (
                  <div key={id} className="flex items-center min-h-[3.25rem]">
                    <Link
                      to={`${SETTINGS_PAGES.modules.path}/${id}`}
                      className="flex flex-1 min-w-0 items-center gap-3 pl-4 pr-2 py-3 hover:bg-accent/60 active:bg-accent transition-colors"
                    >
                      <IconTile icon={moduleIcon(id)} color={on ? GROUP_COLOR[def.group] : 'bg-muted-foreground/40'} />
                      <span className="flex-1 min-w-0">
                        <span className={`block font-medium truncate ${on ? '' : 'text-muted-foreground'}`}>{def.label}</span>
                        <span className="block text-xs text-muted-foreground truncate">
                          {def.core ? 'Always on' : on ? summary ?? def.description : missing.length > 0 ? `Needs ${missing.join(' and ')}` : 'Off'}
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                    </Link>
                    <div className="pr-4 pl-1">
                      {!def.core && <Switch checked={on} disabled={missing.length > 0} onChange={() => toggle(id)} label={def.label} />}
                    </div>
                  </div>
                )
              })}
            </SettingsList>
          </SettingsSection>
        )
      })}
    </SettingsPage>
  )
}
