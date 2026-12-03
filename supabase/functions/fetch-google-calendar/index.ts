import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { featureOn, loadModuleConfigs } from '../_shared/modules.ts'
import { timeInTZ, todayInTZ } from '../_shared/time.ts'
import { latestEndedSessionDate, type SessionTimes } from '../_shared/climbingSessions.ts'
import { planCalendarSync } from '../_shared/calendarCache.ts'
import { inviteRows, staleInviteIds } from '../_shared/calendarInvites.ts'

const CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'

// How far ahead to keep cached — covers every page that reads from the events
// table today (dashboard: 7d, calendar list: 30d, month view: up to 90d).
const SYNC_DAYS = 90

// How far back to keep cached, for the calendar's Days view to scroll back through. Cache rows older
// than this are pruned like any event Google stops returning. Keep it the same as HISTORY_DAYS in
// src/features/calendar/daysGrid.ts.
const HISTORY_DAYS = 30

type AccountRow = { id: string; user_id: string; refresh_token: string; access_token: string | null; access_token_expires_at: string | null }

type GoogleEventItem = {
  id: string
  summary?: string
  htmlLink: string
  location?: string
  status?: string
  start: { date?: string; dateTime?: string }
  end: { date?: string; dateTime?: string }
  organizer?: { email?: string; displayName?: string }
  attendees?: { self?: boolean; responseStatus?: string; email?: string; displayName?: string; organizer?: boolean; resource?: boolean }[]
}

// Booked meeting rooms are "resource" attendees; their displayName is the room name.
function roomName(ev: GoogleEventItem): string | null {
  const names = (ev.attendees ?? []).filter(a => a.resource && a.displayName).map(a => a.displayName!)
  return names.length > 0 ? names.join(', ') : null
}

// Calendar event titles that mark a climbing session — Hebrew for "training" and "climbing".
const CLIMBING_TITLE_KEYWORDS = ['אימון', 'טיפוס']

function isClimbingSessionTitle(title: string): boolean {
  return CLIMBING_TITLE_KEYWORDS.some(keyword => title.includes(keyword))
}

// Events with no attendees list are the user's own (no guests invited), which
// Google never asks you to RSVP to — treat those as accepted. Otherwise only
// keep events the user has explicitly accepted; declined/tentative/needsAction
// invites are excluded from sync entirely so they never reach the dashboard,
// calendar views, or AI focus summaries.
function isAcceptedByMe(ev: GoogleEventItem): boolean {
  const self = ev.attendees?.find(a => a.self)
  return !self || self.responseStatus === 'accepted'
}

// Event end times are plain wall-clock strings (no offset) in the calendar's own
// timezone, which for this single-user app is always Asia/Jerusalem — same
// assumption the rest of the app makes (due_date/due_time are parsed as local time).
function addMinutesToWallClock(dateStr: string, timeStr: string, minutes: number): { date: string; time: string } {
  const d = new Date(`${dateStr}T${timeStr}Z`)
  d.setUTCMinutes(d.getUTCMinutes() + minutes)
  return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 19) }
}

// Converts an Asia/Jerusalem wall-clock date+time into the actual UTC instant,
// without assuming a fixed offset (so it's correct across DST transitions).
function jerusalemWallClockToUtcIso(dateStr: string, timeStr: string): string {
  const guess = new Date(`${dateStr}T${timeStr}Z`)
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem',
    hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
  const parts: Record<string, string> = {}
  for (const p of fmt.formatToParts(guess)) parts[p.type] = p.value
  const wallClockOfGuessAsUtc = Date.UTC(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour) === 24 ? 0 : Number(parts.hour), Number(parts.minute), Number(parts.second),
  )
  const offsetMs = wallClockOfGuessAsUtc - guess.getTime()
  return new Date(guess.getTime() - offsetMs).toISOString()
}

async function getAllAccounts(supabase: SupabaseClient): Promise<AccountRow[]> {
  const { data } = await supabase
    .from('google_accounts')
    .select('id, user_id, refresh_token, access_token, access_token_expires_at')
    .is('deleted_at', null)
  return (data ?? []) as AccountRow[]
}

