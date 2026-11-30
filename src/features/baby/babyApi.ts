// Everything the baby tracker says to Supabase. Row access is decided by the database (see
// supabase/migrations/20261128_add_baby_tracker.sql and 20261130_add_families.sql), not here:
// these calls just ask.
import { supabase } from '../../supabase'
import { resolveAccept, type AcceptOutcome } from './babyInvites'
import type { Baby, BabyEvent, Family, FamilyInvite, FamilyMember, FamilyRole, EventDraft } from './babyEvents'

/** A family the signed-in person is in, and what they may do there. */
export type MyFamily = { family: Family; role: FamilyRole; displayName: string }

const FAMILY_COLUMNS = 'id, name'
const BABY_COLUMNS = 'id, family_id, name, birth_date, sex'
const EVENT_COLUMNS =
  'id, baby_id, type, started_at, ended_at, in_progress, details, note, logged_by, updated_by, created_at, updated_at, deleted_at'
const MEMBER_COLUMNS = 'family_id, user_id, role, display_name, created_at, removed_at'
const INVITE_COLUMNS = 'id, family_id, token, role, invited_email, expires_at, accepted_at, revoked_at, created_at'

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

// --- Families -------------------------------------------------------------------------------

/** The families this person is currently in, oldest first. */
export async function loadMyFamilies(userId: string): Promise<MyFamily[]> {
  const { data, error } = await supabase
    .from('family_members')
    .select(`role, display_name, family:families(${FAMILY_COLUMNS})`)
    .eq('user_id', userId)
    .is('removed_at', null)
    .order('created_at')
  if (error) throw error
  return (data ?? []).flatMap(row => {
    const family = (Array.isArray(row.family) ? row.family[0] : row.family) as Family | undefined
    return family ? [{ family, role: row.role as FamilyRole, displayName: row.display_name as string }] : []
  })
}

/** Makes a family with the caller as its first parent. A blank name becomes "Our family". */
export async function createFamily(input: { name: string; displayName: string }): Promise<string> {
  const { data, error } = await supabase.rpc('create_family', { p_name: input.name, p_display_name: input.displayName })
  if (error) throw error
  return data as string
}

export async function updateFamily(id: string, patch: { name: string }): Promise<Family> {
  const { data, error } = await supabase.from('families').update(patch).eq('id', id).select(FAMILY_COLUMNS).single()
  if (error) throw error
  return data as Family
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

// --- People ---------------------------------------------------------------------------------

/** Everyone who has ever been in the family, including people who left (their name stays on their entries). */
export async function loadMembers(familyId: string): Promise<FamilyMember[]> {
  const { data, error } = await supabase.from('family_members').select(MEMBER_COLUMNS).eq('family_id', familyId).order('created_at')
  if (error) throw error
  return (data ?? []) as FamilyMember[]
}

export async function renameMember(familyId: string, userId: string, displayName: string): Promise<void> {
  const { error } = await supabase.from('family_members').update({ display_name: displayName }).eq('family_id', familyId).eq('user_id', userId)
  if (error) throw error
}

/** Leaving, or removing someone else. The row stays, so older entries keep their author's name. */
export async function removeMember(familyId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('family_members')
    .update({ removed_at: new Date().toISOString() })
    .eq('family_id', familyId)
    .eq('user_id', userId)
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

// --- Invites --------------------------------------------------------------------------------

/** Links that could still be used. */
export async function loadInvites(familyId: string): Promise<FamilyInvite[]> {
  const { data, error } = await supabase
    .from('family_invites')
    .select(INVITE_COLUMNS)
    .eq('family_id', familyId)
    .is('accepted_at', null)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as FamilyInvite[]
}

export async function createInvite(familyId: string, email: string | null): Promise<FamilyInvite> {
  const { data, error } = await supabase
    .from('family_invites')
    .insert({ family_id: familyId, invited_email: email, role: 'parent' })
    .select(INVITE_COLUMNS)
    .single()
  if (error) throw error
  return data as FamilyInvite
}

export async function revokeInvite(id: string): Promise<void> {
  const { error } = await supabase.from('family_invites').update({ revoked_at: new Date().toISOString() }).eq('id', id)
  if (error) throw error
}

export async function acceptInvite(token: string, displayName: string): Promise<AcceptOutcome> {
  const { data, error } = await supabase.rpc('accept_family_invite', { p_token: token, p_display_name: displayName })
  return resolveAccept(data, error)
}

export function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
    return (error as { message: string }).message
  }
  return 'Something went wrong.'
}
