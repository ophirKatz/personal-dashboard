// The family: the people who share data in the app (a baby's log, shopping lists). Row access is
// decided by the database (supabase/migrations/20261130_add_families.sql and
// 20261202_family_members_write_shared_data.sql).

/**
 * What a person may do in a family. Every member reads and writes the family's shared data; an
 * admin also manages the family: invites people, removes them, changes roles and renames it.
 * Stored as 'parent' (admin) and 'viewer' (member), names from when the family was only a baby's.
 */
export type FamilyRole = 'parent' | 'viewer'

export const ROLE_LABEL: Record<FamilyRole, string> = { parent: 'Admin', viewer: 'Member' }

export const isAdmin = (role: FamilyRole | null | undefined) => role === 'parent'

export type Family = {
  id: string
  name: string
}

export type FamilyMember = {
  family_id: string
  user_id: string
  role: FamilyRole
  display_name: string
  created_at: string
  removed_at: string | null
}

export type FamilyInvite = {
  id: string
  family_id: string
  token: string
  role: FamilyRole
  invited_email: string | null
  expires_at: string
  accepted_at: string | null
  revoked_at: string | null
  created_at: string
}

/** A family the signed-in person is in, and what they may do there. */
export type MyFamily = { family: Family; role: FamilyRole; displayName: string }
