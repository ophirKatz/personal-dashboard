# Personal Dashboard — Setup & Manual Steps

This document covers every manual configuration step required to get the dashboard fully running. Code and infrastructure (Supabase schema, storage) were handled via MCPs; the steps below require browser-based configuration that MCPs cannot perform.

---

## What was done automatically (via MCPs)

- **Supabase project** created: `personal-dashboard` (ID: `tjjvrqamitwtoslinrxy`, region: eu-central-1)
- **Database schema** applied: all 10 tables with RLS policies
- **Storage bucket** created: `user-files` (private, 50MB limit per file, with RLS)
- **Code** written, committed, and pushed to branch `claude/life-dashboard-plan-fsz8sq`

## What still requires manual action

- **Vercel project creation** — there is no MCP tool to create a new Vercel project from a GitHub import; this must be done once via the Vercel dashboard (step 0 below)
- **Google OAuth credentials** — must be created in Google Cloud Console (step 1 below)
- **Environment variables** — must be set in the Vercel dashboard after the project is created (step 2 below)

---

## 0. Vercel — Import the Project

1. Go to [Vercel Dashboard → New Project](https://vercel.com/new)
2. Select **Import Git Repository** and choose `ophirKatz/personal-dashboard`
3. Set **Production Branch** to `claude/life-dashboard-plan-fsz8sq` (or merge this branch into `main` first and use `main`)
4. Framework Preset: Vercel should auto-detect **Vite**. If not, set manually:
   - Build Command: `npm run build`
   - Output Directory: `dist`
5. Before clicking Deploy, add the environment variables from step 2 below (or add them after and redeploy)
6. Click **Deploy**

Once this one-time import is done, every future `git push` to the connected branch triggers an automatic deployment — no manual redeploy needed.

---

## 1. Supabase — Google OAuth Setup

This **cannot** be done via MCP and requires manual steps in the Supabase and Google Cloud dashboards.

### 1a. Create Google OAuth credentials

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project (or reuse an existing one)
3. Navigate to **APIs & Services → Credentials**
4. Click **+ Create Credentials → OAuth client ID**
5. Application type: **Web application**
6. Name: `personal-dashboard` (or anything)
7. **Authorized JavaScript origins** — add:
   - `http://localhost:5173`
   - `https://<your-vercel-app>.vercel.app` ← add after Vercel deploy
8. **Authorized redirect URIs** — add:
   - `https://tjjvrqamitwtoslinrxy.supabase.co/auth/v1/callback`
   - `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/google-connect-callback` ← needed for step 1k (connecting additional Google accounts)
9. Click **Create**
10. Copy the **Client ID** and **Client Secret**

### 1b. Enable Google provider in Supabase

1. Go to [Supabase Dashboard](https://supabase.com/dashboard/project/tjjvrqamitwtoslinrxy)
2. Navigate to **Authentication → Providers**
3. Find **Google** and toggle it on
4. Paste your **Client ID** and **Client Secret** from above
5. Click **Save**

### 1c. Set allowed redirect URLs in Supabase

1. Still in Supabase Dashboard, go to **Authentication → URL Configuration**
2. Set **Site URL** to your production Vercel URL:
   ```
   https://<your-vercel-app>.vercel.app
   ```
3. Under **Redirect URLs**, add:
   ```
   http://localhost:5173/**
   https://<your-vercel-app>.vercel.app/**
   ```
4. Click **Save**

---

## 1d. Google Calendar — Enable the integration

The Calendar page and Dashboard can show your real Google Calendar events. This reuses
the same Google OAuth client from step 1a, but needs two extra things:

1. **Enable the Calendar API** — in [Google Cloud Console](https://console.cloud.google.com/),
   go to **APIs & Services → Library**, search for **Google Calendar API**, and click **Enable**.
2. **Add the Calendar scope to the OAuth consent screen** — go to **APIs & Services → OAuth
   consent screen → Data Access → Add or Remove Scopes**, and add:
   ```
   https://www.googleapis.com/auth/calendar.events
   ```
   (Read/write, since the week planner — step 1p — creates events. Before that it was
   `calendar.readonly`; the sync only needs to read.) This is a "sensitive" scope. If your OAuth consent screen is in **Testing** mode, make sure
   your own Google account is listed under **Test users** (Audience tab) — otherwise Google will
   block the login with an "access blocked" error. Testing mode is fine for personal use; full
   verification is only required if you want random users to be able to sign in.
3. **Copy the Client ID and Client Secret** from the same OAuth client created in step 1a — you'll
   add them to Vercel in step 2 below (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`). These are
   needed server-side because Supabase only hands the app a Google access/refresh token once, at
   login — refreshing it later requires the client secret, which must never reach the browser.

> **Why a re-login is needed:** the app requests Calendar access (and offline/refresh access)
> as part of the Google sign-in flow. If you already signed in before this feature existed, log
> out and back in once (or use the "Connect Google Calendar" button that appears on the Calendar
> page) so Google issues a new token with the calendar scope.

---

## 1e. Google Tasks — Enable the integration

The Todos page can mirror your Google Tasks **"My Tasks"** list, and checking/unchecking a
task in the app toggles its completion in Google Tasks too. This reuses the same Google OAuth
client and the same `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` from step 1d — no new env vars
are needed. Two extra things are required:

1. **Enable the Tasks API** — in [Google Cloud Console](https://console.cloud.google.com/),
   go to **APIs & Services → Library**, search for **Google Tasks API**, and click **Enable**.
2. **Add the Tasks scope to the OAuth consent screen** — go to **APIs & Services → OAuth
   consent screen → Data Access → Add or Remove Scopes**, and add:
   ```
   https://www.googleapis.com/auth/tasks
   ```
   This is the full read/write scope (not `.readonly`), since checking off a task in the app
   needs to write the completion status back to Google. It's a "sensitive" scope — same Testing
   mode / Test users consideration as the Calendar scope in step 1d applies here too.

> **Re-login required:** if you already connected Google Calendar before this feature existed,
> you must reconnect once to grant the additional Tasks scope. Log out and back in, or use the
> "Connect Google Tasks" button that appears on the Todos page — either flow now requests both
> the Calendar and Tasks scopes together in a single consent screen.

**Scope note:** only the list view and the completion checkbox are synced. Creating, editing,
or deleting a task in the app stays local-only, and the same applies in reverse — new tasks
added in Google Tasks will appear in the app's list, but deleting them must still be done in
Google Tasks (or in the app, for tasks created in the app).

---

## 1f. Google Drive — Enable the integration

The Files page can recursively sync specific Google Drive folders — click "Sync a Google Drive
folder", browse/search your Drive, and pick a folder. The app then walks that folder and all of
its subfolders, downloads every file's actual content, and uploads it into the same Supabase
Storage bucket used for local uploads. Synced folders show up alongside your local folders
(badged "Google"); opening one lists real, locally-stored files — viewable/downloadable exactly
like local files, not links back to Drive. Re-syncing (automatic on add, or via the refresh
button) only re-downloads files that changed and removes local copies of anything deleted from
Drive. This reuses the same Google OAuth client and `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`
from step 1d — no new env vars are needed. Two extra things are required:

1. **Enable the Drive API** — in [Google Cloud Console](https://console.cloud.google.com/),
   go to **APIs & Services → Library**, search for **Google Drive API**, and click **Enable**.
2. **Add the Drive readonly scope to the OAuth consent screen** — go to **APIs & Services → OAuth
   consent screen → Data Access → Add or Remove Scopes**, and add:
   ```
   https://www.googleapis.com/auth/drive.readonly
   ```
   This is a "sensitive" scope. Same Testing mode / Test users consideration as the Calendar
   scope in step 1d applies here too. `drive.readonly` is sufficient for downloading file content
   (`files.get?alt=media` / `files.export`).

> **Drive is optional.** Signing in only asks for Calendar and Tasks — the Drive permission is
> not part of the login consent screen. It is requested on demand: open the folder picker on the
> Files page (or tap the link icon there) and choose **Allow Drive access**. Everything else in
> the app works without it, and files already synced stay available if the permission is later
> missing; only syncing stops, with an "Allow access" prompt on the Files page. If you untick
> Drive on Google's consent screen, the app behaves the same as if you had never been asked.
> Reconnecting Calendar/Tasks later does not remove a Drive permission you already granted.

**Scope note:** the app only ever syncs folders you explicitly add via the folder picker —
nothing is read or synced automatically. `drive.readonly` technically grants read access to your
whole Drive (Google does not offer a scope limited to "files inside folder X"), but the app's own
folder-selection list (stored in Supabase, RLS-protected) is what gates which folders its sync
endpoint will actually walk and download. Removing a folder from the list deletes its downloaded
copies from Storage immediately, even though the OAuth grant itself is broader.

**Google Docs/Sheets/Slides:** these have no raw binary content in Drive, so they're exported on
download — Docs → PDF, Sheets → `.xlsx`, Slides → `.pptx`, Drawings → `.png`. Other native Google
types with no file-like export (Forms, Sites, Maps, Apps Script, shortcuts) are skipped.

**Large folders:** each sync request only processes a bounded batch of files before returning, so
the client loops automatically until the whole tree is synced — large folders just take more
round trips, with no risk of hitting a serverless function timeout. The 50 MB per-file Storage
limit (see step 5 below) still applies; oversized files are skipped and retried on the next sync.

---

## 1g. Push Notifications — Enable the integration

Habits (with a reminder time set) and Todos (with a due date/time and reminder enabled) can send
a real push notification to your iPhone's lock screen / notification center — not just an in-app
banner. This works because the app is a PWA with a custom service worker (`src/sw.ts`) that
listens for `push` events.

**How it works end-to-end:**
- The browser/PWA subscribes to push via the Web Push API and stores the subscription
  (endpoint + keys) in the new `push_subscriptions` table (Settings page → "Enable notifications")
- A Postgres cron job (`pg_cron` + `pg_net`, both already enabled on the Supabase project) runs
  every minute and calls a **Supabase Edge Function** (`supabase/functions/send-notifications`)
  over HTTP — not a Vercel function. This avoids ever putting the Supabase service-role key into
  Vercel: Edge Functions get `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` injected automatically
  by Supabase, scoped to that project only.
- That function checks for incomplete todos with a reminder enabled (`remind_at <= now()` and not
  yet notified), habits with a matching `reminder_time` that haven't been logged today, and
  workout reminders (the times in `workout_settings.reminder_times`, compared in Asia/Jerusalem
  and sent every day, whether or not a workout is already logged), then sends a push via the `web-push`
  library to every stored subscription for that user

**This was already set up for you (via MCPs), no action needed:**
- `pg_cron` and `pg_net` extensions enabled on the Supabase project
- A `cron_secret` stored in Supabase Vault, and a `send-due-notifications` cron job scheduled to
  call the deployed `send-notifications` Edge Function every minute
- The Edge Function itself, deployed at
  `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/send-notifications`
- The `push_subscriptions` table (RLS-protected, one row per device) and new columns:
  `habits.reminder_enabled`, `habits.reminder_time`, `habits.last_notified_date`,
  `todos.reminder_enabled`, `todos.remind_at`, `todos.notified_at`

**What still requires manual action — there's no MCP tool that can write Vercel environment
variables or Supabase Edge Function secrets, so these must be added by hand:**

In **Vercel** (Settings → Environment Variables, step 2 below) — only needed by the browser and
the subscribe/unsubscribe endpoints, never by the notification sender itself:

| Name | Value |
|---|---|
| `VITE_VAPID_PUBLIC_KEY` | `BCPyVmqKJ3SIxbQt9JYkCPV8FkTF6pFytctsl1DTVBSusLRMKgcLxjtttX-MA7HARDqNo7zUr37vGntNZEn5tLQ` — the browser needs this to call `pushManager.subscribe()` |

In **Supabase** (Dashboard → your project → **Edge Functions → Manage secrets**, or
`supabase secrets set` via the CLI) — these are read by the `send-notifications` function:

| Name | Value |
|---|---|
| `VAPID_PUBLIC_KEY` | `BCPyVmqKJ3SIxbQt9JYkCPV8FkTF6pFytctsl1DTVBSusLRMKgcLxjtttX-MA7HARDqNo7zUr37vGntNZEn5tLQ` |
| `VAPID_PRIVATE_KEY` | `-lSYIueFwVAgIs_RFzfBDvvIR5ctM33zABnf_tATcIs` |
| `VAPID_SUBJECT` | `mailto:ophirk8396@gmail.com` (or any contact address — required by the Web Push spec) |
| `CRON_SECRET` | `fa6e9b50a5ce3a434177549e919a2dc9e53f3600e1420b2ee13e2e72361249db` — must match exactly what's stored in Supabase Vault; only change this if you also update the Vault secret and the cron job |

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` do **not** need to be set manually — Supabase
injects both into every Edge Function automatically, scoped to this project.

**Enabling notifications on iPhone:**
1. Open the deployed app in Safari and tap **Share → Add to Home Screen** (push notifications
   only work for installed PWAs on iOS — Safari tabs can't receive them, per Apple's WebKit
   restriction since iOS 16.4)
2. Open the app from the Home Screen icon (not from Safari)
3. Go to **Settings** in the app's nav and tap **Enable notifications**, then accept the
   permission prompt
4. Set a reminder time on a habit (Habits → edit a habit → toggle **Reminder**), or set a due
   date/time and toggle **Remind me** on a task (Tasks → edit a task), and wait — it should
   arrive as a real lock-screen notification

**If the Edge Function's project changes** (e.g. a different Supabase project), update the cron
job's target URL with:
```sql
select cron.alter_job(
  (select jobid from cron.job where jobname = 'send-due-notifications'),
  command := $$
  select net.http_post(
    url := 'https://<new-project-ref>.supabase.co/functions/v1/send-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
```

---

## 1h. Focus Summaries — Enable the AI focus section

The Dashboard's "Focus" section (Tomorrow / This Week tabs) replaces the old "Upcoming Events" list
with a short AI-generated briefing of what's relevant for each period, built from your local todos
and calendar events (plus Google Calendar, if connected). It's powered by Anthropic's Claude API
and cached in a new `focus_summaries` table.

**How it works end-to-end:**
- A Supabase Edge Function (`supabase/functions/generate-focus-summary`) builds a small JSON context
  (todos due in the period, local `events` rows in range, and — if you've connected Google Calendar —
  matching Google Calendar events, fetched by the function itself using a direct OAuth refresh) and
  asks Claude Haiku to write a short prioritized briefing, then upserts it into `focus_summaries`
  (one row per user per period).
- **Daily 7am refresh:** a `pg_cron` job (`generate-daily-focus-summaries`) calls the function every
  day at 4am UTC (≈7am Asia/Jerusalem during daylight saving; ≈6am in winter, since `pg_cron` has no
  timezone-aware scheduling — adjust the cron schedule yourself if the seasonal drift bothers you).
- **Triggered refresh:** Postgres triggers on `todos` (insert/update of `due_date`) and `events`
  (insert/update of `event_date`) call the same function whenever an item lands tomorrow or within the
  next 7 days, so adding something relevant updates the cached summary without waiting for 7am.
- **Manual refresh:** the refresh icon in the Focus section calls the function directly
  (`supabase.functions.invoke`), authenticated with your own session — it only ever regenerates your
  own summary for the active tab.
- Both the cron job and the DB triggers authenticate to the function the same way
  `send-due-notifications` does — via the `cron_secret` already stored in Supabase Vault.
- The daily refresh and the triggered refresh are each gated by a pair of per-period toggles in
  Settings, one for the "Tomorrow" period and one for "This Week" —
  `auto_generate_focus_summaries_daily_today` / `_week` (checked by the edge function before the
  cron sweep) and `auto_generate_focus_summaries_on_change_today` / `_week` (checked by the
  `notify_focus_refresh` trigger function) — so you can e.g. disable auto-generation for the weekly
  summary while keeping it on for tomorrow's.

**This was already set up for you (via MCPs), no action needed:**
- The `focus_summaries` table (RLS: read-only for the owning user; all writes go through the edge
  function's service-role key)
- The `notify_focus_refresh` Postgres function and the `todos_focus_refresh` / `events_focus_refresh`
  triggers
- The `generate-daily-focus-summaries` cron job
- The `generate-focus-summary` Edge Function itself, deployed at
  `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/generate-focus-summary`

**What still requires manual action** — there's no MCP tool that can write Supabase Edge Function
secrets, so these must be added by hand in **Supabase Dashboard → your project → Edge Functions →
Manage secrets** (or `supabase secrets set` via the CLI):

| Name | Value |
|---|---|
| `ANTHROPIC_API_KEY` | Your Claude API key from [console.anthropic.com](https://console.anthropic.com/) — required for the function to generate anything; without it, only the "nothing scheduled" fallback message is produced |
| `GOOGLE_CLIENT_ID` | The same OAuth Client ID used in step 1a/1d — needed so the function can refresh your Google token itself and read Calendar events server-side. **This is a separate copy from the Vercel env var of the same name** — Edge Functions and Vercel don't share secrets |
| `GOOGLE_CLIENT_SECRET` | The same OAuth Client Secret as above — same "separate copy" note applies |

If `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` aren't set, the Focus section still works — it just
won't include Google Calendar events in the summary, only local app events.

`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `CRON_SECRET` do **not** need to be set manually —
the first two are injected automatically by Supabase, and `CRON_SECRET` was already configured as
part of the push notifications setup (step 1g) and is reused here.

---

## 1i. Shopping List Photo Import

The Shopping page's "Import from photo" button lets you upload a photo of a shopping list (handwritten,
printed, or a recipe's ingredients) and have Claude extract the items, which are then inserted directly
into your `shopping_items`.

**How it works:** the button calls the `extract-shopping-items` Supabase Edge Function
(`supabase/functions/extract-shopping-items`) via `supabase.functions.invoke`, authenticated with your
own session. The function sends the image to Claude, parses the returned JSON list of item names, and
inserts them on the list that is open (checked against who may use it), or on your default list.

**No additional manual setup needed** — the function reuses the same `ANTHROPIC_API_KEY` Edge Function
secret configured in step 1h, and `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` are injected automatically.

---

## 1n. Recipe Import (AI)

The Recipes page's "+" button offers three AI-assisted ways to start a new recipe, alongside a manual
form: **Prompt to recipe** (describe a dish, Claude invents a full recipe), **Paste recipe text** (Claude
parses freeform pasted text), and **Paste a link** (the function fetches the page server-side, strips it
to plain text, and Claude extracts the recipe). All three share one Edge Function,
`supabase/functions/import-recipe`, taking `{ mode: 'prompt' | 'paste' | 'link', input: string }` and
using the `claude-haiku-4-5-20251001` model (same family as the Focus Summary and Friends summarization
features). Unlike Shopping's photo import, this function returns a parsed **draft only** — nothing is
written to the database. The client lands on the manual recipe editor pre-filled with the draft so you
can review and adjust before saving.

**No additional manual setup needed** — reuses the same `ANTHROPIC_API_KEY` Edge Function secret as the
other AI features.

---

## 1j. Voice Shortcuts (Siri) — Add to shopping list / log a climb / add a todo / daily briefing

You can say "Hey Siri, add to shopping list", "Hey Siri, log a climb", or "Hey Siri, add a todo"
and dictate freeform text (e.g. "milk, eggs, and bananas", "three v three, one v five six", or "call
the dentist tomorrow at 3pm, high priority") — it gets parsed by Claude and written directly into
your `shopping_items` / `climbing_sessions`+`climbing_attempts` / `todos` tables, no need to open
the app. You can also say "Hey Siri, what's my day look like" for a spoken AI summary of today's
calendar events and tasks — nothing is written anywhere for this one, it's read-only.

**How it works:** four Supabase Edge Functions. `voice-shopping`, `voice-climbing`, and
`voice-todo` each take a `{"transcript": "..."}` POST body, parsed by Claude and written to your
tables. `daily` takes no body — it pulls today's `events` and today's `todos`, hands them to Claude
Haiku, and returns a short spoken-style summary. Since a Siri Shortcut can't hold a short-lived
Supabase session JWT, all four authenticate with a separate
long-lived **personal API token** instead (`api_tokens` table — `token_hash` only, the raw token is
never stored). Generate one in **Settings → Voice shortcuts (Siri) → Generate new token**; it's
shown once, so copy it immediately.

**This was already set up for you (via MCPs), no action needed:**
- The `api_tokens` table (RLS: each user manages only their own rows)
- The `voice-shopping`, `voice-climbing`, `voice-todo`, and `daily` Edge Functions, deployed with
  `verify_jwt: false` (they do their own auth via the token hash, not Supabase's built-in JWT
  check), at:
  - `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/voice-shopping`
  - `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/voice-climbing`
  - `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/voice-todo`
  - `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/daily`
- All four reuse the existing `ANTHROPIC_API_KEY` Edge Function secret (step 1h) — no new secret
  needed. `daily` uses the `claude-haiku-4-5-20251001` model (same family as the Focus Summary
  feature) to keep the briefing fast and cheap.

**What still requires manual action — building the iOS Shortcuts themselves can't be done via
MCP, it's a one-time setup in the Shortcuts app on your iPhone.**

### Step 1 — Generate your token

Open **Settings** in the app → **Voice shortcuts (Siri)** → **Generate new token**. Copy it
immediately; it's shown once and isn't recoverable (revoke and generate a new one if you lose it).
You'll paste this into both Shortcuts below as `<YOUR_TOKEN>`.

### Step 2 — Build "Add to Shopping List"

In the iOS **Shortcuts** app, tap **+** to create a new shortcut, name it `Add to Shopping List`,
and add these actions in order:

**Action 1: Dictate Text**
- Language: your choice
- Stop Listening: "After Pause" (default is fine)

**Action 2: Get Contents of URL**

Tap to expand it and set:

| Field | Value |
|---|---|
| URL | `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/voice-shopping` |
| Method | `POST` |
| Headers | `Authorization` = `Bearer <YOUR_TOKEN>` |
| Headers | `Content-Type` = `application/json` |
| Request Body | `JSON` |

In the JSON body editor, add one field:

```
Key: transcript
Value: [tap the variable picker, select "Dictated Text" from Action 1]
```

The body should render as (with the variable chip in place of the bracket):

```json
{"transcript": [Dictated Text]}
```

**Action 3: Get Dictionary Value**
- Add action **Get Dictionary Value**, set Get → `Value for Key`, key = `message`, dictionary =
  the output of Action 2 ("Contents of URL")

**Action 4: Speak Text**
- Add action **Speak Text**, set its input to the output of Action 3 (the `message` value)

**Action 5: name it so Siri can trigger it**
- On current iOS, any shortcut is automatically invocable by saying **"Hey Siri" + its exact
  name** — there's no separate "Add to Siri" phrase-recording step anymore. Just make sure the
  shortcut is named exactly the phrase you want to say, e.g. `Add to shopping list`.
- (Some iOS versions still expose a "Siri Phrases" option under the shortcut's Details/settings
  icon if you want a phrase different from the name — but renaming is the reliable, version-proof
  way.)

### Step 3 — Build "Log a climb"

Duplicate the shortcut and rename it `Log a climb`, then edit Action 2:

| Field | Value |
|---|---|
| URL | `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/voice-climbing` |
| Method | `POST` |
| Headers | `Authorization` = `Bearer <YOUR_TOKEN>` |
| Headers | `Content-Type` = `application/json` |
| Request Body (JSON) | `{"transcript": [Dictated Text]}` (same as before) |

Leave Actions 3–4 (Get Dictionary Value on `message`, then Speak Text) as-is.

### Step 4 — Build "Add a todo"

Duplicate the shortcut again and rename it `Add a todo`, then edit Action 2:

| Field | Value |
|---|---|
| URL | `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/voice-todo` |
| Method | `POST` |
| Headers | `Authorization` = `Bearer <YOUR_TOKEN>` |
| Headers | `Content-Type` = `application/json` |
| Request Body (JSON) | `{"transcript": [Dictated Text]}` (same as before) |

Leave Actions 3–4 as-is.

### Step 5 — Build "Daily briefing"

This one skips dictation entirely — there's no transcript to send, just a request for the day's
summary. Create a new shortcut named e.g. `What's my day look like` with two actions:

**Action 1: Get Contents of URL**

| Field | Value |
|---|---|
| URL | `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/daily` |
| Method | `POST` |
| Headers | `Authorization` = `Bearer <YOUR_TOKEN>` |
| Headers | `Content-Type` = `application/json` |

Leave the request body empty — the function doesn't need one.

**Action 2: Get Dictionary Value**
- Get → `Value for Key`, key = `message`, dictionary = the output of Action 1

**Action 3: Speak Text**
- Input = the output of Action 2

Name the shortcut whatever phrase you want to say to Siri, same as Step 2's naming note.

### Step 6 — Use it

Say **"Hey Siri, add to shopping list"**, **"Hey Siri, log a climb"**, **"Hey Siri, add a
todo"**, or **"Hey Siri, what's my day look like"**, then speak naturally where dictation applies:

- Shopping: *"milk, eggs, and bananas"*
- Climbing: *"three v three, one v five six, fell on a v six seven"*
- Todo: *"call the dentist tomorrow at 3pm, high priority"*
- Daily briefing: nothing to say — it just runs and speaks back

Siri dictates, sends it to the matching Edge Function, and speaks back a confirmation like
*"Added Milk, Eggs, Bananas to your shopping list."*, *"Logged 3 climbs: v2-3, v5-6, v6-7
(project)."*, *"Added 1 task: Call the dentist."*, or, for the daily briefing, a couple of sentences
covering today's events and today's tasks. Entries appear in the app the next time the Shopping,
Climbing, or Todos page loads.

**Climbing grade parsing rule:** a single spoken grade always rounds *up* to the band where it's
the upper bound — "v4" → `v3-4`, "v7" → `v6-7` — except "v0", which has no band below it and maps
to `v0-1`. A spoken range like "five six" maps directly to `v5-6`.

**Todo parsing:** relative dates/times ("tomorrow", "next Friday", "3pm") are resolved to absolute
values relative to the day you spoke. Priority defaults to "medium" unless you say "high
priority"/"urgent" or "low priority"/"whenever". If a date and time are both given, a reminder is
automatically enabled (matching the in-app "add a time to get a reminder" behavior).

**Troubleshooting a Shortcut that fails silently:** temporarily replace the final **Speak Text**
action with **Show Result** on the raw output of "Get Contents of URL" — this surfaces the actual
JSON response (or HTTP error) instead of silence, which is the fastest way to tell whether the
token, URL, or JSON body is wrong.

**Revoking access:** delete a token from the Settings page at any time — any Shortcut using it
immediately stops working (the Edge Functions return `401 UNAUTHORIZED`).

---

## 1k. Multiple Google Calendar accounts

The Calendar page can show events from more than one Google account at once — for example, a
personal Gmail and a work account — merged into a single list/month view, each event badged and
color-coded by which account it came from. **This applies only to Calendar.** Google Tasks and
Google Drive still only ever sync the primary account (the one used to log into the dashboard).

**How it works:** the account used to log into the dashboard (via Google Sign-In) is always the
first/"primary" connected account. To connect additional accounts, go to **Settings → Connected
Google accounts → Connect another Google account** — this kicks off a separate, standalone OAuth
flow (`/api/google-connect-start`, a Vercel function → Google's consent screen →
`supabase/functions/google-connect-callback`, a **Supabase Edge Function**) that does **not**
touch your dashboard login session, so connecting a second account never logs you out or switches
who you're signed in as. The callback runs as an Edge Function rather than a Vercel function
specifically so it can use the auto-injected `SUPABASE_SERVICE_ROLE_KEY` without that key ever
needing to be pasted into Vercel — Google's redirect carries no Supabase session/JWT, so something
has to bypass RLS to write the new account's tokens, and Supabase's own injection is the least
exposure for that. Each connected account gets an auto-assigned color (in connection order) used
consistently across the Calendar list and month views. Disconnecting an account (the "×" next to
it in Settings) stops syncing its events and deletes its previously synced events from the app.

**This was already set up for you (via MCPs), no action needed:**
- The `google_accounts` table (renamed from `google_oauth_tokens`) now supports multiple rows per
  user, with a `color` column and a unique constraint on `(user_id, email)`
- The new `google_oauth_states` table — short-lived CSRF/nonce rows used to bridge the stateless
  OAuth callback back to the user who started it; rows expire and are unusable after ~10 minutes
- `events.google_account_id`, identifying which connected account each synced event came from,
  backfilled for any events that existed before this feature
- The `fetch-google-calendar` Edge Function now loops over every connected account per user, not
  just one
- The `google-connect-callback` Edge Function itself, deployed (`verify_jwt: false`, since Google's
  redirect carries no Supabase JWT) at
  `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/google-connect-callback`

**What still requires manual action:**

1. **Add the new redirect URI** in Google Cloud Console — see the updated step 1a above
   (`https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/google-connect-callback`). Without
   this, clicking "Connect another Google account" will fail at Google's consent screen with a
   redirect URI mismatch error.
2. **Add a new Supabase Edge Function secret**, `APP_URL` — in **Supabase Dashboard → your
   project → Edge Functions → Manage secrets** (or `supabase secrets set`), set it to your
   deployed app's URL, e.g. `https://<your-vercel-app>.vercel.app`. The callback needs this to
   know where to redirect back to (`/settings?google_connect=...`) after finishing — it has no
   incoming request from your app to infer the host from, since Google calls it directly.
   `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` must also be set as Edge Function secrets (the
   same ones already used in step 1h, but Edge Functions and Vercel keep separate copies).
   `SUPABASE_SERVICE_ROLE_KEY` does **not** need to be set anywhere by hand — Supabase injects it
   into every Edge Function automatically.

---

## 1l. Climbing-session auto-tasks and habit debt tracking

Two small quality-of-life additions, both fully server-side — no new secrets, no manual steps.

**Climbing-session auto-tasks:** every time the calendar sync runs and finds an event whose title
contains "אימון" or "טיפוס" (Hebrew for "training"/"climbing"), it creates a "Log a climb" task due
15 minutes after that event ends, with a push reminder enabled for that time. This runs inside the
existing `fetch-google-calendar` Edge Function, right after it upserts the synced events, so it
needs no separate cron job. Each task is deduped against the calendar event via the new
`todos.source_event_id` column, so re-syncing the same event (it runs every 15 minutes) never
creates duplicate tasks. If the event has no end time (an all-day entry), the task is just due on
the event's end date with no specific time and no reminder.

**Habit debt:** daily habits now accrue "debt" — one point for every calendar day (Asia/Jerusalem)
they're not logged. Debt is shown per habit — next to it on the Habits page, and as a badge on its
avatar on the Dashboard's Today card; there's no cross-habit aggregate. Marking a habit complete
pays down debt 1-for-1 (un-marking it the same day
restores the debt it paid, so toggling doesn't let you grind the counter down for free); debt does
not reset completion requirements, it's purely informational — e.g. missing a push-up day once just
shows "1 owed" next to the habit, it doesn't change what counts as "done" today. If debt remains
after today's completion (multiple missed days, only one paid down per log), the habit icon shows a
dashed border instead of a solid one, and the "owed" label adds "paid 1 today" — so it's visually
clear today's log only partially cleared the debt.
- A new `accrue-habit-debt` Edge Function checks, for every daily habit, whether yesterday
  (Asia/Jerusalem calendar date) has a `habit_logs` row; if not, it increments that habit's `debt`
  by 1. It records the date it last checked in `habits.debt_checked_date` so re-running it for the
  same day is a no-op (idempotent), matching the pattern used elsewhere in this codebase
  (`habits.last_notified_date`).
- **Daily 7am check:** a `pg_cron` job (`accrue-habit-debt-daily`) calls the function every day at
  4am UTC — same ≈7am Asia/Jerusalem during daylight saving / ≈6am in winter caveat as the Focus
  summaries cron in step 1h, since `pg_cron` has no timezone-aware scheduling.
- The cron job authenticates the same way every other cron-triggered function in this app does —
  via the `cron_secret` already stored in Supabase Vault. No new secret was needed.

**This was already set up for you (via MCPs), no action needed:**
- `habits.debt` (integer, defaults to 0) and `habits.debt_checked_date` (date, nullable)
- `habit_logs.paid_debt` (boolean) — tracks whether a given day's log paid down debt, so un-marking
  it can correctly restore that debt
- `todos.source_event_id` (text, nullable) — links an auto-created "Log a climb" task back to the
  calendar event that spawned it
- The `accrue-habit-debt` Edge Function, deployed at
  `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/accrue-habit-debt`
- The `accrue-habit-debt-daily` cron job
- The updated `fetch-google-calendar` Edge Function (climbing-session task creation)

---

## 1m. Morning rain notification

Every morning, if today's forecast calls for rain, you get a push notification — "It's raining
today" / "Take an umbrella with you." — the same way habit/todo reminders arrive (step 1g), no
in-app action needed.

**How it works:** a new Edge Function (`supabase/functions/send-rain-notification`) calls
Open-Meteo's `daily` forecast endpoint (not just current conditions) for the fixed Jerusalem
location, for today only (`forecast_days=1`). It flags rain if the day's WMO weather code is any
drizzle/rain/thunderstorm code (51–57, 61–67, 80–82, 95–99 — the same codes that drive
`WeatherWidget`'s rain icon) or if `precipitation_probability_max` is at least 50%. If so, it sends
a push via `web-push` to every stored subscription, using the same `push_subscriptions` table and
`VAPID_*` secrets as the existing notification sender.
- **Daily 7am check:** a `pg_cron` job (`send-rain-notification-daily`) calls the function every
  day at 4am UTC — same ≈7am Asia/Jerusalem during daylight saving / ≈6am in winter caveat as the
  other 4am-UTC crons (steps 1h, 1l), since `pg_cron` has no timezone-aware scheduling.
- **Idempotency:** `weather_cache.rain_notified_date` records the Asia/Jerusalem calendar date a
  rain notification was last sent for, so re-running the function the same day (a manual retry, or
  a delayed cron run) never double-sends — same pattern as `habits.last_notified_date`.
- Authenticates the same way every other cron-triggered function in this app does — via the
  `cron_secret` already stored in Supabase Vault. No new secret was needed.

**This was already set up for you (via MCPs), no action needed:**
- `weather_cache.rain_notified_date` (date, nullable)
- The `send-rain-notification` Edge Function, deployed at
  `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/send-rain-notification`
- The `send-rain-notification-daily` cron job

**No manual action required** — it reuses the existing `push_subscriptions` table and
`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT`/`CRON_SECRET` Edge Function secrets from
step 1g. If you've already enabled notifications there, this works automatically; if not, follow
step 1g's "Enabling notifications on iPhone" instructions once.

---

## 1n. Friend interactions from passed calendar events

When a calendar event with linked friends (the "Friends" picker on an event, backed by the
`event_friends` table) moves into the past, each linked friend automatically gets a
`friend_interactions` row logged for it — the event's title as the note, the event's date as the
interaction date. No in-app action needed; this is purely time-based, the same way habit debt and
rain notifications are.

**How it works:** a new Edge Function (`supabase/functions/log-event-friend-interactions`) starts
from `event_friends` (only events a friend was ever explicitly linked to — small, regardless of how
large `events` grows from calendar sync) and joins into `events` to find any whose `event_date` is
before today (Asia/Jerusalem calendar date, same helper as `accrue-habit-debt`). For every match it
upserts a `friend_interactions` row per friend, deduped via the new `friend_id, source_event_id`
unique index so re-running it is a no-op for events already logged.
- **Daily 7am check:** a `pg_cron` job (`log-event-friend-interactions-daily`) calls the function
  every day at 4am UTC — same ≈7am Asia/Jerusalem during daylight saving / ≈6am in winter caveat as
  the other 4am-UTC crons (steps 1h, 1l, 1m).
- Authenticates the same way every other cron-triggered function in this app does — via the
  `cron_secret` already stored in Supabase Vault. No new secret was needed.

**This was already set up for you (via MCPs), no action needed:**
- `friend_interactions.source_event_id` (uuid, nullable, references `events.id` on delete set null)
  and a `friend_interactions(friend_id, source_event_id)` unique index
- The `log-event-friend-interactions` Edge Function, deployed at
  `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/log-event-friend-interactions`
- The `log-event-friend-interactions-daily` cron job

**No manual action required.**

---

## 1o. Meal idea share links

On the Meal ideas page, the share button creates a link to a public page (`/pick/<token>`) that
needs no login. Whoever has the link sees a card like the Random drawer — shuffle with "Another
one", tap "This one!" to tell you. The link works for 24 hours; you can revoke it earlier.

**How it works:**
- A link offers one meal type (or all), fixed when you create it. It reads your meals **live**, so
  edits show up on the page's next load.
- The `meal_shares` table is owner-only (RLS). The public page never touches it directly — it calls
  two `SECURITY DEFINER` functions that need the unguessable token and an unexpired link:
  `get_meal_share(token)` (the meals, or `null` if unknown/expired) and
  `pick_meal_share(token, meal_id)` (records the pick). Nothing is exposed beyond name, description,
  tags and photo.
- A pick fires the `meal_shares_notify_pick` trigger, which calls the
  `send-meal-pick-notification` Edge Function (same `cron_secret`-from-Vault auth as the other
  DB-triggered functions) and sends you a push. Re-picking the same meal doesn't notify again;
  picking a different one does. The pick also shows in the share drawer under "Active links".
- `vercel.json` sends `X-Robots-Tag: noindex` and `Referrer-Policy: no-referrer` for `/pick/*`.
- Expired links are swept whenever you create a new one.

**Already applied to the live project (2026-10-25).** On another project, apply
`supabase/migrations/20261025_add_meal_shares.sql` then
`supabase/migrations/20261025_restrict_notify_meal_pick_execute.sql` (in that order), and deploy
`supabase/functions/send-meal-pick-notification` **with JWT verification off**
(`supabase functions deploy send-meal-pick-notification --no-verify-jwt`) — it's called with the
cron secret, not a user JWT, like `send-notifications`. The second migration revokes the trigger
function from the API roles; Supabase grants new functions to them directly, so the first file's
`revoke ... from public` alone doesn't do it.

Uses the existing `VAPID_*` / `CRON_SECRET` secrets and `push_subscriptions` from step 1g — no new
secrets. If the project ref changes, update the URL inside `notify_meal_pick()`.

---

## 1p. Week planner

The **Week planner** page (`/planner`, also "Plan week" on the Calendar page) creates Google
Calendar events from reusable **presets** — climbing session, date night, anything you do often.
A preset has a title, emoji, a default start time and duration, the weekdays it usually happens on
(pre-selected every week), optional per-weekday time/duration overrides, and invitees. Planning a
week is then: tap the days you want, tap **Create**. Invitees get a Google Calendar invitation by
email. One-off time changes for a single event are made in the list under the grid and don't touch
the preset.

Events are created on your **primary** Google account (the one you log in with — the same account
Tasks and Drive use) through the `/api/google-calendar-events` Vercel function. No new env vars.

**Action required — grant the write permission once:**
1. **Google Cloud Console → OAuth consent screen → Data Access → Add or Remove Scopes**: add
   `https://www.googleapis.com/auth/calendar.events` (you can remove `calendar.readonly`; the
   `.events` scope covers everything the calendar sync reads).
2. Open the Week planner, pick a day and press **Create**. The first time, the page says Google
   Calendar needs permission — tap **Allow access**, accept Google's consent screen, and you land
   back in the app. (Logging out and back in does the same.) Until then, creating returns
   `INSUFFICIENT_SCOPE`/403 and nothing is created.

**Database:** `supabase/migrations/20261128_add_week_planner.sql` adds the `week_presets` table
(RLS: each user sees only their own) and a nullable `friends.email` column. A friend's email is
what makes them appear in the planner's **@** suggestions — add it on the Friends page. The
suggestions also include people from your upcoming calendar events, and any full email address
can be typed in directly.

**Good to know:**
- Times are wall-clock in `Asia/Jerusalem`, like the rest of the app.
- A preset is considered already scheduled on a day if an event with the same title is already on
  that day, so running the planner twice doesn't double-book. Overlaps with existing events (and
  between planned ones) are flagged, not blocked.
- Events whose title contains `טיפוס` or `אימון` are recognised as climbing sessions by the
  calendar sync (the home widget, the "Log a climb" task) — give the climbing preset such a title.
- Friends are not auto-linked to the created events (the `event_friends` link is manual).

---

## 1q. Baby tracker and Family (shared with a partner)

Two pages, in two levels:

- **Family** (`/family`) is the top level: who is in the family (people, invites, your display name),
  which babies it has (add, rename, set the birth date, remove and bring back), and settings that
  apply to the whole family (its name).
- **Baby** (`/baby`) is one baby's log, with a Log and a History tab. With more than one baby, a row
  of names at the top switches between them (`?baby=<id>`; the last one is remembered on the device).

The log covers feeds (breast with a timer, bottle with an amount, solids), diapers
(wet/dirty/both/dry, stool color), sleep (a timer, or a past sleep), pumping (ml from the left and
right side, optionally how long), and notes. Once pumping has been used, the Log tab shows today's
pumped total, session count and left/right totals, and History adds "N ml pumped" to each day. The Log tab
shows time since the last feed and diaper change, how long the baby has been asleep or awake, today's
totals and the last 24 hours; History groups every day. A running sleep or breast-feed timer is
shared: either parent sees it and can stop it.

Every entry can be changed or removed: tap it to edit (time, amounts, a length for a finished feed
or pump, the note, and which baby it belongs to, for an entry logged under the wrong one), or tap
**Delete** in the same sheet (an Undo appears for a few seconds).

**It's the first feature that is shared between two accounts**, so it uses a different model from
everything else (which is `auth.uid() = user_id`): the unit of sharing is the **family**.

- `families` -> `family_members` (role `parent` or `viewer`) and `family_invites`; `families` ->
  `babies` -> `baby_events` (one table for every entry type, with a validated `details` JSON). A
  parent reads and writes everything in the family, a viewer only reads, and anyone else sees
  nothing. `anon` has no access to any of it and there are no public links. Adding a baby shares it
  with everyone already in the family; there is nothing to invite again.
- Nothing is removed by the app. Entries are marked `deleted_at` (that is what Undo uses, and it
  is what lets the other phone receive the change through Realtime, which doesn't filter removals by
  RLS). Babies are marked `deleted_at` too, so a removed baby and its log come back with **Bring
  back** on the Family page. Members aren't removed either: leaving sets `removed_at`, so old
  entries keep their author's name. A trigger keeps at least one parent in a family.
- Membership checks live in a `private` schema that the Data API doesn't expose
  (`private.is_family_member`, `private.is_family_parent`, and `private.is_baby_member` /
  `is_baby_parent`, which answer through the baby's family). The only public functions are
  `create_family()` and `accept_family_invite()`, both closed to `anon`. Babies are added with a
  plain insert, checked by a policy.
- Live sync: `baby_events` is added to the `supabase_realtime` publication, and the app also reloads
  when it comes back to the foreground, when the network returns, and every 45 s, so a missed live
  update heals itself. The family page (people, babies) reloads when the app comes back to the
  foreground.
- Edge functions use the service-role key and bypass RLS: any function that reads baby data in
  future (a Siri shortcut, a push to the other parent) has to check `family_members` itself.

**Adding your partner**

1. Family page -> enter her Google email -> **Create link** -> send it. The link works for one
   person for 7 days; with an email set, only that Google account can accept it. A leaked link is
   useless to anyone else, and you can revoke it from the same list. She sees every baby in the
   family, including ones added later.
2. She opens the link (`/baby/join/<token>`), signs in with Google (the link is remembered across the
   sign-in), enters the name to show on her entries, and taps Join.

**Manual steps**

- Her Google account needs to be able to sign in at all. If the Google Cloud OAuth consent screen is
  in *Testing* mode, add her email under **Test users**; the Supabase project must also allow new
  sign-ups (Authentication -> Sign In / Providers).
- She gets her own, empty dashboard: nothing of yours is visible to her. The only data shared
  between accounts is the baby tracker, plus three reference tables that were already readable and
  writable by any signed-in user (`app_settings`, `rs_quests`, `rs_diary_tasks`).
- There is no "delete all baby data" button. To erase a family, run
  `delete from public.families where id = '<family id>'` in the SQL editor (it cascades to its
  people, invites, babies and entries).

**Migrations**

1. `supabase/migrations/20261128_add_baby_tracker.sql`: the original per-baby model.
2. `supabase/migrations/20261130_add_families.sql`: adds families and moves the sharing up to them.
   It carries existing data over (one family per existing baby, with the same people, the same
   invite links and every entry untouched), points the entry policies at the family, and closes
   the old per-baby membership tables to the app.

Neither has statements that remove objects, so the Supabase MCP applies them without the
confirmation timeout described in `CLAUDE.md`. That is also why `baby_members` and `baby_invites`
(and the old `create_baby()` / `accept_baby_invite()`) are left in place, with all app access
revoked, instead of being dropped. Once you have checked that everything is where it should be, remove
them in the SQL editor:

```sql
drop table public.baby_invites;
drop table public.baby_members;
drop function public.create_baby(text, date, text, text);
drop function public.accept_baby_invite(text, text);
drop function private.guard_baby_member_update();
```

Between applying `20261130_add_families.sql` and the new version of the app being deployed, the
previous version of the Baby page can't load (it reads the tables that were closed), so deploy right
after applying it.

`src/features/baby/babyTrackerDb.test.ts`, `familyDb.test.ts` and `familyBackfill.test.ts` run the
migrations against an in-process Postgres and check the rules, including the carry-over of existing data.

### Wealth belongs to the family

`supabase/migrations/20261214_family_wealth.sql` makes wealth family data, like the shopping lists:

- `wealth_items`, `wealth_snapshots` and `wealth_goals` get a nullable `family_id`. A row with one is read and
  written by every active member of that family; a row without one is still personal (`user_id` = you). `user_id`
  now means "created / recorded by". The app moves the family's rows around only through `share_wealth()`; the
  `*_family_fixed` triggers refuse a client changing `family_id` directly.
- Owners are family members, not the old fixed labels: `wealth_items.owner_user_id` (null = Shared) and, for goals,
  `scope_owner_ids` + `scope_shared`. The app shows each person's family display name. Triggers check that an
  owner or a goal's scope is in the family, and that a snapshot takes its account's family.
- `families.lock_code` (default `0000`) is the family's page-lock code. Every member can read it; only an admin
  can change it (the existing "parents edit families" policy). See "Page lock" below.
- **Sharing what already exists.** Existing rows stay personal until someone taps **Share with the family** on the
  Wealth page, which calls `share_wealth(family_id, other_owner)`. It moves the caller's accounts, balance history and
  goals into the family for good. The old labels are translated: `ophir` becomes you, `shared` stays Shared, and
  `yael` becomes the person you pick as `other_owner` (the page asks when there are such rows). The migration did the
  `ophir` / `shared` part already; only the `yael` rows are waiting (`owner_was_yael` / `scope_was_yael`).
- Nothing was dropped by that migration (the Supabase MCP holds statements that remove objects, see `CLAUDE.md`).
  The old `owner` / `scope` text columns and the `owner_was_yael` / `scope_was_yael` carry-over markers were left
  for a follow-up.

`supabase/migrations/20261215_drop_wealth_owner_labels.sql` is that follow-up. It drops those four columns, so
owners exist only as family members (`owner_user_id`, `scope_owner_ids`, `scope_shared`), and replaces
`share_wealth(family_id, other_owner)` with `share_wealth(family_id)`: each account keeps its owner, so nobody has to
say who "yael" was any more. It contains `DROP`, so the Supabase MCP holds it: run it by hand in the SQL editor,
**after** the app version that no longer reads those columns is deployed. It stops without changing anything if some
wealth is still labelled yael and was never shared with a family.

`src/features/wealth/wealthFamilyDb.test.ts` replays the wealth, baby, family and family-wealth migrations against an
in-process Postgres and checks the carry-over, `share_wealth()`, who can see and change what, and the family code.
`wealthDropOwnerDb.test.ts` then runs the drop-owner migration on top (it must refuse while yael wealth is unshared).

---

## 2. Vercel — Environment Variables

As part of the import in step 0 (or right after), set these environment variables in the Vercel dashboard:

1. Go to [Vercel Dashboard](https://vercel.com/dashboard) → your project → **Settings → Environment Variables**
2. Add the following (for all environments: Production, Preview, Development):

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://tjjvrqamitwtoslinrxy.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRqanZycWFtaXR3dG9zbGlucnh5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE2Mzg1OTYsImV4cCI6MjA5NzIxNDU5Nn0.jl6QgjKL4amur6X0WzjeebBHnUBr09fB92eHs5f77oo` |
| `FINNHUB_API_KEY` | Free key from [finnhub.io/register](https://finnhub.io/register) — powers the TENB stock quote on the Stocks page. **No `VITE_` prefix** — this one stays server-side, read only by the `/api/stock-quote` serverless function, never shipped to the browser bundle |
| `GOOGLE_CLIENT_ID` | The same OAuth **Client ID** from step 1a / 1d. **No `VITE_` prefix.** |
| `GOOGLE_CLIENT_SECRET` | The same OAuth **Client Secret** from step 1a / 1d. **No `VITE_` prefix** — used only by the `/api/calendar-events` serverless function to refresh the Google access token, never shipped to the browser bundle |
| `VITE_VAPID_PUBLIC_KEY` | See step 1g above. The other push-notification secrets (`VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`) live in Supabase Edge Function secrets, not Vercel — see step 1g |

3. After saving, **redeploy** the project for env vars to take effect:
   - Go to **Deployments** tab → latest deployment → **⋯ → Redeploy**

> **Note:** The `.env.local` file in the repo already has these values for local development. It is gitignored and will NOT be committed.

---

## 3. Local Development

```bash
# Install dependencies
npm install

# Start dev server
npm run dev
# → App runs at http://localhost:5173

# Build for production
npm run build

# Preview production build
npm run preview
```

### Prerequisites
- Node.js 18+ and npm
- A Google account (for OAuth login)

---

## 4. Redeploying Later

Once the Vercel project is imported (step 0), every `git push` to the connected branch triggers an automatic deployment. No CLI or manual redeploy is needed:

```bash
git push origin claude/life-dashboard-plan-fsz8sq
```

The `vercel.json` in this repo configures SPA routing (all paths → `index.html`).

---

## 5. Database Reference

**Supabase Project:** `personal-dashboard`
**Project ID:** `tjjvrqamitwtoslinrxy`
**Region:** eu-central-1
**API URL:** `https://tjjvrqamitwtoslinrxy.supabase.co`

### Tables

| Table | Description |
|---|---|
| `habits` | Habit definitions (name, emoji, color, frequency, optional `reminder_time`/`reminder_enabled` for push reminders). `debt` tracks accumulated missed days for daily habits (see step 1l); `debt_checked_date` is the idempotency marker for the daily `accrue-habit-debt` cron |
| `habit_logs` | Daily check-offs per habit. `paid_debt` marks whether that day's check-off paid down the habit's debt counter (see step 1l), so un-marking it can restore the debt correctly |
| `todos` | Tasks with priority, due date, notes, optional `reminder_enabled`/`remind_at` for push reminders; `notified_at` tracks whether a push was already sent. `recurrence_interval`/`recurrence_unit` (`day`/`week`/`month`) make a task recur — completing it advances `due_date` by that interval instead of marking it done. `source` distinguishes local tasks from synced Google Tasks; Google rows carry `google_task_id` and get their `due_date` synced from Google on every `/api/google-tasks` fetch, which is what lets push notifications and due-date-aware features see them. `source_event_id` links an auto-created "Log a climb" task back to the calendar event that spawned it (see step 1l) |
| `climbing_sessions` | Bouldering session records |
| `climbing_attempts` | Individual attempts within a session |
| `shopping_lists` | Shopping lists: a person's own (`owner_id`) or a family's (`family_id`), never both. Archived (`archived_at`), never removed, by the app. `share_shopping_list()` moves a person's list into their family, one way. RLS: the owner, or active members of the family |
| `shopping_items` | Items on a list (`list_id`); `user_id` is who added it. An item added without a list goes to the person's default list (`user_settings.default_shopping_list_id`, else their first own list, created if needed). RLS: anyone who can use the list |
| `events` | Calendar events (manually created, local to the app, or synced from any connected Google account). `google_account_id` identifies which connected account a synced event came from (null for local events) |
| `files` | File metadata (actual files in Storage). `source` distinguishes local uploads from recursively-synced Google Drive files; Drive rows also carry `root_folder_id`, `drive_file_id`, `relative_path` (subfolder path within the synced root), and `drive_modified_time` (used to skip re-downloading unchanged files) |
| `week_presets` | Week-planner presets (step 1p): `title`, `emoji`, `default_time`/`default_duration_minutes`, `days` (usual weekdays, 0 = Sunday … 6 = Saturday), `day_overrides` (jsonb, per-weekday `{time, duration}`), `invitees` (jsonb `[{email, name}]`), `position`. RLS: owner only |
| `google_accounts` | One row per connected Google account (a user can have several — see step 1k); each row holds that account's OAuth refresh/access token, `email`, and an auto-assigned `color` used for Calendar badges. The oldest row per user (`created_at` ascending) is the "primary" account, used for Google Tasks and Google Drive, which stay single-account |
| `google_oauth_states` | Short-lived nonce rows for the standalone "connect another account" OAuth flow (step 1k) — bridges the stateless Google redirect callback back to the user who started it. Rows are single-use and expire after a few minutes |
| `google_drive_folders` | The Drive root folders a user has chosen to sync (Drive folder ID + name), plus `sync_status` / `sync_error` / `last_synced_at` for the recursive sync job. Deleting a row cascades to delete its synced `files` rows |
| `stock_alerts` | Price thresholds per stock symbol |
| `currency_alerts` | Target exchange rate thresholds per currency pair (`from_currency`/`to_currency`), with `direction` (`above`/`below`) deciding which side of `target_rate` triggers the alert |
| `notifications` | In-app notification banners (e.g. triggered stock/currency alerts, friend interaction reminders). `type` distinguishes `stock_alert`, `currency_alert`, and `friend_reminder`. Friend-reminder banners navigate to `/friends` when clicked |
| `push_subscriptions` | One row per subscribed browser/device (Web Push endpoint + keys), used by `/api/send-notifications` to deliver habit/todo/friend pushes |
| `friends` | People to stay in touch with. `email` (optional) is used for calendar invitations from the week planner. `goal_count`/`goal_unit` encode a frequency goal (e.g. 2x per week). `reminder_enabled` gates both in-app banners and push notifications. `last_notified_date` deduplicates push notifications (one per calendar day); `reminder_notified_at` arms/disarms the in-app banner (set when overdue, cleared when back on track) |
| `friend_interactions` | One row per logged interaction with a friend: `interaction_date` + optional `note`. Used to compute days-since-last-interaction and decide overdue status |
| `focus_summaries` | Cached AI-generated focus briefing per user per `period` (`today`/`week` — covering tomorrow and the week ahead, respectively), written by the `generate-focus-summary` Edge Function; `status`/`error` track the last generation attempt, `generated_at` is shown in the UI as "Updated X ago" |
| `api_tokens` | Long-lived personal API tokens (hashed, `token_hash` only) used by external callers like an iOS Shortcut that can't hold a short-lived Supabase session JWT — see step 1j |
| `recipes` | Recipe records: title, description, `servings` (base serving count the ingredient quantities are written for), `image_url` (uploaded to the `recipe-images` bucket or a pasted external URL), `source_url` (set when imported via "paste a link"), `import_method` (`manual`/`prompt`/`paste`/`link`), `last_viewed_at` (powers the "Recently viewed" rail) |
| `recipe_ingredients` | Ingredient lines per recipe: nullable `quantity`/`unit` (e.g. "salt, to taste" has neither), `name`, optional `note`, `position` for display order |
| `recipe_steps` | Ordered directions per recipe: `position` + `instruction` |
| `recipe_collections` | User-defined recipe collections/tags (e.g. "Baking", "Dessert") — `name` + `emoji`, unique per user |
| `recipe_collection_items` | Many-to-many join between `recipes` and `recipe_collections` |
| `reading_folders` | Nested reading-list folders — `parent_id` (null = root), cascade delete; a trigger rejects moving a folder into its own subtree |
| `reading_books` | Saved books — `folder_id` (null = root), Open Library `ol_key` (unique per user), `title`, `author`, `cover_url`, `is_read` + `read_at`, and `is_current` (the "currently reading" book shown on the home page; a unique partial index allows at most one per user) |
| `meals` | Meal ideas — meals you usually make at home: `name`, `description`, `image_url` (uploaded to the `meal-images` bucket), `recipe_id` (optional link to a `recipes` row; `on delete set null`), and `tags` (`text[]`, any of `breakfast`/`lunch`/`dinner`/`dessert`, enforced by a check constraint) |
| `wealth_items` | Wealth tracking accounts/holdings, shared with the family: free-form `name`, a built-in `category` (bank, savings, investment, pension, study_fund, provident_fund, crypto, real_estate, cash, other — validated in the app), `owner_user_id` (the family member it belongs to; null = Shared), `family_id` (null = still personal until shared with `share_wealth()`), `user_id` (created by) and optional `notes`. The old `owner` text column is removed by `20261215_drop_wealth_owner_labels.sql`. See step 1q |
| `wealth_snapshots` | Dated balance ledger per item (`recorded_on`, `balance`, `currency`); one row per item per day (unique `(item_id, recorded_on)`). An item's current balance is its latest snapshot, and the history feeds the net-worth trend. Deleting an item cascades to its snapshots. In a family, a snapshot always takes its account's `family_id` (a trigger), and anyone in the family can add one |
| `wealth_goals` | Financial goals: `target_amount` (NIS), optional `target_date`, `notes`, and either an optional `item_id` (the goal tracks just that account; deleting the account deletes the goal) or a scope: `scope_owner_ids` (`uuid[]` of family members) plus `scope_shared` (whether Shared accounts count) whose pooled wealth counts toward it. Like items it has a `family_id` (null = personal until shared). The old `scope` text column is removed by `20261215_drop_wealth_owner_labels.sql`. Progress is computed from current balances, not stored |
| `rs_archaeology_progress` | RuneScape Archaeology progress: one row per character and item (`character_id`, `artefact_key`, `found`; unique `(character_id, artefact_key)`). Artefacts are saved under their slug with the count found; solved mysteries share the table under a `mystery:` prefix (e.g. `mystery:fallen-angels`) with `found` 1. The artefact, collection and mystery lists are static data in `src/features/runescape/archaeology-data.ts` and `archaeology-mysteries-data.ts` (regenerated from the wiki with `node scripts/generate-archaeology-data.mjs`), not stored. Deleting a character cascades to its progress |
| `rs_pvm_progress` | RuneScape PvM path progress: one row per completed goal and character (`character_id`, `goal_key`, `completed_at`; unique `(character_id, goal_key)`). A row means the goal is done; un-ticking deletes it. Goal keys are stable ids like `arch-glacor:intro-1`. The bosses, what each teaches and their goals are static data in `src/features/runescape/pvm-data.ts` (from the PVME bossing path guide), not stored. Deleting a character cascades to its progress |
| `families` | The unit of sharing for the baby tracker: a `name` (default "Our family"). Created through `create_family()`, which also makes the caller its first parent. See step 1q. `lock_code` (4 digits, default `0000`) is the family's page-lock code, readable by members and changeable by admins only |
| `family_members` | Who is in a family: `role` (`parent`/`viewer`), `display_name` shown next to their entries, and `removed_at` (set when someone leaves or is removed; the row stays so old entries keep a name). Joining only happens through `accept_family_invite()` |
| `family_invites` | Single-use, 7-day invite links: an unguessable `token`, `role`, optional `invited_email` (only that account can accept), `accepted_*` and `revoked_at` |
| `babies` | A baby of a family (`family_id`): `name`, optional `birth_date` (empty until the birth) and `sex` (only for growth charts later). Added by parents with a plain insert; removed by setting `deleted_at` (and brought back by clearing it) |
| `baby_members`, `baby_invites` | Superseded by `family_members` / `family_invites`. Kept only because the Supabase MCP can't run `DROP`; no longer readable by the app. See the cleanup statements in step 1q |
| `baby_events` | Every log entry: `type` (feed/diaper/sleep/pump/temperature/medication/growth/note), `started_at`/`ended_at`, `in_progress` (a running timer; at most one per type per baby), `details` JSON validated per type by `private.baby_event_details_ok` (pumping: `ml_left` / `ml_right`, 0 to 1000 each), `logged_by`, and `deleted_at` (entries are only ever marked deleted). An entry can be moved to another baby of the same family |
| `user_settings` | One row per user of app preferences (Focus section toggles, bottom-nav items, More layout, Today widget order, Tomorrow banner times). `display_name` is the name the home page greets you with (empty = no name shown; set in Settings → Profile). Page lock adds `lock_code` (4 digits, default `0000`) and `locked_pages` (`text[]` of page keys from `src/lib/navItems.ts`, default `{wealth}`) — see the `20261016_add_page_lock.sql` migration |

### Storage

**Bucket:** `user-files` (private)
**Path convention:** `{user_id}/{folder_name}/{timestamp}.{ext}` for local uploads, `{user_id}/google-drive/{drive_file_id}` for files synced from Google Drive
**Max file size:** 50 MB (enforced at bucket level) — oversized Drive files are skipped on sync

Files are accessed via signed URLs (1-hour expiry), generated on demand when a user taps Download.

**Bucket:** `avatars` (public)
**Path convention:** `{user_id}/{friend_id}.{ext}`
**Max file size:** 5 MB (enforced in the client before upload)

Avatar images are served via public URLs (`getPublicUrl`), no signed URLs needed. RLS on the storage policy restricts writes to the owning user's folder (`(storage.foldername(name))[1] = auth.uid()::text`) while reads are public.

**Bucket:** `recipe-images` (public)
**Path convention:** `{user_id}/{recipe_id}.{ext}`
**Max file size:** 8 MB (enforced in the client before upload)

Recipe hero images work the same as avatars — public URLs, writes restricted to the owning user's folder. A recipe's `image_url` can also point at an external URL (pasted by the user, or carried over from a "paste a link" import); the app only ever attempts to delete from this bucket when the URL matches its own public-URL prefix, never for an external URL.

**Bucket:** `meal-images` (public)
**Path convention:** `{user_id}/{meal_id}-{timestamp}.{ext}`
**Max file size:** 8 MB (enforced in the client before upload)

Same model as `recipe-images`: public URLs, writes restricted to the owning user's folder. Every upload gets a fresh timestamped path, so replacing a photo never serves a stale image from the public CDN; the old file is removed after the row is updated. A meal with no photo of its own falls back to its linked recipe's image for display.

### RLS

All tables use the same policy pattern:
```sql
FOR ALL USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id)
```
`google_oauth_states` uses the same owner policy — a user can only insert/read/delete their own
nonce row. (The callback Edge Function uses the auto-injected service-role key since it has no
user session to act as, but the policy still applies to the `/api/google-connect-start` insert,
which runs as the user.)

The `families`, `family_*`, `babies` and `baby_events` tables are the exception: they are shared between the
members of a family, not owned by one user. Their policies call `private.is_family_member()` /
`private.is_family_parent()` (and, for entries, `private.is_baby_member()` / `private.is_baby_parent()`, which answer through the
baby's family). See step 1q. Wealth rows are either personal (`family_id` null, `user_id` = you) or the family's, and the same
membership check decides who reads and writes the family's.

Storage objects are scoped to `(storage.foldername(name))[1] = auth.uid()::text`.

---

## 6. Feature Summary

| Module | Route | Notes |
|---|---|---|
| Dashboard | `/` | Today's habits, tasks, and an AI-generated Focus section (Today / This Week tabs) summarizing relevant todos and calendar events, cached and refreshed daily at 7am, on relevant todo/event changes, and via a manual refresh icon (see step 1h) |
| Habits | `/habits` | Create/edit/delete, heatmap, streak, optional daily push reminder at a chosen time. Daily habits accrue "debt" for missed days, shown next to the habit and paid down 1-for-1 when completed (see step 1l) |
| Todos | `/todos` | Filters: Today / Upcoming / All / Done. Merges local tasks with your Google Tasks "My Tasks" list (badged "Google"). Checking the box syncs completion back to Google, proxied server-side through `/api/google-tasks` so tokens never reach the browser. Create/edit/delete stays local-only. Local tasks with a due date can toggle **Remind me** for a push notification at the due date/time, and set a recurrence (daily/weekly/monthly/custom interval) — completing a recurring task advances its due date instead of marking it done. Google Tasks get their due date synced into the database on every fetch and automatically send a push notification on their due date (no toggle needed, since Google Tasks have no time-of-day) |
| Climbing | `/climbing` | Log / History / Stats tabs |
| Shopping | `/shopping` | Single flat list |
| Calendar | `/calendar` | Upcoming events only (past hidden), plus a Month view. Merges local events with real Google Calendar events from every connected account, each color-coded by account (see step 1k); Calendar's per-account sync runs via the `fetch-google-calendar` Edge Function, not a Vercel function |
| Files | `/files` | Folder-based file storage. Also lets you recursively sync Google Drive folders (and all their subfolders/files) via a folder-tree picker — synced folders appear alongside local ones (badged "Google"); files are downloaded and stored in Supabase Storage, so they're viewable/downloadable exactly like local files, not links to Drive. Proxied server-side through `/api/google-drive-browse`, `/api/google-drive-folders`, and `/api/google-drive-sync` so tokens never reach the browser |
| Converter | `/converter` | Calculator-style currency converter (free, no-key [currency-api](https://github.com/fawazahmed0/currency-api)) with optional rate alerts. Always shown — no tabs. `/finance` redirects here |
| Stocks | `/stocks` | TENB stock quote with a price alert, proxied server-side through `/api/stock-quote` (Finnhub, needs `FINNHUB_API_KEY`) so the key never reaches the browser |
| Wealth | `/wealth` | Total wealth in NIS (per-item currency, converted with the same currency-api rates) with an Ophir / Yael / Shared owner filter. **Accounts**: built-in types (bank, savings, investment, pension, study fund, provident fund, crypto, real estate, cash) or fully custom names, each with an owner tag and notes. Every balance update is stored as a dated snapshot (backfilling a past date is allowed). **Goals**: target amount, optional date, and either one specific account to track or an owner scope (Ophir / Yael / Shared) whose pooled wealth counts; progress is computed from current balances. **Trend**: net worth over time, shown at today's exchange rates. Needs the `20261015_add_wealth.sql` migration |
| Week planner | `/planner` | Create Google Calendar events from presets for a Sunday–Saturday week, with invitations by email (see step 1p). Events are created by the `/api/google-calendar-events` Vercel function |
| Settings | `/settings` | Enable/disable push notifications for habits and todos (see step 1g); manage connected Google accounts for Calendar (see step 1k); independently toggle the Focus section's daily and on-change auto-refresh (see step 1h); **Page lock** — pick pages that ask for a 4-digit code before opening (see below) |
| Recipes | `/recipes` | Collections rail, search, and a recipe grid. Add a recipe via AI (prompt/paste text/paste a link — see step 1n) or a manual form with an Ingredients/Directions editor. Recipe detail (`/recipes/:id`) has a servings scaler that multiplies ingredient quantities for display only |
| Reading | `/reading` | Reading wish list. Search books via the free, keyless [Open Library](https://openlibrary.org/dev/docs/api/search) API (proxied through `/api/book-search`; `vite.config.ts` mirrors it in dev), save them as cover cards, mark read, filter by title/author/read status, and organize into nested folders with a Drive-style Move dialog. Mark one book as currently reading to show a widget under Today on the home page, where you can complete it (it stays in a persistent "finished" state) and pick the next one. Needs the `20260929_add_reading_list.sql` and `20260930_add_reading_current.sql` migrations |
| Meal ideas | `/meals` | 3-column grid of meals you make at home (photo, name and tag chips). Quick filter chips — All / Breakfast / Lunch / Dinner (default) / Dessert — plus search, both kept in the URL (`?tag=&q=`) so Back from a meal restores them. **Random** picks a meal from the current filter and search, with "Another one" to re-roll. The FAB quick-adds a meal (name + at least one tag) and leaves you on the grid — if the active filter or search would hide the new card, they adjust so it's visible. Tap a card to open its profile (`/meals/:id`), where you toggle tags, edit the description, change the photo and link a recipe from Recipes. Needs the `20261011_add_meals.sql` migration |
| RuneScape Archaeology | `/runescape/archaeology` | Linked from the RuneScape page's Overview tab; the tab is kept in the URL (`?tab=mysteries`, `?tab=collections`). **Artefacts**: the wiki's [Archaeology training](https://runescape.wiki/w/Archaeology_training) "Methods" tables (223 artefacts, grouped by level range and excavation hotspot, each row showing its dig site): enter how many of each you have found, and an artefact is Complete once found ≥ required. **Mysteries**: all 53 from the wiki's [Mysteries](https://runescape.wiki/w/Mysteries) list in order of availability (Archaeology level, then after the mysteries each one follows), each with a short summary, how to begin, requirements, dig site, and expandable items/rewards; tick them off as solved. **Collections**: the 54 collections (the NPC's and the Museum's versions share a row) with the level at which each can first be completed, who takes it, and its artefacts. Progress is per RuneScape character. Needs the `20261019_add_rs_archaeology_collections.sql` migration |
| RuneScape PvM path | `/runescape/pvm` | Linked from the RuneScape page's Overview tab; the tab is kept in the URL (`?tab=intermediate`, `?tab=advanced`, `?tab=notes`). Follows the [PVME bossing path](https://pvme.io/pvme-guides/new-to-bossing/bossing-path/) guide: **Introductory** (Arch-Glacor, GWD2, Osseous), **Intermediate** (Araxxor, Elite Dungeon 2, TzKal-Zuk normal mode) and **Advanced** (Raksha, Kerapac hard mode). Each boss is a collapsible card with its description, what to learn from it, and its introductory and advanced goals; tap a goal to mark it completed (tap again to undo). A progress card shows goals done and the next open goal in path order. **Notes** holds the guide's reference sections (how to use the path, bosses with limited learning opportunities, next steps, related guides). Progress is per RuneScape character. Needs the `20261022_add_rs_pvm_progress.sql` migration |

---

## Page lock

Pages you choose (Wealth is locked by default) ask for a 4-digit code before they open. Settings → **Page lock** picks the pages and changes the code; the code starts as `0000`, so change it.

- **Two codes.** Your own code (`user_settings.lock_code`) opens your personal pages. Pages whose data belongs to the family (`FAMILY_PAGES` in `src/lib/pageLock.ts`: Wealth) open only with the **family code** (`families.lock_code`), which is the same for everyone in the family. Your own code does not open them. Only a family admin can change the family code, from the **Family** page (Settings section → Family code, which asks for the current family code first) or from Settings → Page lock → Manage → "Change family code". Which pages are locked at all is still each person's own choice. Someone who isn't in a family has no family code, so Wealth falls back to their own.

- **How it works:** every page route sits under `LockGate` (`src/features/lock/`). Opening a locked page redirects to `/unlock`, and the right code sends you on to the page you asked for. The locked page's component never mounts, so it doesn't fetch its data either. Any page in `NAV_ITEMS` can be locked, including nested routes (`/recipes/:id`), so new pages become lockable automatically. Home, Settings and Links can't be locked.
- **When it re-locks:** leaving the page, reloading, or leaving the app in the background for a minute.
- **Changing the lock:** opening "Manage page lock" in Settings asks for the current code first, so a bystander can't switch a lock off.
- **Wrong codes:** every 5th wrong code in a row starts a cooldown (30s, doubling up to 10m), kept across reloads.
- **What it is not:** a screen lock, not data security. The code is checked in the browser against `user_settings.lock_code` (or `families.lock_code` for family pages), and the underlying data stays readable through the API under your login (every family member can read the family's wealth rows regardless of the code). It keeps someone holding your unlocked phone out of a page; it does not protect against someone with your account.
- **If the lock settings can't be loaded**, lockable pages stay closed (with a retry button) rather than opening.

---

## 7. Troubleshooting

**Login loop / OAuth not working:**
- Check Supabase → Authentication → URL Configuration (Site URL + Redirect URLs)
- Verify Google Cloud Console OAuth credentials have the correct redirect URI: `https://tjjvrqamitwtoslinrxy.supabase.co/auth/v1/callback`
- Make sure Google provider is enabled in Supabase

**"Row violates RLS policy" errors:**
- Make sure you are logged in (the user session exists)
- Check that `user_id` is being passed correctly in insert operations

**File upload fails:**
- Confirm `user-files` bucket exists in Supabase → Storage
- Confirm the storage RLS policy is applied
- File size must be under 50 MB

**Build fails (`tsc` errors):**
```bash
npm run build 2>&1 | head -50
```
Common causes: unused imports (the tsconfig is set to `noUnusedLocals: false` to avoid this).

**Vite env vars not picked up:**
- Env var names must start with `VITE_`
- Restart the dev server after changing `.env.local`

**Google Calendar shows "Connect Google Calendar" / events never appear:**
- You logged in before this feature existed, or denied the calendar permission — click
  **Connect Google Calendar** on the Calendar page (or log out and back in) and accept the consent screen
- Confirm the Calendar API is enabled in Google Cloud Console (step 1d)
- Confirm `https://www.googleapis.com/auth/calendar.events` is listed under OAuth consent screen scopes
- If your OAuth consent screen is in Testing mode, confirm your account is listed as a test user
- Check that `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` are set in Vercel (no `VITE_` prefix) and redeploy

**`/api/calendar-events` 404s in local dev:**
- Same cause as the stock quote endpoint: `npm run dev` doesn't run serverless functions.
  Use `vercel dev` locally with `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` set in `.env.local` to test it.

**Google Tasks shows "Connect Google Tasks" / tasks never appear, or checking a box fails:**
- Click **Connect Google Tasks** on the Todos page (or log out and back in) and accept the consent
  screen — this is required even if Calendar is already connected, since Tasks is a separate scope
- Confirm the Tasks API is enabled in Google Cloud Console (step 1e)
- Confirm `https://www.googleapis.com/auth/tasks` is listed under OAuth consent screen scopes
- If your OAuth consent screen is in Testing mode, confirm your account is listed as a test user
- A 403 from `/api/google-tasks` means the stored token doesn't have the Tasks scope yet — reconnect

**`/api/google-tasks` 404s in local dev:**
- Same cause as the stock quote endpoint: `npm run dev` doesn't run serverless functions.
  Use `vercel dev` locally with `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` set in `.env.local` to test it.

**Google Drive shows "Connect Google Drive" / folder picker is empty, or no files appear:**
- Click **Allow Drive access** in the folder picker on the Files page (or the "Allow access" notice
  there) and tick Drive on the consent screen — required even if Calendar/Tasks are already
  connected, since Drive is optional and a separate scope
- Confirm the Drive API is enabled in Google Cloud Console (step 1f)
- Confirm `https://www.googleapis.com/auth/drive.readonly` is listed under OAuth consent screen scopes
- If your OAuth consent screen is in Testing mode, confirm your account is listed as a test user
- A 403 from `/api/google-drive-browse` or `/api/google-drive-sync` means the stored token doesn't
  have the Drive scope — use **Allow Drive access** on the Files page
- If a folder's card shows "sync failed", open it to see the error, then tap the refresh icon to retry

**`/api/google-drive-browse`, `/api/google-drive-folders`, or `/api/google-drive-sync` 404s in local dev:**
- Same cause as the stock quote endpoint: `npm run dev` doesn't run serverless functions.
  Use `vercel dev` locally with `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` set in `.env.local` to test it.

**"Connect another Google account" fails / redirects to `/settings?google_connect=error`:**
- Confirm the redirect URI `https://tjjvrqamitwtoslinrxy.supabase.co/functions/v1/google-connect-callback`
  is added in Google Cloud Console (step 1a) — a mismatch shows as an error on Google's own
  consent page, before it ever reaches the app
- Confirm `APP_URL`, `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET` are set as **Supabase Edge
  Function secrets** (step 1k) — without them, the `google-connect-callback` function returns
  `500 Missing server configuration.` instead of redirecting. Check its logs (Dashboard → Edge
  Functions → `google-connect-callback` → Logs) for the exact failure
- `?google_connect=expired` means the OAuth flow took too long (the `google_oauth_states` nonce
  row expired) — just click "Connect another Google account" again
- `?google_connect=no_refresh_token` means Google didn't grant offline access, usually because the
  account had already approved this app's scopes before without `prompt=consent` forcing a fresh
  grant — revoke the app's access at [myaccount.google.com/permissions](https://myaccount.google.com/permissions)
  and try connecting again

**`/api/google-connect-start` 404s in local dev:**
- Same cause as the stock quote endpoint: `npm run dev` doesn't run serverless functions.
  Use `vercel dev` locally with `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` set in `.env.local` to
  test it. The callback itself (`google-connect-callback`) is a Supabase Edge Function reachable
  directly at its Supabase URL — it isn't proxied through Vercel/local dev at all, so it works the
  same in local dev as in production as long as it's deployed and its secrets are set (step 1k).

**Stock quote returns 404 in local dev:**
- `npm run dev` runs plain Vite, which doesn't execute serverless functions — `/api/stock-quote` will 404
- To test it locally, install the Vercel CLI (`npm i -g vercel`) and run `vercel dev` instead, with `FINNHUB_API_KEY` set in `.env.local`
- It works normally once deployed to Vercel, no extra steps needed there

**Focus section shows "Couldn't generate a summary" / never says more than "nothing scheduled":**
- Confirm `ANTHROPIC_API_KEY` is set as a **Supabase Edge Function secret** (Dashboard → Edge
  Functions → Manage secrets) — without it, every period with at least one todo/event falls back to
  an error rather than a real summary
- Check the Edge Function's logs (Dashboard → Edge Functions → `generate-focus-summary` → Logs) for
  the actual error (e.g. `MISSING_ANTHROPIC_API_KEY` or an Anthropic API error with a status code)
- Tap the refresh icon in the Focus section to retry after fixing the secret

**Focus summary never includes Google Calendar events:**
- Confirm `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set as **Supabase Edge Function
  secrets** — these are a separate copy from the same-named Vercel env vars (step 1d), since Edge
  Functions and Vercel don't share secrets
- Confirm Google Calendar is connected for your account (Calendar page → "Connect Google Calendar")
- This is a soft dependency — if it's not configured, the summary just uses local app events instead
  of failing outright

**Focus summary doesn't update right after adding a todo/event:**
- Check `select * from cron.job_run_details where jobid = (select jobid from cron.job where
  jobname = 'generate-daily-focus-summaries') order by start_time desc limit 5;` for the daily run,
  or check the Edge Function logs for trigger-originated calls (body will include a `user_id` and
  `period`)
- The triggers only fire on **insert** or on an **update that changes `due_date`/`event_date`** —
  toggling a todo's completed state or editing its title doesn't re-trigger a refresh
- Use the refresh icon for an immediate update in the meantime

**"Enable notifications" button does nothing / shows "Could not enable push notifications":**
- Confirm `VITE_VAPID_PUBLIC_KEY` is set in Vercel and you've redeployed since adding it
- On iPhone, the app must be opened from the Home Screen icon (added via Share → Add to Home
  Screen), not from a regular Safari tab — iOS only allows push for installed PWAs
- Check the browser's notification permission for the site hasn't been previously denied

**Voice shortcut says nothing happened / Siri shortcut fails:**
- A `401` from `voice-shopping`/`voice-climbing`/`voice-todo`/`daily` means the token in the
  Shortcut's Authorization header doesn't match any row in `api_tokens` — regenerate one in
  Settings and update the Shortcut
- A `502 EXTRACTION_FAILED` means Claude couldn't parse the transcript as JSON, or didn't return any
  items/attempts — try dictating more clearly (e.g. "milk, eggs" or "three v three")
- A `502 SUMMARY_FAILED` from `daily` means Claude failed to generate the briefing — check the
  Edge Function logs for the underlying Anthropic API error
- Check the Edge Function's logs (Dashboard → Edge Functions → `voice-shopping` / `voice-climbing`
  / `voice-todo` / `daily` → Logs) for the exact error
- Confirm `ANTHROPIC_API_KEY` is set as a Supabase Edge Function secret (step 1h)

**Notifications never arrive even though "Enable notifications" succeeded:**
- Confirm `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and `CRON_SECRET` are all set
  as **Supabase Edge Function secrets** (Dashboard → Edge Functions → Manage secrets) — these are
  separate from Vercel's env vars and from each other
- Confirm the `send-due-notifications` cron job exists and is active:
  `select * from cron.job where jobname = 'send-due-notifications';` in the Supabase SQL editor
- Check recent runs: `select * from cron.job_run_details order by start_time desc limit 5;`
- Check the Edge Function's own logs (Dashboard → Edge Functions → `send-notifications` → Logs)
  for errors like `MISSING_CONFIG` (a secret isn't set) or `UNAUTHORIZED` (the `CRON_SECRET`
  secret doesn't match the one in Supabase Vault)
- A habit's `reminder_time` is stored in UTC (converted from your local time at save time) — if
  your habit reminder never fires, double check the time you picked actually matches an upcoming
  UTC minute, e.g. via the Habits page reminder display
- If a reminder/habit was already due *before* you enabled notifications, it won't retroactively
  send — only checks done after the subscription exists will fire

**Rain notification never arrives on a rainy day:**
- Confirm the `send-rain-notification-daily` cron job exists and is active:
  `select * from cron.job where jobname = 'send-rain-notification-daily';`
- Check the Edge Function's logs (Dashboard → Edge Functions → `send-rain-notification` → Logs) —
  the response body includes the day's `forecast` (weather code + max precipitation probability)
  even when no notification was sent, which is the fastest way to tell whether Open-Meteo just
  isn't forecasting rain today vs. something failing
- It only ever sends once per Asia/Jerusalem calendar day (`weather_cache.rain_notified_date`) — if
  you already got today's notification, a second manual run is expected to report
  `"skipped": "already notified today"`
- Same secret/subscription requirements as step 1g apply — no separate setup

## MCP server (let Claude manage tasks and events)

`POST /api/mcp` (a Vercel function) is an MCP server with tools to list, add, update and delete tasks and
calendar events. Supabase Auth is its OAuth 2.1 authorization server; the app hosts the consent screen
(`/oauth/consent`). Events follow Settings › Modules › Calendar › Google Calendar sync: with it on, events
are created, changed and deleted on Google Calendar too (guests are emailed by Google, `sendUpdates=all`),
using the same connected Google account and `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` as the app.

One-time setup, in the Supabase dashboard (not scriptable from here):

1. **Authentication → OAuth Server**: enable it, allow dynamic client registration, and set the
   **Authorization path** to `/oauth/consent`. Set the Site URL to the production Vercel URL.
2. Deploy to Vercel (`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are already set there).
3. In Claude: Settings → Connectors → Add custom connector → `https://<your-vercel-domain>/api/mcp`.
   Sign in with Google and press Allow on the consent screen.

Discovery: `/.well-known/oauth-protected-resource` (rewritten to `api/oauth-protected-resource.ts`)
points clients at `<supabase-url>/auth/v1`. Revoke an app's access from the Supabase auth settings.
