import { useEffect, useState } from 'react'
import { MAX_DISPLAY_NAME_LENGTH, normalizeDisplayName } from '../../lib/greeting'
import { getDisplayName, setDisplayName } from '../../lib/userSettings'
import { SettingsList, SettingsSection } from '../settings/primitives'

type Status = 'loading' | 'idle' | 'saving' | 'saved' | 'error' | 'load_error'

/** The name the home page greets you with. Saved when you leave the field; empty shows no name. */
export default function DisplayNameCard() {
  const [status, setStatus] = useState<Status>('loading')
  const [saved, setSaved] = useState('')
  const [value, setValue] = useState('')

  useEffect(() => {
    getDisplayName().then(
      name => {
        setSaved(name ?? '')
        setValue(name ?? '')
        setStatus('idle')
      },
      () => setStatus('load_error'),
    )
  }, [])

  async function commit() {
    const next = normalizeDisplayName(value) ?? ''
    setValue(next)
    if (next === saved) return
    setStatus('saving')
    try {
      await setDisplayName(next)
      setSaved(next)
      setStatus('saved')
    } catch {
      setStatus('error')
    }
  }

  // Until the stored name is known the field stays shut: typing then leaving it must not overwrite it.
  const editable = status !== 'loading' && status !== 'load_error'

  return (
    <SettingsSection
      footer={
        <>
          <p>Shown in the greeting on the home page. Leave it empty to show no name.</p>
          <p className="min-h-4" role="status">
            {status === 'saving' && <span>Saving…</span>}
            {status === 'saved' && <span>{saved ? 'Saved.' : 'Saved. No name will be shown.'}</span>}
            {status === 'error' && <span className="text-destructive">Couldn't save. Check your connection and try again.</span>}
            {status === 'load_error' && <span className="text-destructive">Couldn't load your name. Reload to try again.</span>}
          </p>
        </>
      }
    >
      <SettingsList>
        <label className="flex items-center gap-3 px-4 py-3 min-h-[3.25rem]">
          <span className="w-16 shrink-0 font-medium">Name</span>
          <input
            aria-label="Your name"
            className="flex-1 min-w-0 bg-transparent outline-none placeholder:text-muted-foreground disabled:opacity-50"
            placeholder="Your first name"
            autoComplete="given-name"
            maxLength={MAX_DISPLAY_NAME_LENGTH}
            disabled={!editable}
            value={value}
            onChange={e => {
              setValue(e.target.value)
              if (status === 'saved' || status === 'error') setStatus('idle')
            }}
            onBlur={commit}
            onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </label>
      </SettingsList>
    </SettingsSection>
  )
}
