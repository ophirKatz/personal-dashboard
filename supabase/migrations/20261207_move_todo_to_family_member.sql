-- Move one of your own tasks to another person in your family.
--
-- The todos policy is "user owns todos" (auth.uid() = user_id), so a client can neither write a row
-- for someone else nor hand one over. Opening that policy to the family would let every member read
-- and change each other's tasks, so the move is a function instead, which checks everything itself.
--
-- The task is re-assigned (user_id changes), not copied and removed: one statement, so it can't be
-- left half moved, and the task keeps its id, notes, due date, priority and recurrence.
--
-- Rules, all checked inside the function:
--   * the caller owns the task, and it is a local one (a Google task belongs to the caller's Google
--     account and would only break under someone else);
--   * the person it goes to is somebody else, and is in a family with the caller that both are still
--     in (removed_at is null), so it can't be sent to a stranger or to someone who left;
--   * auto-created "Log a climb" tasks lose their calendar link (source_event_id), or the next
--     calendar sync would make a copy of them for the original owner;
--   * notified_at is cleared so the new owner still gets the reminder.
-- The caller's friend links on the task (todo_friends) are left where they are: they carry the
-- caller's user_id, so the new owner can't see them and they have no effect for them. Nothing is
-- removed here (see CLAUDE.md: the Supabase MCP holds statements that remove rows).
--
-- Apart from this comment, the file is what is applied to the live project.

create function public.move_todo_to_family_member(p_todo_id uuid, p_target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;

  if p_target_user_id is null or p_target_user_id = v_uid then
    raise exception 'Pick someone else in your family' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.family_members mine
    join public.family_members theirs on theirs.family_id = mine.family_id
    where mine.user_id = v_uid and mine.removed_at is null
      and theirs.user_id = p_target_user_id and theirs.removed_at is null
  ) then
    raise exception 'That person is not in your family' using errcode = '42501';
  end if;

  update public.todos
  set user_id = p_target_user_id,
      source_event_id = null,
      notified_at = null
  where id = p_todo_id
    and user_id = v_uid
    and source = 'local';

  if not found then
    raise exception 'Only your own local tasks can be moved' using errcode = '42501';
  end if;
end;
$$;

-- Supabase grants EXECUTE on new public functions to anon and authenticated directly (CLAUDE.md).
revoke all on function public.move_todo_to_family_member(uuid, uuid) from public, anon;
grant execute on function public.move_todo_to_family_member(uuid, uuid) to authenticated;
