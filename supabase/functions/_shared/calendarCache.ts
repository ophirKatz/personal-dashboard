// How the Google Calendar sync (fetch-google-calendar) treats rows the app already has.
//
// The events table holds two kinds of row that carry a Google event id:
//   - source 'google': a cached copy of an event that lives only on Google. The sync owns these:
//     it inserts them, refreshes them and deletes them once Google stops returning them.
//   - source 'local': an event created in the app, which the app also put on Google and linked by
//     its Google id. The user owns these. The sync may refresh what Google knows better (the
//     guests' replies, the link) but must not turn the row into a cache row, and must not delete
//     it: it keeps its friends and reminders, and it stays after the day it was on has passed.

export type ExistingRow = { google_event_id: string | null; source: string }

export type SyncPlan<R> = {
  // To upsert as cache rows (source 'google').
  cacheRows: R[]
  // Fresh details for events the app created; to be applied as updates to the existing rows
  // (never as an upsert, which would bring back a row the app deleted a moment ago).
  ownRows: Omit<R, 'source'>[]
  // Google ids of cache rows that Google no longer returns.
  staleIds: string[]
}

export function planCalendarSync<R extends { google_event_id: string; source: string }>(rows: R[], existing: ExistingRow[]): SyncPlan<R> {
  const ownIds = new Set<string>()
  const cachedIds = new Set<string>()
  for (const row of existing) {
    if (!row.google_event_id) continue
    ;(row.source === 'local' ? ownIds : cachedIds).add(row.google_event_id)
  }

  const cacheRows: R[] = []
  const ownRows: Omit<R, 'source'>[] = []
  for (const row of rows) {
    if (ownIds.has(row.google_event_id)) {
      const { source: _source, ...rest } = row
      ownRows.push(rest)
    } else {
      cacheRows.push(row)
    }
  }

  const currentIds = new Set(rows.map(r => r.google_event_id))
  return { cacheRows, ownRows, staleIds: [...cachedIds].filter(id => !currentIds.has(id)) }
}
