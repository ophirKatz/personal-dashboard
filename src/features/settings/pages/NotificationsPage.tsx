import { useEffect, useState } from 'react'
import { haptic } from '../../../lib/haptics'
import { disablePushNotifications, enablePushNotifications, getPushSubscription, isPushSupported } from '../../../lib/push'
import { SettingsList, SettingsPage, SettingsSection, SettingsSwitchRow } from '../primitives'

export default function NotificationsPage() {
  const [supported, setSupported] = useState(true)
  const [subscribed, setSubscribed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isPushSupported()) {
      setSupported(false)
      setLoading(false)
      return
    }
    getPushSubscription().then(sub => {
      setSubscribed(!!sub)
      setLoading(false)
    })
  }, [])

  async function toggle() {
    setBusy(true)
    setError(null)
    haptic('selection')
    if (subscribed) {
      await disablePushNotifications()
      setSubscribed(false)
    } else {
      const result = await enablePushNotifications()
      if (result.ok) {
        setSubscribed(true)
        haptic('success')
      } else {
        setError(
          result.error === 'PERMISSION_DENIED'
            ? 'Notification permission was denied. Enable it in your device settings.'
            : result.error === 'MISSING_CONFIG'
              ? 'Push notifications are not configured for this deployment.'
              : 'Could not enable push notifications. Please try again.',
        )
      }
    }
    setBusy(false)
  }

  return (
    <SettingsPage id="notifications">
      <SettingsSection
        footer={
          <>
            {!supported && (
              <p>
                Not supported in this browser. On iPhone, add this app to your Home Screen first
                (Share → Add to Home Screen), then open it from there and enable notifications.
              </p>
            )}
            {error && <p className="text-destructive">{error}</p>}
          </>
        }
      >
        <SettingsList>
          <SettingsSwitchRow
            label="Push notifications"
            description="Get an alert on your device for due reminders and habit nudges."
            checked={subscribed}
            onChange={toggle}
            disabled={busy || !supported}
            loading={loading}
          />
        </SettingsList>
      </SettingsSection>
    </SettingsPage>
  )
}
