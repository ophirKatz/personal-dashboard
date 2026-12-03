import { useEffect, useState } from 'react'
import { Mountain } from 'lucide-react'
import QuickLinkCard from '../dashboard/QuickLinkCard'
import { useModules } from '../modules/useModules'
import QuickLogSessionDrawer from './QuickLogSessionDrawer'
import { fetchNextClimbingSession, nextSessionLabel } from './nextClimbingSession'
import { dismissClimbLogPending, fetchClimbLogPending } from './climbLogPending'

// The home screen's Climbing quick link: the next session from the calendar, a glow while a session that
// ended is still unlogged, and a "+" to log one. `refreshKey` changes when the calendar has just synced, since
// that sync is what finds the next session and records that one ended.
export default function ClimbingCard({ userId, refreshKey }: { userId: string | null; refreshKey: number }) {
  const { featureOn } = useModules()
  const detection = featureOn('climbing.sessionDetection')
  // undefined while loading, '—' if the query failed.
  const [subtitle, setSubtitle] = useState<string | undefined>()
  // A session has ended and none has been logged since: the card glows until one is.
  const [logPending, setLogPending] = useState(false)
  const [showLogSession, setShowLogSession] = useState(false)

  function loadLogPending() {
    fetchClimbLogPending().then(setLogPending, () => setLogPending(false))
  }

  function dismissLogPending() {
    if (!userId) return
    setLogPending(false)
    dismissClimbLogPending(userId).catch(() => loadLogPending())
  }

  useEffect(() => {
    if (!detection) {
      // Without the calendar there is no session to announce, and none can have ended.
      setSubtitle('Log a session')
      setLogPending(false)
      return
    }
    fetchNextClimbingSession().then(e => setSubtitle(nextSessionLabel(e)), () => setSubtitle('—'))
    loadLogPending()
  }, [detection, refreshKey])

  return (
    <>
      <QuickLinkCard
        to="/climbing"
        label="Climbing"
        icon={Mountain}
        iconClassName="bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-400"
        subtitle={subtitle}
        glow={logPending}
        onDismissGlow={userId ? dismissLogPending : undefined}
        onQuickAdd={() => setShowLogSession(true)}
        quickAddLabel="Log climbing session"
        longPressHint="Long press to log a session"
      />
      {userId && (
        <QuickLogSessionDrawer
          open={showLogSession}
          onClose={() => setShowLogSession(false)}
          onSaved={() => { setShowLogSession(false); if (detection) loadLogPending() }}
          userId={userId}
        />
      )}
    </>
  )
}
