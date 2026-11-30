import TodayLayoutEditor from '../../../components/TodayLayoutEditor'
import TomorrowBannerEditor from '../../../components/TomorrowBannerEditor'
import { SettingsCard, SettingsPage, SettingsSection } from '../primitives'

export default function TodayCardPage() {
  return (
    <SettingsPage id="todayCard">
      <SettingsSection title="Section order" footer="Choose the order of the parts of the Today card on the home page.">
        <SettingsCard>
          <TodayLayoutEditor />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection
        title="Tomorrow banner"
        footer="In the evening, the Today card shows a banner summarizing tomorrow's events and tasks up to the time you choose. Times are Israel time. You can dismiss the banner for the rest of the day."
      >
        <SettingsCard>
          <TomorrowBannerEditor />
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  )
}
