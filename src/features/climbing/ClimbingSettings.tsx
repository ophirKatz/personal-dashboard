// The one place the gym sections and route colours are set up: made, renamed, recoloured and deleted.
// Logging a session only picks from what is here.
import { useState } from 'react'
import { useModules } from '../modules/useModules'
import { Pencil, Trash2, X } from 'lucide-react'
import type { ClimbingRouteColor } from '../../supabase'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { haptic } from '../../lib/haptics'
import { Chip, ChipWrap } from '../calendar/chips'
import { ColorDot } from './RouteColorSelect'
import { PRESET_ROUTE_COLORS, labelKey } from './routeColors'
import {
  addColor, addSection, deleteColor, deleteSection, renameSection, updateColor, useClimbingOptions,
} from './climbingOptions'

const START_HEX = '#3b82f6'
const SECTION_MAX = 60
const COLOR_MAX = 30

const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.')

function HexInput({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  return (
    <input
      type="color"
      value={value}
      onChange={e => onChange(e.target.value)}
      aria-label="Pick a color"
      className="h-10 w-10 shrink-0 cursor-pointer rounded-lg border border-input bg-background p-1"
    />
  )
}

type RowProps = {
  label: string
  // Set for a route colour: shows its dot and lets it be recoloured. Left out for a section.
  hex?: string
  maxLength: number
  deletePrompt: string
  onSave: (label: string, hex: string) => Promise<void>
  onDelete: () => Promise<void>
}

// One section or colour: its name, and buttons to rename it (and recolour it) or delete it.
function Row({ label, hex, maxLength, deletePrompt, onSave, onDelete }: RowProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(label)
  const [draftHex, setDraftHex] = useState(hex ?? START_HEX)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function startEditing() {
    setDraft(label)
    setDraftHex(hex ?? START_HEX)
    setError(null)
    setEditing(true)
  }

  async function save() {
    if (!draft.trim()) return
    setBusy(true)
    setError(null)
    try {
      await onSave(draft, draftHex)
      haptic('success')
      setEditing(false)
    } catch (e) {
      setError(messageOf(e))
    }
    setBusy(false)
  }

  async function remove() {
    if (!confirm(deletePrompt)) return
    haptic('warning')
    setBusy(true)
    setError(null)
    try {
      await onDelete()
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }

  if (editing) {
    return (
      <form onSubmit={e => { e.preventDefault(); void save() }} className="space-y-2 px-4 py-3">
        <div className="flex items-center gap-2">
          {hex !== undefined && <HexInput value={draftHex} onChange={setDraftHex} />}
          <Input
            autoFocus
            value={draft}
            onChange={e => { setDraft(e.target.value); setError(null) }}
            maxLength={maxLength}
            aria-label="Name"
            className="h-10"
          />
          <Button type="submit" size="sm" disabled={busy || !draft.trim()} className="h-10 px-4">
            {busy ? 'Saving…' : 'Save'}
          </Button>
          <button type="button" onClick={() => setEditing(false)} aria-label="Cancel" className="rounded-full p-1.5 text-muted-foreground hover:bg-accent">
            <X className="h-4 w-4" />
          </button>
        </div>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </form>
    )
  }

  return (
    <div className="px-4 py-3">
      <div className="flex items-center gap-3">
        {hex !== undefined && <ColorDot hex={hex} className="h-5 w-5" />}
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
        <button onClick={startEditing} disabled={busy} aria-label={`Rename ${label}`} className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent">
          <Pencil className="h-4 w-4" />
        </button>
        <button onClick={remove} disabled={busy} aria-label={`Delete ${label}`} className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-destructive">
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      {error && <p role="alert" className="mt-1.5 text-xs text-destructive">{error}</p>}
    </div>
  )
}

type AddFormProps = {
  placeholder: string
  maxLength: number
  // Offers a colour to go with the name, for adding a route colour of your own.
  withColor?: boolean
  onAdd: (label: string, hex: string) => Promise<void>
}

function AddForm({ placeholder, maxLength, withColor = false, onAdd }: AddFormProps) {
  const [label, setLabel] = useState('')
  const [hex, setHex] = useState(START_HEX)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (!label.trim()) return
    setBusy(true)
    setError(null)
    try {
      await onAdd(label, hex)
      haptic('success')
      setLabel('')
    } catch (e) {
      setError(messageOf(e))
    }
    setBusy(false)
  }

  return (
    <div className="space-y-1.5">
      <form onSubmit={e => { e.preventDefault(); void submit() }} className="flex items-center gap-2">
        {withColor && <HexInput value={hex} onChange={setHex} />}
        <Input
          value={label}
          onChange={e => { setLabel(e.target.value); setError(null) }}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-label={placeholder}
          className="h-10"
        />
        <Button type="submit" disabled={busy || !label.trim()} className="shrink-0">
          {busy ? 'Adding…' : 'Add'}
        </Button>
      </form>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  )
}

function Group({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      {children}
    </section>
  )
}

const listClass = 'divide-y divide-border overflow-hidden rounded-xl border border-border bg-card'
const emptyClass = 'rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground'

export default function ClimbingSettings() {
  const { featureOn } = useModules()
  const sectionsOn = featureOn('climbing.sections')
  const colorsOn = featureOn('climbing.routeColors')
  const { sections, colors, loaded, reload } = useClimbingOptions()
  const [presetError, setPresetError] = useState<string | null>(null)

  // Change, then read the lists again so what is shown is what the database holds.
  const then = (change: Promise<void>) => change.then(reload)

  async function addPreset(preset: { label: string; hex: string }) {
    haptic('selection')
    setPresetError(null)
    try {
      await then(addColor(preset.label, preset.hex, colors))
    } catch (e) {
      setPresetError(messageOf(e))
    }
  }

  if (!loaded) return <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>

  const missingPresets = PRESET_ROUTE_COLORS.filter(p => !colors.some(c => labelKey(c.label) === labelKey(p.label)))

  return (
    <div className="space-y-10">
      {sectionsOn && <Group title="Gym sections" hint="Where in the gym you climbed. Pick any that apply when you log a session, or leave it out.">
        {sections.length === 0
          ? <div className={emptyClass}>No sections yet</div>
          : (
            <div className={listClass}>
              {sections.map(s => (
                <Row
                  key={s.id}
                  label={s.label}
                  maxLength={SECTION_MAX}
                  deletePrompt={`Delete "${s.label}"? Sessions that include it are kept, just without it.`}
                  onSave={label => then(renameSection(s.id, label))}
                  onDelete={() => then(deleteSection(s.id))}
                />
              ))}
            </div>
          )}
        <AddForm placeholder="New section, e.g. Cave" maxLength={SECTION_MAX} onAdd={label => then(addSection(label))} />
      </Group>}

      {colorsOn && <Group title="Route colors" hint="The colors your gym marks routes with. Pick one on a climb when you log it, or leave it out.">
        {colors.length === 0
          ? <div className={emptyClass}>No colors yet</div>
          : (
            <div className={listClass}>
              {colors.map((c: ClimbingRouteColor) => (
                <Row
                  key={c.id}
                  label={c.label}
                  hex={c.hex}
                  maxLength={COLOR_MAX}
                  deletePrompt={`Delete "${c.label}"? Climbs with it are kept, just without a color.`}
                  onSave={(label, hex) => then(updateColor(c.id, label, hex))}
                  onDelete={() => then(deleteColor(c.id))}
                />
              ))}
            </div>
          )}

        {missingPresets.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Tap to add</p>
            <ChipWrap>
              {missingPresets.map(p => (
                <Chip key={p.label} selected={false} onClick={() => void addPreset(p)}>
                  <ColorDot hex={p.hex} />
                  {p.label}
                </Chip>
              ))}
            </ChipWrap>
            {presetError && <p role="alert" className="text-xs text-destructive">{presetError}</p>}
          </div>
        )}

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Or make your own</p>
          <AddForm placeholder="Color name, e.g. Teal" maxLength={COLOR_MAX} withColor onAdd={(label, hex) => then(addColor(label, hex, colors))} />
        </div>
      </Group>}
    </div>
  )
}
