import { supabase } from '../supabase'

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly'

// calendar.events (not .readonly): the week planner creates events on the primary account.
// It still covers everything the calendar sync reads.
// Drive is deliberately not here: it is the broadest permission the app asks for (read access
// to the whole Drive), so it is only requested when the user opts in on the Files page.
export const GOOGLE_SCOPES = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/tasks'

export const GOOGLE_SCOPES_WITH_DRIVE = `${GOOGLE_SCOPES} ${DRIVE_SCOPE}`

function signInWithGoogle(scopes: string) {
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin,
      scopes,
      // include_granted_scopes keeps permissions Google already holds for this app (Drive,
      // once granted) on the new token. Without it, signing in again for Calendar or Tasks
      // would issue a token with only those scopes and silently drop Drive.
      queryParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
    },
  })
}

export async function connectGoogle() {
  await signInWithGoogle(GOOGLE_SCOPES)
}

// Asks for Drive on top of the usual scopes. Google's consent screen lets the user untick
// individual permissions, so the app must keep working (Drive features aside) if they do.
export async function connectGoogleDrive() {
  await signInWithGoogle(GOOGLE_SCOPES_WITH_DRIVE)
}

export async function isGoogleConnected(): Promise<boolean> {
  const { data, error } = await supabase.from('google_accounts').select('id').limit(1).maybeSingle()
  return !error && !!data
}
