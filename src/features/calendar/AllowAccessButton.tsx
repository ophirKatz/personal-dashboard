import { Button } from '../../components/ui/button'
import { allowCalendarAccess } from '../../lib/googleAccounts'

// "Allow access": sends the user to Google to let the app change the calendar of `email` (the account
// that was refused; null for the one they sign in with).
export default function AllowAccessButton({ email }: { email?: string | null }) {
  return <Button type="button" size="sm" onClick={() => allowCalendarAccess(email)}>Allow access</Button>
}
