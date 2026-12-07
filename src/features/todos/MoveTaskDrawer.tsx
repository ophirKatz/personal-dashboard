import { useState } from 'react'
import { Check, Send } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Drawer, DrawerBody, DrawerContent, DrawerHeader, DrawerTitle } from '../../components/ui/drawer'
import { haptic } from '../../lib/haptics'
import { cn } from '../../utils'
import { moveTodoToMember, type MoveTarget } from './moveTodo'

type Props = {
  open: boolean
  onClose: () => void
  todo: { id: string; title: string }
  targets: MoveTarget[]
  /** The task is now the other person's. */
  onMoved: () => void
}

const ERROR = "Couldn't move the task. Check your connection and try again."

/** Pick who to hand a task to, then confirm. */
export default function MoveTaskDrawer({ open, onClose, todo, targets, onMoved }: Props) {
  // With a single person there is nothing to choose, so they start picked.
  const [pickedId, setPickedId] = useState<string | null>(targets.length === 1 ? targets[0].userId : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const picked = targets.find(t => t.userId === pickedId) ?? null
  const showFamily = new Set(targets.map(t => t.familyName)).size > 1

  async function confirm() {
    if (!picked || busy) return
    setBusy(true)
    setError(null)
    try {
      await moveTodoToMember(todo.id, picked.userId)
      haptic('success')
      onMoved()
      onClose()
    } catch {
      setError(ERROR)
    }
    setBusy(false)
  }

  return (
    <Drawer open={open} onOpenChange={v => !v && !busy && onClose()}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Move task to</DrawerTitle>
        </DrawerHeader>
        <DrawerBody className="space-y-4">
          <p dir="auto" className="truncate rounded-xl bg-muted px-3 py-2 text-sm font-medium">
            {todo.title}
          </p>

          <div className="space-y-1.5" role="group" aria-label="Move to">
            {targets.map(t => (
              <button
                key={t.userId}
                type="button"
                aria-pressed={pickedId === t.userId}
                onClick={() => setPickedId(t.userId)}
                className={cn(
                  'flex min-h-12 w-full items-center gap-3 rounded-xl border px-4 text-left',
                  pickedId === t.userId ? 'border-primary bg-primary/10' : 'border-border',
                )}
              >
                <span className="flex-1 truncate font-medium">{t.name}</span>
                {showFamily && <span className="text-xs text-muted-foreground">{t.familyName}</span>}
                {pickedId === t.userId && <Check className="h-4 w-4 text-primary" />}
              </button>
            ))}
          </div>

          {picked && (
            <p className="px-1 text-xs text-muted-foreground">
              It leaves your list and becomes {picked.name}'s. You won't be able to see or change it afterwards.
            </p>
          )}
          {error && <p role="alert" className="px-1 text-sm text-destructive">{error}</p>}

          <Button type="button" className="h-12 w-full rounded-xl" disabled={!picked || busy} onClick={confirm}>
            <Send className="mr-2 h-4 w-4" />
            {busy ? 'Moving…' : picked ? `Move to ${picked.name}` : 'Choose someone'}
          </Button>
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  )
}
