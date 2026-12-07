import { supabase } from '../../../supabase'
import type { GameKey } from './levelMeta'

export async function fetchCompletedLevels(game: GameKey): Promise<Set<number>> {
  const { data } = await supabase.from('game_level_progress').select('level').eq('game_key', game)
  return new Set((data ?? []).map(row => row.level as number))
}

export async function saveCompletedLevel(game: GameKey, level: number): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const { error } = await supabase
    .from('game_level_progress')
    .upsert({ user_id: user.id, game_key: game, level }, { onConflict: 'user_id,game_key,level', ignoreDuplicates: true })
  if (error) console.error('Could not save game progress', error)
}

/** Level 1 is always open; any other opens once the level before it is completed. */
export function isUnlocked(completed: Set<number>, level: number): boolean {
  return level === 1 || completed.has(level - 1) || completed.has(level)
}
