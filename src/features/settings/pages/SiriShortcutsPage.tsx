import { useEffect, useState } from 'react'
import { supabase } from '../../../supabase'
import VoiceShortcutsSection from '../../voice/VoiceShortcutsSection'
import { SettingsPage } from '../primitives'

export default function SiriShortcutsPage() {
  const [userId, setUserId] = useState<string | null>(null)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setUserId(user?.id ?? null))
  }, [])

  return <SettingsPage id="siriShortcuts">{userId && <VoiceShortcutsSection userId={userId} />}</SettingsPage>
}
