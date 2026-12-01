// The colours the Settings tab offers as one-tap starting points when adding a route colour. They are
// only suggestions: what a climb can be tagged with is the user's own list (climbing_route_colors),
// which can hold any colour.
export const PRESET_ROUTE_COLORS = [
  { label: 'Red', hex: '#ef4444' },
  { label: 'Orange', hex: '#f97316' },
  { label: 'Yellow', hex: '#facc15' },
  { label: 'Green', hex: '#22c55e' },
  { label: 'Blue', hex: '#3b82f6' },
  { label: 'Purple', hex: '#a855f7' },
  { label: 'Pink', hex: '#ec4899' },
  { label: 'Black', hex: '#171717' },
  { label: 'White', hex: '#fafafa' },
] as const

// The same rule as the database: six hex digits after a #.
export function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value)
}

// Names are compared the way the database does, ignoring case and outer spaces.
export const labelKey = (label: string) => label.trim().toLowerCase()
