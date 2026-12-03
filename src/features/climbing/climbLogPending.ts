import { supabase } from '../../supabase'

/**
 * Whether a climbing session has ended without being logged.
 *
 * `endedOn` is the date of the latest calendar climbing session that finished (recorded by the
 * calendar sync, see supabase/functions/fetch-google-calendar); `lastLoggedOn` is the date of the
 * latest logged session. Logging any session dated on or after the one that ended dismisses it, and so
 * does `dismissedOn` (the ended date the user waved away without logging, e.g. a skipped session).
 */
export function isClimbLogPending(endedOn: string | null, lastLoggedOn: string | null, dismissedOn: string | null = null): boolean {
  if (!endedOn) return false
  if (dismissedOn !== null && dismissedOn >= endedOn) return false
  return lastLoggedOn === null || lastLoggedOn < endedOn
}

type PendingSettings = { climbing_session_ended_on: string | null; climbing_log_dismissed_on: string | null }

// Resolves false (no glow) if either read fails, e.g. before the migration adding the column is applied.
export async function fetchClimbLogPending(): Promise<boolean> {
  const { data: settings, error } = await supabase
    .from('user_settings')
    .select('climbing_session_ended_on, climbing_log_dismissed_on')
    .maybeSingle()
  const row = settings as PendingSettings | null
  const endedOn = row?.climbing_session_ended_on ?? null
  if (error || !endedOn) return false

  const { data: latest, error: latestError } = await supabase
    .from('climbing_sessions')
    .select('session_date')
    .order('session_date', { ascending: false })
    .limit(1)
  if (latestError) return false
  return isClimbLogPending(endedOn, latest?.[0]?.session_date ?? null, row?.climbing_log_dismissed_on ?? null)
}

// Turns the glow off without logging a session. It comes back only when a later session ends.
export async function dismissClimbLogPending(userId: string): Promise<void> {
  const { data, error } = await supabase
    .from('user_settings')
    .select('climbing_session_ended_on')
    .maybeSingle()
  if (error) throw error
  const endedOn = (data as { climbing_session_ended_on: string | null } | null)?.climbing_session_ended_on
  if (!endedOn) return
  const { error: writeError } = await supabase
    .from('user_settings')
    .upsert({ user_id: userId, climbing_log_dismissed_on: endedOn }, { onConflict: 'user_id' })
  if (writeError) throw writeError
}
