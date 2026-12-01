import { useEffect, useState } from 'react'
import { ShoppingCart } from 'lucide-react'
import QuickLinkCard from '../dashboard/QuickLinkCard'
import ShoppingItemDrawer from './ShoppingItemDrawer'
import { fetchItemsToBuyCount, itemsToBuyLabel } from './itemsToBuy'

// The home screen's Shopping quick link: how many items are left to buy, and a "+" to add one.
export default function ShoppingCard({ userId }: { userId: string | null }) {
  // undefined while loading, '—' if the query failed.
  const [subtitle, setSubtitle] = useState<string | undefined>()
  const [showAddItem, setShowAddItem] = useState(false)

  function load() {
    if (!userId) return
    fetchItemsToBuyCount(userId).then(n => setSubtitle(itemsToBuyLabel(n)), () => setSubtitle('—'))
  }

  useEffect(load, [userId])

  return (
    <>
      <QuickLinkCard
        to="/shopping"
        label="Shopping"
        icon={ShoppingCart}
        iconClassName="bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
        subtitle={subtitle}
        onQuickAdd={() => setShowAddItem(true)}
        quickAddLabel="Add shopping item"
        longPressHint="Long press to add an item"
      />
      {userId && (
        <ShoppingItemDrawer open={showAddItem} onClose={() => setShowAddItem(false)} onSave={load} userId={userId} />
      )}
    </>
  )
}
