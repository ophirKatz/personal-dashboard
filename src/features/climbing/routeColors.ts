// The colours a gym marks its routes with. Stored on a climb as the plain `key`; the palette lives here
// rather than in the database so it can change without a migration. `fg` is the colour a tick drawn on
// top of the swatch needs to stay visible.
export const ROUTE_COLORS = [
  { key: 'red', label: 'Red', hex: '#ef4444', fg: '#ffffff' },
  { key: 'orange', label: 'Orange', hex: '#f97316', fg: '#000000' },
  { key: 'yellow', label: 'Yellow', hex: '#facc15', fg: '#000000' },
  { key: 'green', label: 'Green', hex: '#22c55e', fg: '#000000' },
  { key: 'blue', label: 'Blue', hex: '#3b82f6', fg: '#ffffff' },
  { key: 'purple', label: 'Purple', hex: '#a855f7', fg: '#ffffff' },
  { key: 'pink', label: 'Pink', hex: '#ec4899', fg: '#ffffff' },
  { key: 'black', label: 'Black', hex: '#171717', fg: '#ffffff' },
  { key: 'white', label: 'White', hex: '#fafafa', fg: '#000000' },
] as const

export type RouteColor = typeof ROUTE_COLORS[number]

// A stored value that is not in the palette (an old one, or one added by hand) gives undefined.
export function findRouteColor(key: string | null | undefined): RouteColor | undefined {
  return key ? ROUTE_COLORS.find(c => c.key === key) : undefined
}
