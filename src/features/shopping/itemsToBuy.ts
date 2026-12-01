import { countToBuy, loadDefaultListId, loadLists } from './shoppingApi'
import { defaultList } from './shoppingLists'

// Same definition as the "To buy" tab on the Shopping page: items not checked off, on the list that
// the home screen's quick add puts items on (the default list). Throws if a query fails.
export async function fetchItemsToBuyCount(userId: string): Promise<number> {
  const [lists, defaultId] = await Promise.all([loadLists(), loadDefaultListId(userId)])
  const list = defaultList(lists, defaultId, userId)
  return list ? countToBuy(list.id) : 0
}

export function itemsToBuyLabel(count: number): string {
  if (count === 0) return 'Nothing to buy'
  return count === 1 ? '1 item to buy' : `${count} items to buy`
}
