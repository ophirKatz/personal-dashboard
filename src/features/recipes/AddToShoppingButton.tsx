import { useState } from 'react'
import { Check, Loader2, ShoppingCart } from 'lucide-react'
import { supabase } from '../../supabase'
import { addItem } from '../shopping/shoppingApi'

type Props = {
  /** The ingredient's name, which becomes the shopping item (no amount). */
  itemName: string
}

/** Adds one ingredient to the person's default shopping list (the database picks it when no list is named). */
export default function AddToShoppingButton({ itemName }: Props) {
  const [state, setState] = useState<'idle' | 'adding' | 'added' | 'error'>('idle')

  async function handleAdd() {
    if (state === 'adding') return
    setState('adding')
    try {
      const { data, error } = await supabase.auth.getUser()
      if (error || !data.user) throw error ?? new Error('Not signed in')
      await addItem({ name: itemName, userId: data.user.id, listId: null })
      setState('added')
      setTimeout(() => setState('idle'), 2000)
    } catch (e) {
      console.error('Could not add to the shopping list', e)
      setState('error')
      setTimeout(() => setState('idle'), 2500)
    }
  }

  const label =
    state === 'added' ? 'Added to shopping list' : state === 'error' ? 'Could not add, tap to retry' : `Add ${itemName} to shopping list`

  return (
    <button
      type="button"
      onClick={handleAdd}
      disabled={state === 'adding'}
      aria-label={label}
      title={label}
      className={`ml-auto shrink-0 self-center w-8 h-8 rounded-lg border flex items-center justify-center hover:bg-accent ${
        state === 'error' ? 'border-destructive text-destructive' : 'border-input'
      } ${state === 'added' ? 'text-primary' : ''}`}
    >
      {state === 'adding' ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : state === 'added' ? (
        <Check className="h-4 w-4" />
      ) : (
        <ShoppingCart className="h-4 w-4" />
      )}
    </button>
  )
}
