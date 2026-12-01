import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ShoppingCart } from 'lucide-react'
import { Button } from '../../components/ui/button'
import Section from '../family/sections/Section'
import { loadLists } from './shoppingApi'
import { visibleLists, type ShoppingList } from './shoppingLists'

/** The family's shopping lists, on the Family page. Lists are made and shared on the Shopping page. */
export default function FamilyListsSection({ familyId }: { familyId: string }) {
  const [lists, setLists] = useState<ShoppingList[] | null>(null)

  useEffect(() => {
    let alive = true
    loadLists().then(
      all => alive && setLists(visibleLists(all, true).filter(l => l.family_id === familyId)),
      () => alive && setLists([]),
    )
    return () => {
      alive = false
    }
  }, [familyId])

  if (lists === null) return null

  return (
    <Section title="Shopping lists" hint="Everyone in the family adds to these lists and ticks them off.">
      {lists.length === 0 && (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          No family lists yet. Make one on the Shopping page, or share one of yours from its options.
        </p>
      )}
      <div className="space-y-2">
        {lists.map(l => (
          <div key={l.id} className="flex items-center gap-2 rounded-xl border border-border bg-card p-3">
            <ShoppingCart className="h-4 w-4 shrink-0 text-muted-foreground" />
            <p className="min-w-0 flex-1 truncate text-sm font-medium">{l.name}</p>
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link to={`/shopping?list=${l.id}`} aria-label={`Open ${l.name}`}>Open</Link>
            </Button>
          </div>
        ))}
      </div>
      {lists.length > 0 && (
        <Button asChild variant="ghost" className="w-full rounded-xl text-muted-foreground">
          <Link to="/shopping">All shopping lists</Link>
        </Button>
      )}
    </Section>
  )
}
