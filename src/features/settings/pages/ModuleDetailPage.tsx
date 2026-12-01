import { useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { haptic } from '../../../lib/haptics'
import {
  CARDS,
  CARD_IDS,
  featureKey,
  getFeature,
  getModule,
  isModuleId,
  type Connection,
  type FeatureKey,
} from '../../../lib/modules'
import { SETTINGS_PAGES } from '../../../lib/settingsNav'
import { setFeatureEnabled, setModuleEnabled } from '../../modules/moduleStore'
import { GROUP_COLOR, moduleIcon } from '../../modules/moduleIcons'
import { useModules } from '../../modules/useModules'
import { IconTile, SettingsList, SettingsPage, SettingsSection, SettingsSwitchRow } from '../primitives'

const CONNECTION_NOTE: Record<Connection, string> = {
  google: 'Needs a connected Google account.',
  googleDrive: 'Needs access to Google Drive.',
}

export default function ModuleDetailPage() {
  const { moduleId } = useParams()
  const { moduleOn, featureOn } = useModules()
  const [error, setError] = useState<string | null>(null)

  if (!isModuleId(moduleId)) return <Navigate to={SETTINGS_PAGES.modules.path} replace />

  const def = getModule(moduleId)
  const on = moduleOn(moduleId)
  // Modules this one needs that are switched off: it is off with them, and can't be switched on until they are.
  const missingModules = (def.requires ?? []).filter(id => !moduleOn(id)).map(id => getModule(id).label)
  const featureIds = Object.keys(def.features)
  const cards = CARD_IDS.filter(id => CARDS[id].owner === moduleId)

  async function save(change: () => Promise<void>) {
    haptic('selection')
    setError(null)
    try {
      await change()
    } catch {
      setError("Couldn't save that change.")
    }
  }

  return (
    <SettingsPage title={def.label} back={{ path: SETTINGS_PAGES.modules.path, title: SETTINGS_PAGES.modules.title }}>
      <div className="flex items-start gap-3 -mt-3">
        <IconTile icon={moduleIcon(moduleId)} color={GROUP_COLOR[def.group]} />
        <p className="text-sm text-muted-foreground pt-1.5">{def.description}</p>
      </div>
      {error && <p className="text-sm text-destructive -mt-3">{error}</p>}

      <SettingsSection
        footer={
          def.core
            ? 'This is part of the app\'s core and is always on. You can still switch off its features below.'
            : missingModules.length > 0
              ? `Needs ${missingModules.join(' and ')} switched on.`
              : 'Switching it off hides it everywhere. Your data is kept.'
        }
      >
        <SettingsList>
          {def.core ? (
            <div className="px-4 py-3 min-h-[3.25rem] flex items-center">
              <p className="font-medium">Always on</p>
            </div>
          ) : (
            <SettingsSwitchRow
              label={`Use ${def.label}`}
              checked={on}
              disabled={missingModules.length > 0}
              onChange={() => save(() => setModuleEnabled(moduleId, !on))}
            />
          )}
        </SettingsList>
      </SettingsSection>

      {featureIds.length > 0 && (
        <SettingsSection title="Features" footer={on ? undefined : `Switch ${def.label} on to change its features.`}>
          <SettingsList>
            {featureIds.map(featureId => {
              const key = featureKey(moduleId, featureId as never) as FeatureKey
              const feature = getFeature(key)
              const missingModules = (feature.requires ?? []).filter(id => !moduleOn(id)).map(id => getModule(id).label)
              const missingFeatures = (feature.requiresFeatures ?? []).filter(k => !featureOn(k as FeatureKey)).map(k => getFeature(k as FeatureKey).label)
              const missing = [...missingModules, ...missingFeatures]
              const notes = [
                feature.description,
                missing.length > 0 ? `Needs ${missing.join(' and ')} switched on.` : null,
                feature.needs ? CONNECTION_NOTE[feature.needs] : null,
              ].filter(Boolean)
              return (
                <SettingsSwitchRow
                  key={key}
                  label={feature.label}
                  description={notes.length > 0 ? notes.join(' ') : undefined}
                  checked={featureOn(key)}
                  disabled={!on || missing.length > 0}
                  onChange={() => save(() => setFeatureEnabled(key, !featureOn(key)))}
                />
              )
            })}
          </SettingsList>
        </SettingsSection>
      )}

      {cards.length > 0 && (
        <SettingsSection title="Home screen" footer="Choose where these appear under Appearance › Home screen.">
          <SettingsList>
            {cards.map(id => (
              <div key={id} className="px-4 py-3 min-h-[3.25rem] flex items-center">
                <p className="font-medium flex-1">{CARDS[id].label} card</p>
                <span className="text-sm text-muted-foreground">{CARDS[id].size === 'small' ? 'Quick link' : 'Widget'}</span>
              </div>
            ))}
          </SettingsList>
        </SettingsSection>
      )}
    </SettingsPage>
  )
}
