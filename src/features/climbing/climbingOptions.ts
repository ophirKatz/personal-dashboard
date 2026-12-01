// The gym sections and route colours a session or climb can be tagged with. They are set up on the
// Climbing page's Settings tab (the writes below are only used there); everywhere else only reads
// them, to pick one.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../supabase'
import type { ClimbingRouteColor, ClimbingSection } from '../../supabase'
import { featureOn } from '../modules/moduleStore'

export type ClimbingOptions = { sections: ClimbingSection[]; colors: ClimbingRouteColor[] }

const NO_OPTIONS: ClimbingOptions = { sections: [], colors: [] }

export const sortSections = (sections: ClimbingSection[]) => [...sections].sort((a, b) => a.label.localeCompare(b.label))

// Empty when the tables are not there yet or a read fails, so logging a session still works. Also empty for
// an option that is switched off in Settings > Modules, which every picker, label and dot already reads as "none
// set up": nothing is offered or shown, while the sections and colours already chosen stay on the sessions and
// climbs (editing one keeps them: the edit forms carry the ids along unchanged).
export async function loadClimbingOptions(): Promise<ClimbingOptions> {
  const sectionsOn = featureOn('climbing.sections')
  const colorsOn = featureOn('climbing.routeColors')
  const [sections, colors] = await Promise.all([
    sectionsOn ? supabase.from('climbing_sections').select('*') : null,
    colorsOn ? supabase.from('climbing_route_colors').select('*').order('position').order('created_at') : null,
  ])
  return {
    sections: !sections || sections.error ? [] : sortSections((sections.data ?? []) as ClimbingSection[]),
    colors: !colors || colors.error ? [] : (colors.data ?? []) as ClimbingRouteColor[],
  }
}

/**
 * The user's sections and colours, read each time `active` turns true (a drawer opening), so what was
 * changed in Settings shows up. `reload` reads them again, e.g. after a change.
 */
export function useClimbingOptions(active = true) {
  const [options, setOptions] = useState<ClimbingOptions>(NO_OPTIONS)
  const [loaded, setLoaded] = useState(false)

  const reload = useCallback(async () => {
    setOptions(await loadClimbingOptions())
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (!active) return
    let cancelled = false
    loadClimbingOptions().then(o => {
      if (cancelled) return
      setOptions(o)
      setLoaded(true)
    })
    return () => { cancelled = true }
  }, [active])

  return { ...options, loaded, reload }
}

type DbError = { code?: string; message?: string } | null

// What to tell the user when a change failed: a message for them, the detail in the console.
function problem(error: NonNullable<DbError>, duplicate: string): Error {
  console.error('Could not save a climbing option', error)
  return new Error(error.code === '23505' ? duplicate : 'Could not save. Check your connection and try again.')
}

const SECTION_DUPLICATE = 'You already have a section with that name.'
const COLOR_DUPLICATE = 'You already have a color with that name.'

export async function addSection(label: string): Promise<void> {
  const { error } = await supabase.from('climbing_sections').insert({ label: label.trim() })
  if (error) throw problem(error, SECTION_DUPLICATE)
}

export async function renameSection(id: string, label: string): Promise<void> {
  const { error } = await supabase.from('climbing_sections').update({ label: label.trim() }).eq('id', id)
  if (error) throw problem(error, SECTION_DUPLICATE)
}

// Sessions in the section are kept, just without one.
export async function deleteSection(id: string): Promise<void> {
  const { error } = await supabase.from('climbing_sections').delete().eq('id', id)
  if (error) throw problem(error, '')
}

export const nextColorPosition = (colors: { position: number }[]) => colors.reduce((max, c) => Math.max(max, c.position), -1) + 1

export async function addColor(label: string, hex: string, existing: ClimbingRouteColor[]): Promise<void> {
  const { error } = await supabase
    .from('climbing_route_colors')
    .insert({ label: label.trim(), hex, position: nextColorPosition(existing) })
  if (error) throw problem(error, COLOR_DUPLICATE)
}

export async function updateColor(id: string, label: string, hex: string): Promise<void> {
  const { error } = await supabase.from('climbing_route_colors').update({ label: label.trim(), hex }).eq('id', id)
  if (error) throw problem(error, COLOR_DUPLICATE)
}

// Climbs with the colour are kept, just without one.
export async function deleteColor(id: string): Promise<void> {
  const { error } = await supabase.from('climbing_route_colors').delete().eq('id', id)
  if (error) throw problem(error, '')
}
