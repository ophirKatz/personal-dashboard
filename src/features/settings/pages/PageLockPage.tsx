import PageLockSettings from '../../lock/PageLockSettings'
import { SettingsPage } from '../primitives'

export default function PageLockPage() {
  return (
    <SettingsPage id="pageLock">
      <PageLockSettings />
    </SettingsPage>
  )
}
