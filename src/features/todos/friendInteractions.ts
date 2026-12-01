import { supabase } from '../../supabase'
import { featureOn } from '../modules/moduleStore'

// Fire-and-forget: the edge function checks for linked friends itself and
// no-ops if there are none, so callers don't need to pre-check.
//
// With friend links switched off nothing is logged: the links are hidden, so completing a task mustn't
// quietly update how long it has been since you saw someone.
export function logFriendInteractionsForCompletedTask(todoId: string) {
  if (!featureOn('tasks.friendLinks')) return
  supabase.functions
    .invoke('create-task-friend-interactions', { body: { todo_id: todoId } })
    .catch(err => console.error('Failed to log friend interactions for completed task', err))
}
