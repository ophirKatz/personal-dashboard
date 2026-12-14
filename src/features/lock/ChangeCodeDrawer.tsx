import { useState } from 'react'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerBody } from '../../components/ui/drawer'
import PinPad from './PinPad'

// Two entries: choose the code, then type it again to confirm.
export default function ChangeCodeDrawer({
  title,
  save,
  onClose,
  onChanged,
}: {
  title: string
  save: (code: string) => Promise<void>
  onClose: () => void
  onChanged: () => void
}) {
  const [step, setStep] = useState<'new' | 'confirm'>('new')
  const [firstEntry, setFirstEntry] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  return (
    <Drawer open onOpenChange={v => !v && onClose()}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{title}</DrawerTitle>
        </DrawerHeader>
        <DrawerBody className="pb-6">
          <PinPad
            key={step}
            title={step === 'new' ? 'Choose a new code' : 'Confirm the new code'}
            subtitle={step === 'new' ? notice ?? '4 digits' : 'Type it once more'}
            onSubmit={async code => {
              if (step === 'new') {
                setFirstEntry(code)
                setNotice(null)
                setStep('confirm')
                return { ok: true }
              }
              if (code !== firstEntry) {
                setNotice("The codes didn't match. Try again.")
                setStep('new')
                return { ok: true }
              }
              try {
                await save(code)
              } catch {
                return { ok: false, message: "Couldn't save the code. Try again." }
              }
              onChanged()
              return { ok: true }
            }}
            onCancel={onClose}
          />
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  )
}
