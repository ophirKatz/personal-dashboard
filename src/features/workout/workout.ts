import { format, parseISO, subDays } from 'date-fns'
import { supabase } from '../../supabase'
import type { WorkoutExercise, WorkoutLog, WorkoutLogExercise, WorkoutPreset, WorkoutPresetExercise, WorkoutSettings } from '../../supabase'
import { BUILTIN_EXERCISES } from './exerciseIcons'
import { normalizeReminderTimes } from './workoutTracking'
import type { StatsLog } from './workoutStats'
import { amountColumns, isDistanceExercise } from './workoutUtils'
import { featureOn } from '../modules/moduleStore'

export type PresetWithExercises = WorkoutPreset & { items: WorkoutPresetExercise[] }
export type LogWithExercises = WorkoutLog & { items: WorkoutLogExercise[] }

// One editable row of a workout instance (either a new log or an edit).
export type WorkoutDraftItem = {
  exercise_id: string | null
  exercise_name: string
  icon: string
  sets: number
  reps: number
  // Kilometres, for distance exercises (running); null for sets x reps.
  distance_km: number | null
}

// One exercise of a preset being edited.
export type PresetDraftItem = { exercise_id: string; sets: number; reps: number; distance_km: number | null }

// Built-ins are seeded lazily per user; the unique index makes this idempotent.
export async function ensureBuiltinExercises(userId: string): Promise<void> {
  await supabase.from('workout_exercises').upsert(
    BUILTIN_EXERCISES.map(e => ({ user_id: userId, name: e.name, icon: e.key, builtin_key: e.key })),
    { onConflict: 'user_id,builtin_key', ignoreDuplicates: true },
  )
}

export async function loadExercises(): Promise<WorkoutExercise[]> {
  const { data } = await supabase.from('workout_exercises').select('*').order('created_at').order('name')
  // Without distance tracking the distance exercises (running) aren't offered; what was logged stays in the history.
  const exercises = data ?? []
  return featureOn('workout.distanceTracking') ? exercises : exercises.filter(e => !isDistanceExercise(e))
}

export async function loadPresets(): Promise<PresetWithExercises[]> {
  const [{ data: presets }, { data: items }] = await Promise.all([
    supabase.from('workout_presets').select('*').order('created_at'),
    supabase.from('workout_preset_exercises').select('*').order('position'),
  ])
  return (presets ?? []).map(p => ({ ...p, items: (items ?? []).filter(i => i.preset_id === p.id) }))
}