async function getAccessToken(
  supabase: SupabaseClient,
  account: AccountRow,
  clientId: string,
  clientSecret: string,
): Promise<string | null> {
  let accessToken = account.access_token
  const expiresAt = account.access_token_expires_at ? new Date(account.access_token_expires_at).getTime() : 0
  if (accessToken && expiresAt - Date.now() >= 60_000) return accessToken

  const refreshRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: account.refresh_token,
      grant_type: 'refresh_token',
    }),
  })
  if (!refreshRes.ok) {
    const body = await refreshRes.text()
    console.error(`[fetch-google-calendar] token refresh failed for account ${account.id}: ${refreshRes.status} ${body}`)
    return null
  }

  const refreshed = await refreshRes.json()
  accessToken = refreshed.access_token
  const newExpiresAt = new Date(Date.now() + (refreshed.expires_in ?? 3600) * 1000).toISOString()
  await supabase
    .from('google_accounts')
    .update({ access_token: accessToken, access_token_expires_at: newExpiresAt, updated_at: new Date().toISOString() })
    .eq('id', account.id)
  return accessToken
}

// `climbing` is whether the user has climbing session detection on: the sync is also what records that a
// session ended and makes its "Log a climb" task.
async function syncCalendarForAccount(supabase: SupabaseClient, account: AccountRow, clientId: string, clientSecret: string, climbing = true) {
  const accessToken = await getAccessToken(supabase, account, clientId, clientSecret)
  if (!accessToken) {
    console.error(`[fetch-google-calendar] no access token for account ${account.id}, skipping`)
    return
  }

  const timeMin = new Date(new Date(Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)).toISOString()
  const timeMax = new Date(Date.now() + SYNC_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const params = new URLSearchParams({
    timeMin,
    timeMax,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '250',
  })

  const res = await fetch(`${CALENDAR_BASE}?${params}`, { headers: { Authorization: `Bearer ${accessToken}` } })
  if (!res.ok) {
    const body = await res.text()
    console.error(`[fetch-google-calendar] calendar API failed for account ${account.id}: ${res.status} ${body}`)
    return // insufficient scope / upstream error — best-effort, leave cache as-is
  }

  const data: { items?: GoogleEventItem[] } = await res.json()
  const events = (data.items ?? [])
    .filter(ev => ev.status !== 'cancelled' && (ev.start.date || ev.start.dateTime) && isAcceptedByMe(ev))
    .map(ev => ({
      id: ev.id,
      title: ev.summary ?? '(No title)',
      eventDate: ev.start.date ?? ev.start.dateTime!.slice(0, 10),
      eventTime: ev.start.dateTime ? ev.start.dateTime.slice(11, 19) : null,
      eventEndDate: ev.end.date ?? ev.end.dateTime?.slice(0, 10) ?? null,
      eventEndTime: ev.end.dateTime ? ev.end.dateTime.slice(11, 19) : null,
      location: ev.location ?? null,
      room: roomName(ev),
      htmlLink: ev.htmlLink,
      attendees: ev.attendees
        ?.filter(a => !a.resource)
        .map(a => ({
          name: a.displayName ?? null,
          email: a.email ?? null,
          status: a.responseStatus ?? 'needsAction',
          self: a.self ?? false,
          organizer: a.organizer ?? false,
        })) ?? null,
    }))

  await syncInvites(supabase, account, data.items ?? [])

  const { data: existingRows, error: selectError } = await supabase
    .from('events')
    .select('google_event_id, source, title, event_date, event_time, event_end_date, event_end_time')
    .eq('user_id', account.user_id)
    .eq('google_account_id', account.id)
  if (selectError) {
    console.error(`[fetch-google-calendar] select existing events failed for account ${account.id}: ${JSON.stringify(selectError)}`)
    return
  }

  // Before the stale delete below: the cache only keeps events from today onward, so an ended
  // session is still in existingRows now but gone after the next day's sync.
  try {
    if (climbing) await recordEndedClimbingSession(supabase, account.user_id, [
      ...(existingRows ?? []).filter(r => isClimbingSessionTitle(r.title ?? '')).map(r => ({
        eventDate: r.event_date as string,
        eventTime: r.event_time as string | null,
        eventEndDate: r.event_end_date as string | null,
        eventEndTime: r.event_end_time as string | null,
      })),
      ...events.filter(e => isClimbingSessionTitle(e.title)),
    ])
  } catch (err) {
    console.error(`[fetch-google-calendar] recording ended climbing session failed for account ${account.id}:`, err)
  }

  const rows = events.map(e => ({
    user_id: account.user_id,
    title: e.title,
    event_date: e.eventDate,
    event_time: e.eventTime,
    event_end_date: e.eventEndDate,
    event_end_time: e.eventEndTime,
    location: e.location,
    room: e.room,
    source: 'google',
    google_event_id: e.id,
    google_account_id: account.id,
    html_link: e.htmlLink,
    attendees: e.attendees,
  }))

  // Events the app created (source 'local') are refreshed in place and never deleted; only the
  // pure cache rows are inserted, refreshed and pruned here. See _shared/calendarCache.ts.
  const plan = planCalendarSync(rows, (existingRows ?? []) as { google_event_id: string | null; source: string }[])

  if (plan.cacheRows.length > 0) {
    const { error: upsertError } = await supabase.from('events').upsert(plan.cacheRows, { onConflict: 'user_id,google_account_id,google_event_id' })
    if (upsertError) {
      console.error(`[fetch-google-calendar] upsert failed for account ${account.id}: ${JSON.stringify(upsertError)}`)
      return
    }
  }

  // An update, not an upsert: if the app deleted the event a moment ago, it must not come back.
  await Promise.all(plan.ownRows.map(async ({ user_id, google_account_id, google_event_id, ...details }) => {
    const { error: updateError } = await supabase
      .from('events')
      .update(details)
      .eq('user_id', user_id)
      .eq('google_account_id', google_account_id)
      .eq('google_event_id', google_event_id)
    if (updateError) console.error(`[fetch-google-calendar] update of ${google_event_id} failed for account ${account.id}: ${JSON.stringify(updateError)}`)
  }))
  console.log(`[fetch-google-calendar] synced ${rows.length} events for account ${account.id}`)

  if (plan.staleIds.length > 0) {
    await supabase.from('events').delete().eq('user_id', account.user_id).eq('google_account_id', account.id).eq('source', 'google').in('google_event_id', plan.staleIds)
  }

  // Only today onward: the synced window now reaches back HISTORY_DAYS, and a "Log a climb" task for
  // every past session in it would be due, and remind, for sessions that are long over.
  const today = todayInTZ()
  if (climbing) await createClimbingLogTasks(supabase, account.user_id, events.filter(e => e.eventDate >= today))
}

// Keeps calendar_invites in step with the invites Google returned (see _shared/calendarInvites.ts).
// Best effort: before the migration is applied the table is missing, and the event sync must go on.
async function syncInvites(supabase: SupabaseClient, account: AccountRow, items: GoogleEventItem[]) {
  try {
    const rows = inviteRows(items, account.user_id, account.id, todayInTZ())
    if (rows.length > 0) {
      const { error } = await supabase.from('calendar_invites')
        .upsert(rows.map(r => ({ ...r, updated_at: new Date().toISOString() })), { onConflict: 'user_id,google_account_id,google_event_id' })
      if (error) { console.error(`[fetch-google-calendar] invites upsert failed for account ${account.id}: ${JSON.stringify(error)}`); return }
    }
    const { data: stored, error: readError } = await supabase.from('calendar_invites').select('google_event_id')
      .eq('user_id', account.user_id).eq('google_account_id', account.id)
    if (readError) { console.error(`[fetch-google-calendar] invites read failed for account ${account.id}: ${JSON.stringify(readError)}`); return }
    const stale = staleInviteIds((stored ?? []).map(r => r.google_event_id as string), rows)
    if (stale.length > 0) {
      await supabase.from('calendar_invites').delete().eq('user_id', account.user_id).eq('google_account_id', account.id).in('google_event_id', stale)
    }
  } catch (err) {
    console.error(`[fetch-google-calendar] invites sync failed for account ${account.id}:`, err)
  }
}

// Remembers the date of the latest climbing session that has finished, which the home widget uses
// to glow until a session is logged. Only ever moves forward. Best-effort: a failure here must not
// fail the calendar sync (and, before the migration is applied, the column read just errors).
async function recordEndedClimbingSession(supabase: SupabaseClient, userId: string, sessions: SessionTimes[]) {
  const ended = latestEndedSessionDate(sessions, todayInTZ(), timeInTZ())
  if (!ended) return

  const { data: current, error: readError } = await supabase
    .from('user_settings')
    .select('climbing_session_ended_on')
    .eq('user_id', userId)
    .maybeSingle()
  if (readError) {
    console.error(`[fetch-google-calendar] read climbing_session_ended_on failed for user ${userId}: ${JSON.stringify(readError)}`)
    return
  }
  const previous = current?.climbing_session_ended_on as string | null | undefined
  if (previous && previous >= ended) return

  const { error: writeError } = await supabase
    .from('user_settings')
    .upsert({ user_id: userId, climbing_session_ended_on: ended }, { onConflict: 'user_id' })
  if (writeError) {
    console.error(`[fetch-google-calendar] write climbing_session_ended_on failed for user ${userId}: ${JSON.stringify(writeError)}`)
  }
}

// Every climbing session synced from the calendar gets a matching "Log a climb"
// task, due 15 minutes after the session ends, so logging the climb is never
// forgotten. Deduped per event via todos.source_event_id since this sync runs
// on a recurring schedule.
async function createClimbingLogTasks(
  supabase: SupabaseClient,
  userId: string,
  events: { id: string; title: string; eventDate: string; eventEndDate: string | null; eventEndTime: string | null }[],
) {
  const climbingEvents = events.filter(e => isClimbingSessionTitle(e.title))
  if (climbingEvents.length === 0) return

  const { data: existingTasks } = await supabase
    .from('todos')
    .select('source_event_id')
    .eq('user_id', userId)
    .in('source_event_id', climbingEvents.map(e => e.id))
  const alreadyCreated = new Set((existingTasks ?? []).map(t => t.source_event_id as string))

  const newTasks = climbingEvents
    .filter(e => !alreadyCreated.has(e.id))
    .map(e => {
      const endDate = e.eventEndDate ?? e.eventDate
      if (!e.eventEndTime) {
        return {
          user_id: userId,
          title: 'Log a climb',
          notes: `Auto-created from calendar event "${e.title}"`,
          due_date: endDate,
          due_time: null,
          reminder_enabled: false,
          remind_at: null,
          source: 'local',
          source_event_id: e.id,
        }
      }
      const due = addMinutesToWallClock(endDate, e.eventEndTime, 15)
      return {
        user_id: userId,
        title: 'Log a climb',
        notes: `Auto-created from calendar event "${e.title}"`,
        due_date: due.date,
        due_time: due.time,
        reminder_enabled: true,
        remind_at: jerusalemWallClockToUtcIso(due.date, due.time),
        source: 'local',
        source_event_id: e.id,
      }
    })

  if (newTasks.length > 0) {
    await supabase.from('todos').insert(newTasks)
  }
}

Deno.serve(async (req: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const cronSecret = Deno.env.get('CRON_SECRET')
  const clientId = Deno.env.get('GOOGLE_CLIENT_ID')
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET')

  if (!supabaseUrl || !serviceRoleKey || !clientId || !clientSecret) {
    return new Response(JSON.stringify({ error: 'MISSING_CONFIG' }), { status: 500 })
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey)
  const authHeader = req.headers.get('authorization') ?? ''
  const isCron = Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`

  // Only for the accounts of users who have Google Calendar sync on.
  const modules = await loadModuleConfigs(supabase)
  const syncing = (accounts: AccountRow[]) => accounts.filter(a => featureOn(modules, a.user_id, 'calendar.googleSync'))
  const sync = (account: AccountRow) => syncCalendarForAccount(supabase, account, clientId, clientSecret, featureOn(modules, account.user_id, 'climbing.sessionDetection'))

  if (isCron) {
    const accounts = syncing(await getAllAccounts(supabase))
    const results = await Promise.allSettled(accounts.map(sync))
    const errors = results.filter(r => r.status === 'rejected').length
    return new Response(JSON.stringify({ processed: results.length, errors }), { status: 200 })
  }

  if (!authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), { status: 401 })
  }
  const jwt = authHeader.slice('Bearer '.length)
  const { data: userData, error: userError } = await supabase.auth.getUser(jwt)
  if (userError || !userData.user) {
    return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), { status: 401 })
  }

  try {
    const accounts = syncing((await getAllAccounts(supabase)).filter(a => a.user_id === userData.user.id))
    await Promise.all(accounts.map(sync))
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return new Response(JSON.stringify({ error: message }), { status: 502 })
  }
})
