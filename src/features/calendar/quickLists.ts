// The quick-add drawer's own choices (event titles and people), kept in Supabase and edited by the
// user: the part that talks to the database. Choosing what to show from them is in quickEvent.ts.
import { supabase } from '../../supabase'
import type { QuickEventPerson, QuickEventTitle } from '../../supabase'
import { quickPersonRow, type Person } from './quickEvent'

export type QuickLists = { titles: QuickEventTitle[]; people: QuickEventPerson[] }

// One stable value for "nothing yet", so what is built from it is not rebuilt on every render.
export const NO_QUICK_LISTS: QuickLists = { titles: [], people: [] }

// Empty when the tables are not there yet, so adding an event works before the migration is applied.
export async function loadQuickLists(): Promise<QuickLists> {
  const [titles, people] = await Promise.all([
    supabase.from('quick_event_titles').select('*').order('position').order('created_at'),
    supabase.from('quick_event_people').select('*').order('position').order('created_at'),
  ])
  return {
    titles: titles.error ? [] : (titles.data ?? []) as QuickEventTitle[],
    people: people.error ? [] : (people.data ?? []) as QuickEventPerson[],
  }
}

type DbError = { code?: string; message?: string } | null

// What to tell the user when saving a choice failed.
function problem(error: NonNullable<DbError>, duplicate: string): Error {
  console.error('Could not save a quick choice', error)
  return new Error(error.code === '23505' ? duplicate : 'Could not save. Check your connection and try again.')
}

const nextPosition = (rows: { position: number }[]) => rows.reduce((max, r) => Math.max(max, r.position), -1) + 1

export async function addQuickTitle(userId: string, title: string, emoji: string | null, existing: QuickEventTitle[]): Promise<QuickEventTitle> {
  const { data, error } = await supabase
    .from('quick_event_titles')
    .insert({ user_id: userId, title: title.trim(), emoji, position: nextPosition(existing) })
    .select('*')
    .single()
  if (error || !data) throw problem(error ?? {}, 'That event is already in the list.')
  return data as QuickEventTitle
}

export async function updateQuickTitle(id: string, title: string, emoji: string | null): Promise<QuickEventTitle> {
  const { data, error } = await supabase.from('quick_event_titles').update({ title: title.trim(), emoji }).eq('id', id).select('*').single()
  if (error || !data) throw problem(error ?? {}, 'That event is already in the list.')
  return data as QuickEventTitle
}

export async function deleteQuickTitle(id: string): Promise<void> {
  const { error } = await supabase.from('quick_event_titles').delete().eq('id', id)
  if (error) throw problem(error, '')
}

export async function addQuickPerson(userId: string, person: Person, existing: QuickEventPerson[]): Promise<QuickEventPerson> {
  const { data, error } = await supabase
    .from('quick_event_people')
    .insert({ user_id: userId, ...quickPersonRow(person), position: nextPosition(existing) })
    .select('*')
    .single()
  if (error || !data) throw problem(error ?? {}, 'They are already in the list.')
  return data as QuickEventPerson
}

// Swaps who a chip is for, keeping its place in the list.
export async function updateQuickPerson(id: string, person: Person): Promise<QuickEventPerson> {
  const { data, error } = await supabase.from('quick_event_people').update(quickPersonRow(person)).eq('id', id).select('*').single()
  if (error || !data) throw problem(error ?? {}, 'They are already in the list.')
  return data as QuickEventPerson
}

export async function deleteQuickPerson(id: string): Promise<void> {
  const { error } = await supabase.from('quick_event_people').delete().eq('id', id)
  if (error) throw problem(error, '')
}
