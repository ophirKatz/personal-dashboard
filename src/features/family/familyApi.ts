// Everything the family pages say to Supabase. Row access is decided by the database (see
// supabase/migrations/20261130_add_families.sql), not here: these calls just ask.
import { supabase } from '../../supabase'
import { resolveAccept, type AcceptOutcome } from './familyInvites'
import type { Family, FamilyInvite, FamilyMember, FamilyRole, MyFamily } from './familyTypes'

const FAMILY_COLUMNS = 'id, name'
const MEMBER_COLUMNS = 'family_id, user_id, role, display_name, created_at, removed_at'
const INVITE_COLUMNS = 'id, family_id, token, role, invited_email, expires_at, accepted_at, revoked_at, created_at'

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

/** Makes a family with the caller as its first admin. A blank name becomes "Our family". */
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

/** Admins only (the database checks): make someone an admin or a member. A family keeps at least one admin. */
export async function setMemberRole(familyId: string, userId: string, role: FamilyRole): Promise<void> {
  const { error } = await supabase.from('family_members').update({ role }).eq('family_id', familyId).eq('user_id', userId)
  if (error) throw error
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

export async function createInvite(familyId: string, email: string | null, role: FamilyRole): Promise<FamilyInvite> {
  const { data, error } = await supabase
    .from('family_invites')
    .insert({ family_id: familyId, invited_email: email, role })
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
