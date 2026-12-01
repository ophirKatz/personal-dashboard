import { useRef, useState } from 'react'
import type { ShoppingItem } from '../../supabase'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerBody } from '../../components/ui/drawer'
import { haptic } from '../../lib/haptics'
import { addItem, renameItem } from './shoppingApi'

type Props = {
  open: boolean
  onClose: () => void
  onSave: () => void
  item?: ShoppingItem
  userId: string
  /** The list a new item goes on; without one it goes on the person's default list. */
  listId?: string | null
  /** Shown in the title, e.g. which list a new item goes on. */
  listName?: string
}

export default function ShoppingItemDrawer({ open, onClose, onSave, item, userId, listId = null, listName }: Props) {
  const [name, setName] = useState(item?.name ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    setError(null)
    try {
      if (item) await renameItem(item.id, name.trim())
      else await addItem({ name: name.trim(), userId, listId })
    } catch {
      setError("Couldn't save. Check your connection and try again.")
      setSaving(false)
      return
    }
    haptic('success')
    setSaving(false)
    onSave()
    if (item) {
      onClose()
    } else {
      setName('')
      inputRef.current?.focus()
    }
  }

  return (
    <Drawer open={open} onOpenChange={(v) => !v && onClose()}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{item ? 'Edit item' : listName ? `Add to ${listName}` : 'New item'}</DrawerTitle>
        </DrawerHeader>
        <form onSubmit={handleSubmit}>
          <DrawerBody className="space-y-4">
            <Input
              ref={inputRef}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="What do you need?"
              autoFocus
              className="h-12 rounded-xl text-base"
            />
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button
              type="submit"
              disabled={saving || !name.trim()}
              onMouseDown={e => e.preventDefault()}
              className="h-12 w-full rounded-xl text-base font-semibold"
            >
              {saving ? 'Saving…' : item ? 'Save' : 'Add item'}
            </Button>
          </DrawerBody>
        </form>
      </DrawerContent>
    </Drawer>
  )
}
