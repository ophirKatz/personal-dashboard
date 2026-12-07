import { useEffect, useState } from 'react'
import { supabase } from '../../supabase'
import { loadMembers, loadMyFamilies } from '../family/familyApi'

// Handing a task to someone in the family. The database decides who may (see
// supabase/migrations/20261207_move_todo_to_family_member.sql): these calls just ask.

/** Someone a task can be handed to: another active member of a family the person is in. */
export type MoveTarget = { userId: string; name: string; familyName: string }

/** Everyone else in the person's families, once each (someone in two families is listed once). */
export async function loadMoveTargets(userId: string): Promise<MoveTarget[]> {
  const families = await loadMyFamilies(userId)
  const perFamily = await Promise.all(
    families.map(async ({ family }) => (await loadMembers(family.id)).map(member => ({ member, family }))),
  )
  const seen = new Set<string>()
  const targets: MoveTarget[] = []
  for (const { member, family } of perFamily.flat()) {
    if (member.removed_at || member.user_id === userId || seen.has(member.user_id)) continue
    seen.add(member.user_id)
    targets.push({ userId: member.user_id, name: member.display_name, familyName: family.name })
  }
  return targets
}

/** Hands one of the person's own local tasks to someone in their family. It is theirs afterwards. */
export async function moveTodoToMember(todoId: string, targetUserId: string): Promise<void> {
  const { error } = await supabase.rpc('move_todo_to_family_member', { p_todo_id: todoId, p_target_user_id: targetUserId })
  if (error) throw error
}

/** Who the person can move tasks to. Empty while the feature is off, while loading, or if they are alone. */
export function useMoveTargets(userId: string | null, enabled: boolean): MoveTarget[] {
  const [targets, setTargets] = useState<MoveTarget[]>([])

  useEffect(() => {
    if (!userId || !enabled) {
      setTargets([])
      return
    }
    let alive = true
    loadMoveTargets(userId)
      .then(found => alive && setTargets(found))
      // The button simply doesn't show if the family can't be read.
      .catch(() => alive && setTargets([]))
    return () => {
      alive = false
    }
  }, [userId, enabled])

  return targets
}
