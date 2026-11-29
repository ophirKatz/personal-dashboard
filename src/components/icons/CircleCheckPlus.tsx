import { createLucideIcon } from 'lucide-react'

// A round checkbox with a plus: "add a task". The round check is how tasks are ticked off on the home
// page, and it reads differently from CalendarPlus (a square with a plus: "add an event") even small.
// Lucide has no check-with-plus, so this one is drawn to match: the same 24px grid and stroke, with the
// outline left open at the bottom-right for the plus, like CalendarPlus.
const CircleCheckPlus = createLucideIcon('circle-check-plus', [
  ['path', { d: 'M14.6 21.7A10 10 0 1 1 21.7 14.6', key: 'ring' }],
  ['path', { d: 'm8 12 2.5 2.5L16 9', key: 'check' }],
  ['path', { d: 'M16 19h6', key: 'plus-h' }],
  ['path', { d: 'M19 16v6', key: 'plus-v' }],
])

export default CircleCheckPlus