export async function loadLogs(limit = 100): Promise<LogWithExercises[]> {
  const { data: logs } = await supabase
    .from('workout_logs')
    .select('*')
    .order('log_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit)
  if (!logs?.length) return []
  const { data: items } = await supabase
    .from('workout_log_exercises')
    .select('*')
    .in('log_id', logs.map(l => l.id))
    .order('position')
  return logs.map(l => ({ ...l, items: (items ?? []).filter(i => i.log_id === l.id) }))
}

// One API response is capped (1000 rows by default), so the statistics read the history a page at a time.
const STATS_PAGE_SIZE = 1000

// Every logged workout with its exercises, newest first, for the statistics tab. Throws if a page
// can't be read: totals built from a partial history would be wrong without looking it.
export async function loadWorkoutStats(): Promise<StatsLog[]> {
  const logs: StatsLog[] = []
  for (let from = 0; ; from += STATS_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('workout_logs')
      .select('id, log_date, workout_log_exercises(*)')
      .order('log_date', { ascending: false })
      .order('id') // a tiebreak, so a page boundary inside one day can't repeat or skip a workout
      .range(from, from + STATS_PAGE_SIZE - 1)
    if (error) throw error
    const rows = data ?? []
    for (const row of rows) logs.push({ id: row.id, log_date: row.log_date, items: row.workout_log_exercises ?? [] })
    if (rows.length < STATS_PAGE_SIZE) return logs
  }
}

// Far enough back for any realistic streak; the owed-workouts walk reaches further when tracking began earlier.
const STREAK_LOOKBACK_DAYS = 400

export type WorkoutTracking = {
  // Null when the settings table can't be read (e.g. migration not applied yet): no carry-over, no reminders.
  settings: WorkoutSettings | null
  // One entry per logged workout (two on a day appear twice), newest first.
  days: string[]
}

function toSettings(row: WorkoutSettings): WorkoutSettings {
  return { ...row, reminder_times: normalizeReminderTimes(row.reminder_times) }
}

// The user's settings row, created on first use with tracking starting today so past days never count as missed.
export async function ensureWorkoutSettings(todayStr: string): Promise<WorkoutSettings | null> {
  const read = () => supabase.from('workout_settings').select('*').maybeSingle()
  const { data, error } = await read()
  if (error) return null
  if (data) return toSettings(data)
  await supabase.from('workout_settings').upsert({ tracking_start_date: todayStr }, { onConflict: 'user_id', ignoreDuplicates: true })
  const { data: created } = await read()
  return created ? toSettings(created) : null
}

export async function loadWorkoutTracking(todayStr: string): Promise<WorkoutTracking> {
  const settings = await ensureWorkoutSettings(todayStr)
  const lookback = format(subDays(parseISO(todayStr), STREAK_LOOKBACK_DAYS), 'yyyy-MM-dd')
  const since = settings && settings.tracking_start_date < lookback ? settings.tracking_start_date : lookback
  const { data } = await supabase
    .from('workout_logs')
    .select('log_date')
    .gte('log_date', since)
    .order('log_date', { ascending: false })
  return { settings, days: (data ?? []).map(r => r.log_date as string) }
}

type SettingsPatch = Partial<Pick<WorkoutSettings, 'tracking_start_date' | 'reminder_enabled' | 'reminder_times'>>

// Returns an error message, or null on success.
export async function updateWorkoutSettings(userId: string, patch: SettingsPatch): Promise<string | null> {
  const { error } = await supabase.from('workout_settings').update(patch).eq('user_id', userId)
  return error?.message ?? null
}

async function replaceLogItems(userId: string, logId: string, items: WorkoutDraftItem[]) {
  await supabase.from('workout_log_exercises').delete().eq('log_id', logId)
  if (items.length === 0) return
  await supabase.from('workout_log_exercises').insert(
    items.map((it, position) => ({
      exercise_id: it.exercise_id,
      exercise_name: it.exercise_name,
      icon: it.icon,
      ...amountColumns(it),
      user_id: userId,
      log_id: logId,
      position,
    })),
  )
}

export async function createLog(
  userId: string,
  data: { preset_id: string | null; preset_name: string | null; log_date: string; notes: string | null; items: WorkoutDraftItem[] },
): Promise<void> {
  const { items, ...log } = data
  const { data: created, error } = await supabase
    .from('workout_logs')
    .insert({ ...log, user_id: userId })
    .select('id')
    .single()
  if (error || !created) throw error ?? new Error('Failed to log workout')
  await replaceLogItems(userId, created.id, items)
}

export async function updateLog(
  log: WorkoutLog,
  data: { log_date: string; notes: string | null; items: WorkoutDraftItem[] },
): Promise<void> {
  await supabase.from('workout_logs').update({ log_date: data.log_date, notes: data.notes }).eq('id', log.id)
  await replaceLogItems(log.user_id, log.id, data.items)
}

export async function deleteLog(id: string): Promise<void> {
  await supabase.from('workout_logs').delete().eq('id', id)
}

export async function savePreset(
  userId: string,
  preset: { id?: string; name: string; items: PresetDraftItem[] },
): Promise<void> {
  let id = preset.id
  if (id) {
    await supabase.from('workout_presets').update({ name: preset.name }).eq('id', id)
    await supabase.from('workout_preset_exercises').delete().eq('preset_id', id)
  } else {
    const { data: existing } = await supabase.from('workout_presets').select('id').limit(1)
    const { data, error } = await supabase
      .from('workout_presets')
      .insert({ user_id: userId, name: preset.name, is_default: !existing?.length })
      .select('id')
      .single()
    if (error || !data) throw error ?? new Error('Failed to save preset')
    id = data.id
  }
  if (preset.items.length > 0) {
    await supabase.from('workout_preset_exercises').insert(
      preset.items.map((it, position) => ({
        exercise_id: it.exercise_id,
        ...amountColumns(it),
        user_id: userId,
        preset_id: id!,
        position,
      })),
    )
  }
}

export async function setDefaultPreset(id: string): Promise<void> {
  // Clear first: the partial unique index allows only one default per user.
  await supabase.from('workout_presets').update({ is_default: false }).eq('is_default', true)
  await supabase.from('workout_presets').update({ is_default: true }).eq('id', id)
}

export async function deletePreset(preset: WorkoutPreset): Promise<void> {
  await supabase.from('workout_presets').delete().eq('id', preset.id)
  if (preset.is_default) {
    const { data } = await supabase.from('workout_presets').select('id').order('created_at').limit(1)
    if (data?.[0]) await setDefaultPreset(data[0].id)
  }
}

export async function addExercise(userId: string, name: string, icon: string): Promise<void> {
  await supabase.from('workout_exercises').insert({ user_id: userId, name, icon })
}

export async function deleteExercise(id: string): Promise<void> {
  await supabase.from('workout_exercises').delete().eq('id', id)
}
