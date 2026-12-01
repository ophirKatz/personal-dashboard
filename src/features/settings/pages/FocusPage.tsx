import { useEffect, useState } from 'react'
import { haptic } from '../../../lib/haptics'
import {
  getAutoGenerateFocusSummariesDaily,
  setAutoGenerateFocusSummariesDaily,
  getAutoGenerateFocusSummariesOnChange,
  setAutoGenerateFocusSummariesOnChange,
  getShowFocusSection,
  setShowFocusSection,
  getDefaultFocusPeriod,
  setDefaultFocusPeriod,
  type FocusPeriod,
} from '../../../lib/userSettings'
import { Tabs, TabsList, TabsTrigger } from '../../../components/ui/tabs'
import { SettingsList, SettingsPage, SettingsSection, SettingsSwitchRow } from '../primitives'
import { useModules } from '../../modules/useModules'

const SUMMARIES = [
  { period: 'today', title: 'Tomorrow summary', tab: 'the "Tomorrow" Focus tab' },
  { period: 'week', title: 'Weekly summary', tab: 'the "This Week" Focus tab' },
] as const

export default function FocusPage() {
  // Only the summaries that are switched on have options.
  const { featureOn } = useModules()
  const summaries = SUMMARIES.filter(s => featureOn(`focus.${s.period}`))
  const [daily, setDaily] = useState<Record<FocusPeriod, boolean>>({ today: true, week: true })
  const [dailyLoading, setDailyLoading] = useState(true)
  const [dailyBusy, setDailyBusy] = useState<Record<FocusPeriod, boolean>>({ today: false, week: false })

  const [onChange, setOnChange] = useState<Record<FocusPeriod, boolean>>({ today: true, week: true })
  const [onChangeLoading, setOnChangeLoading] = useState(true)
  const [onChangeBusy, setOnChangeBusy] = useState<Record<FocusPeriod, boolean>>({ today: false, week: false })

  const [showSection, setShowSection] = useState(true)
  const [showSectionLoading, setShowSectionLoading] = useState(true)
  const [showSectionBusy, setShowSectionBusy] = useState(false)

  const [defaultPeriod, setDefaultPeriodState] = useState<'today' | 'week'>('week')
  const [defaultPeriodLoading, setDefaultPeriodLoading] = useState(true)

  useEffect(() => {
    Promise.all([getAutoGenerateFocusSummariesDaily('today'), getAutoGenerateFocusSummariesDaily('week')]).then(([today, week]) => {
      setDaily({ today, week })
      setDailyLoading(false)
    })
    Promise.all([getAutoGenerateFocusSummariesOnChange('today'), getAutoGenerateFocusSummariesOnChange('week')]).then(([today, week]) => {
      setOnChange({ today, week })
      setOnChangeLoading(false)
    })
    getShowFocusSection().then(show => {
      setShowSection(show)
      setShowSectionLoading(false)
    })
    getDefaultFocusPeriod().then(period => {
      setDefaultPeriodState(period)
      setDefaultPeriodLoading(false)
    })
  }, [])

  async function toggleDaily(period: FocusPeriod) {
    setDailyBusy(busy => ({ ...busy, [period]: true }))
    haptic('selection')
    const next = !daily[period]
    await setAutoGenerateFocusSummariesDaily(period, next)
    setDaily(state => ({ ...state, [period]: next }))
    setDailyBusy(busy => ({ ...busy, [period]: false }))
  }

  async function toggleOnChange(period: FocusPeriod) {
    setOnChangeBusy(busy => ({ ...busy, [period]: true }))
    haptic('selection')
    const next = !onChange[period]
    await setAutoGenerateFocusSummariesOnChange(period, next)
    setOnChange(state => ({ ...state, [period]: next }))
    setOnChangeBusy(busy => ({ ...busy, [period]: false }))
  }

  async function toggleShowSection() {
    setShowSectionBusy(true)
    haptic('selection')
    const next = !showSection
    await setShowFocusSection(next)
    setShowSection(next)
    setShowSectionBusy(false)
  }

  async function handleDefaultPeriodChange(period: 'today' | 'week') {
    haptic('selection')
    setDefaultPeriodState(period)
    await setDefaultFocusPeriod(period)
  }

  return (
    <SettingsPage id="focus">
      <SettingsSection footer="The Focus card is the AI-generated summary on the home page.">
        <SettingsList>
          <SettingsSwitchRow
            label="Show Focus section"
            checked={showSection}
            onChange={toggleShowSection}
            disabled={showSectionBusy}
            loading={showSectionLoading}
          />
          {!defaultPeriodLoading && summaries.length > 1 && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 min-h-[3.25rem]">
              <p className="font-medium">Default tab</p>
              <Tabs value={defaultPeriod} onValueChange={v => handleDefaultPeriodChange(v as 'today' | 'week')}>
                <TabsList>
                  <TabsTrigger value="today">Tomorrow</TabsTrigger>
                  <TabsTrigger value="week">This Week</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          )}
        </SettingsList>
      </SettingsSection>

      {summaries.map(({ period, title, tab }) => (
        <SettingsSection
          key={period}
          title={title}
          footer="Turn these off to save API usage. You can still refresh the summary manually anytime."
        >
          <SettingsList>
            <SettingsSwitchRow
              label="Daily refresh"
              description={`Refresh ${tab} once daily.`}
              checked={daily[period]}
              onChange={() => toggleDaily(period)}
              disabled={dailyBusy[period]}
              loading={dailyLoading}
            />
            <SettingsSwitchRow
              label="Refresh on changes"
              description={`Refresh ${tab} when todos or events change.`}
              checked={onChange[period]}
              onChange={() => toggleOnChange(period)}
              disabled={onChangeBusy[period]}
              loading={onChangeLoading}
            />
          </SettingsList>
        </SettingsSection>
      ))}
    </SettingsPage>
  )
}
