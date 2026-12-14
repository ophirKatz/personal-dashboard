import { useEffect, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { Input } from '../../../components/ui/input'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerBody } from '../../../components/ui/drawer'
import { haptic } from '../../../lib/haptics'
import { DEFAULT_LOCK_CODE } from '../../../lib/pageLock'
import ChangeCodeDrawer from '../../lock/ChangeCodeDrawer'
import { useLock } from '../../lock/LockProvider'
import PinPad from '../../lock/PinPad'
import { errorMessage, updateFamily } from '../familyApi'
import { MAX_FAMILY_NAME_LENGTH } from '../familyLogic'
import Section from './Section'

type Props = {
  familyId: string
  familyName: string
  onChanged: () => void
}

/** Settings that belong to the family as a whole. Admins only. */
export default function FamilySettingsSection({ familyId, familyName, onChanged }: Props) {
  const [name, setName] = useState(familyName)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const changed = name.trim() !== familyName

  // The code that opens the family's pages (Wealth). Changing it takes the current one first, so
  // someone holding an unlocked phone can't swap it.
  const lock = useLock()
  const { refresh } = lock
  useEffect(() => { refresh() }, [refresh, familyId])
  const codeKnown = lock.status === 'ready' && lock.familyId === familyId
  const [step, setStep] = useState<'closed' | 'verify' | 'change'>('closed')
  useEffect(() => { setStep('closed') }, [lock.relockCount])

  async function save() {
    if (!name.trim() || saving) return
    setSaving(true)
    setError(null)
    try {
      await updateFamily(familyId, { name: name.trim() })
      haptic('success')
      onChanged()
    } catch (e) {
      setError(errorMessage(e))
    }
    setSaving(false)
  }

  return (
    <Section title="Settings">
      <Input aria-label="Family name" value={name} maxLength={MAX_FAMILY_NAME_LENGTH} onChange={e => setName(e.target.value)} />
      <p className="px-1 text-xs text-muted-foreground">The family's name, shown to everyone in it.</p>
      {changed && (
        <Button onClick={save} disabled={saving || !name.trim()} className="w-full rounded-xl">
          {saving ? 'Saving…' : 'Save'}
        </Button>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {codeKnown && (
        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex items-center gap-3">
            <KeyRound className="h-5 w-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Family code</p>
              <p className="text-xs text-muted-foreground">
                Opens the pages the family shares, like Wealth. Everyone in the family uses the same code.
              </p>
            </div>
            <Button variant="outline" size="sm" className="shrink-0 rounded-lg" onClick={() => setStep('verify')}>
              Change
            </Button>
          </div>
          {lock.usingDefaultFamilyCode && (
            <p className="rounded-xl bg-amber-100 p-3 text-sm text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
              Still the default code ({DEFAULT_LOCK_CODE}). Change it so the family's pages are protected.
            </p>
          )}
        </div>
      )}

      {step === 'verify' && (
        <Drawer open onOpenChange={v => !v && setStep('closed')}>
          <DrawerContent>
            <DrawerHeader>
              <DrawerTitle>Family code</DrawerTitle>
            </DrawerHeader>
            <DrawerBody className="pb-6">
              <PinPad
                title="Enter the family code"
                subtitle="to change it"
                lockedUntil={lock.lockedUntil}
                onSubmit={code => {
                  const result = lock.verifyFamilyCode(code)
                  if (result.ok) setStep('change')
                  return result
                }}
                onCancel={() => setStep('closed')}
              />
            </DrawerBody>
          </DrawerContent>
        </Drawer>
      )}

      {step === 'change' && (
        <ChangeCodeDrawer
          title="Change family code"
          save={lock.changeFamilyCode}
          onClose={() => setStep('closed')}
          onChanged={() => {
            setStep('closed')
            haptic('success')
          }}
        />
      )}
    </Section>
  )
}
