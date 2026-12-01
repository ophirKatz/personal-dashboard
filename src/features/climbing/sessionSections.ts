// The gym sections a session was in: any number of them, kept as one link row for each
// (climbing_session_sections). A session in none has no rows.
import { supabase } from '../../supabase'

// What to add and what to take off to turn `before` into `after`; a section in both is left alone.
export function diffSectionIds(before: readonly string[], after: readonly string[]): { add: string[]; remove: string[] } {
  const had = new Set(before)
  const wants = new Set(after)
  return {
    add: [...wants].filter(id => !had.has(id)),
    remove: [...had].filter(id => !wants.has(id)),
  }
}

// Section ids by session id, for the sessions given. Sessions in no section are left out; a failed
// read (e.g. before the table exists) reads as no sections rather than failing the page.
export async function loadSessionSectionIds(sessionIds: string[]): Promise<Record<string, string[]>> {
  if (sessionIds.length === 0) return {}
  const { data, error } = await supabase
    .from('climbing_session_sections')
    .select('session_id, section_id')
    .in('session_id', sessionIds)
  if (error) return {}
  const bySession: Record<string, string[]> = {}
  for (const row of (data ?? []) as { session_id: string; section_id: string }[]) {
    (bySession[row.session_id] ??= []).push(row.section_id)
  }
  return bySession
}

/**
 * Makes the session's sections `after`, given that they are `before` now (nothing, for a new
 * session). Only the difference is written. Like the climbs it is saved with, a failure is logged
 * rather than shown: the session itself is already saved.
 */
export async function saveSessionSections(sessionId: string, userId: string, before: readonly string[], after: readonly string[]): Promise<void> {
  const { add, remove } = diffSectionIds(before, after)

  if (remove.length > 0) {
    const { error } = await supabase
      .from('climbing_session_sections')
      .delete()
      .eq('session_id', sessionId)
      .in('section_id', remove)
    if (error) console.error('Could not remove a session section', error)
  }

  if (add.length > 0) {
    const { error } = await supabase
      .from('climbing_session_sections')
      .insert(add.map(section_id => ({ session_id: sessionId, section_id, user_id: userId })))
    if (error) console.error('Could not save a session section', error)
  }
}
