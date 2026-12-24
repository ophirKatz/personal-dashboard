// Everything the baby tracker says to Supabase about babies and their logs (the family itself is in
// ../family/familyApi.ts). Row access is decided by the database (see
// supabase/migrations/20261128_add_baby_tracker.sql and 20261130_add_families.sql), not here:
// these calls just ask.
import { supabase } from '../../supabase'
import type { Baby, BabyEvent, EventDraft } from './babyEvents'

export { errorMessage } from '../family/familyApi'

const BABY_COLUMNS = 'id, family_id, name, birth_date, sex'
const EVENT_COLUMNS =
  'id, baby_id, type, started_at, ended_at, in_progress, details, note, logged_by, updated_by, created_at, updated_at, deleted_at'

/** Most entries one load asks for: a few weeks of a newborn's log is a few hundred rows. */
const EVENT_LIMIT = 2000

function uniqueViolation(error: unknown, constraint: RegExp): boolean {
  const { code, message } = (error ?? {}) as { code?: string; message?: string }
  return code === '23505' && constraint.test(message ?? '')
}

/** Two phones tried to start the same kind of timer at once; the first one won. */
export function isTimerConflict(error: unknown): boolean {
  return uniqueViolation(error, /baby_events_one_running/)
}

/** This entry was already saved (a retry of a request that did arrive). */
export function isDuplicateId(error: unknown): boolean {
  return uniqueViolation(error, /baby_events_pkey/)
}

// --- Babies ---------------------------------------------------------------------------------

/** A family's babies in the order they were added; removed ones are left out. */
export async function loadBabies(familyId: string): Promise<Baby[]> {
  const { data, error } = await supabase
    .from('babies')
    .select(BABY_COLUMNS)
    .eq('family_id', familyId)
    .is('deleted_at', null)
    .order('created_at')
    .order('id')
  if (error) throw error
  return (data ?? []) as Baby[]
}

/** Babies that were removed, most recently removed first, so they can be brought back. */
export async function loadRemovedBabies(familyId: string): Promise<Baby[]> {
  const { data, error } = await supabase
    .from('babies')
    .select(BABY_COLUMNS)
    .eq('family_id', familyId)
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as Baby[]
}

export async function addBaby(familyId: string, input: { name: string; birthDate: string | null }): Promise<Baby> {
  const { data, error } = await supabase
    .from('babies')
    .insert({ family_id: familyId, name: input.name, birth_date: input.birthDate })
    .select(BABY_COLUMNS)
    .single()
  if (error) throw error
  return data as Baby
}

export async function updateBaby(id: string, patch: { name?: string; birth_date?: string | null }): Promise<Baby> {
  const { data, error } = await supabase.from('babies').update(patch).eq('id', id).select(BABY_COLUMNS).single()
  if (error) throw error
  return data as Baby
}

/** Removing a baby keeps its row and its log (marked deleted), so it can be brought back. */
export async function setBabyRemoved(id: string, removed: boolean): Promise<void> {
  const { error } = await supabase
    .from('babies')
    .update({ deleted_at: removed ? new Date().toISOString() : null })
    .eq('id', id)
  if (error) throw error
}

// --- Entries --------------------------------------------------------------------------------

export async function loadEvents(babyId: string, sinceIso: string): Promise<BabyEvent[]> {
  const { data, error } = await supabase
    .from('baby_events')
    .select(EVENT_COLUMNS)
    .eq('baby_id', babyId)
    .is('deleted_at', null)
    .gte('started_at', sinceIso)
    .order('started_at', { ascending: false })
    .limit(EVENT_LIMIT)
  if (error) throw error
  return (data ?? []) as BabyEvent[]
}

/** Timers still running, however long ago they started (a sleep nobody stopped). */
export async function loadRunningEvents(babyId: string): Promise<BabyEvent[]> {
  const { data, error } = await supabase
    .from('baby_events')
    .select(EVENT_COLUMNS)
    .eq('baby_id', babyId)
    .eq('in_progress', true)
    .is('deleted_at', null)
  if (error) throw error
  return (data ?? []) as BabyEvent[]
}

export async function insertEvent(event: BabyEvent): Promise<BabyEvent> {
  const { data, error } = await supabase
    .from('baby_events')
    .insert({
      id: event.id,
      baby_id: event.baby_id,
      type: event.type,
      started_at: event.started_at,
      ended_at: event.ended_at,
      in_progress: event.in_progress,
      details: event.details,
      note: event.note,
      logged_by: event.logged_by,
    })
    .select(EVENT_COLUMNS)
    .single()
  if (error) throw error
  return data as BabyEvent
}

export type EventPatch = Partial<EventDraft> & { deleted_at?: string | null }

export async function updateEvent(id: string, patch: EventPatch): Promise<BabyEvent> {
  const { data, error } = await supabase.from('baby_events').update(patch).eq('id', id).select(EVENT_COLUMNS).single()
  if (error) throw error
  return data as BabyEvent
}

// --- Checklist ------------------------------------------------------------------------------

export type ChecklistItem = {
  id: string
  baby_id: string
  section: string | null
  title: string
  details: string | null
  position: number
  done_at: string | null
}

const CHECKLIST_COLUMNS = 'id, baby_id, section, title, details, position, done_at'

export async function loadChecklist(babyId: string): Promise<ChecklistItem[]> {
  const { data, error } = await supabase
    .from('baby_checklist_items')
    .select(CHECKLIST_COLUMNS)
    .eq('baby_id', babyId)
    .is('deleted_at', null)
    .order('position')
    .order('created_at')
  if (error) throw error
  return (data ?? []) as ChecklistItem[]
}

export async function addChecklistItem(babyId: string, title: string, position: number): Promise<void> {
  const { error } = await supabase.from('baby_checklist_items').insert({ baby_id: babyId, title, position })
  if (error) throw error
}

export async function setChecklistItemDone(id: string, done: boolean): Promise<void> {
  const { error } = await supabase
    .from('baby_checklist_items')
    .update({ done_at: done ? new Date().toISOString() : null })
    .eq('id', id)
  if (error) throw error
}

/** The row is kept, marked deleted. */
export async function removeChecklistItem(id: string): Promise<void> {
  const { error } = await supabase.from('baby_checklist_items').update({ deleted_at: new Date().toISOString() }).eq('id', id)
  if (error) throw error
}
