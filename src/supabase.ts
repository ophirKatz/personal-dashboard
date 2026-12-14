import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string

export const supabase = createClient(supabaseUrl, supabaseAnonKey)

export type HabitFrequency = 'daily' | 'weekly' | 'every_n_days'

// debt/debt_checked_date are the old mutable-counter fields, still read and
// written by the v1 implementation (src/features/habits/habitTaps.ts,
// src/utils.ts) whenever the habits_v2_enabled app_settings flag is off.
// interval_days only applies to the 'every_n_days' frequency, which is only
// creatable when the flag is on (see HabitForm.tsx).
export type Habit = {
  id: string
  user_id: string
  name: string
  emoji: string
  color: string
  frequency: HabitFrequency
  times_per_week: number | null
  interval_days: number | null
  reminder_enabled: boolean
  reminder_time: string | null
  last_notified_date: string | null
  created_at: string
  debt: number
  debt_checked_date: string | null
}

export type HabitLog = {
  id: string
  habit_id: string
  user_id: string
  logged_date: string
  created_at: string
  paid_debt: boolean
}

// Shape returned by the `habit_status` view (v2) and produced client-side
// for v1 by computeHabitStatusV1 (src/features/habits/habitStatus.ts) — the
// uniform shape both implementations feed to HabitCard/TodaySection so
// those components stay agnostic to which one is active.
export type HabitStatus = Habit & {
  owed_count: number
  is_due_today: boolean
  streak: number
  logged_today: boolean
  logged_today_count: number
}

export type AppSettings = {
  id: true
  habits_v2_enabled: boolean
}

export type Todo = {
  id: string
  user_id: string
  title: string
  notes: string | null
  due_date: string | null
  due_time: string | null
  priority: 'low' | 'medium' | 'high'
  completed: boolean
  completed_at: string | null
  created_at: string
  reminder_enabled: boolean
  remind_at: string | null
  notified_at: string | null
  source: 'local' | 'google'
  google_task_id: string | null
  source_event_id: string | null
  recurrence_interval: number | null
  recurrence_unit: 'day' | 'week' | 'month' | null
}

// A named part of the gym, identified by its label alone. Set up in the Climbing page's Settings tab.
export type ClimbingSection = {
  id: string
  user_id: string
  label: string
  created_at: string
}

// A route colour the user has set up: a label and a #rrggbb colour, shown in `position` order.
export type ClimbingRouteColor = {
  id: string
  user_id: string
  label: string
  hex: string
  position: number
  created_at: string
}

export type ClimbingSession = {
  id: string
  user_id: string
  session_date: string
  notes: string | null
  created_at: string
}

export type ClimbingAttempt = {
  id: string
  session_id: string
  user_id: string
  grade: string
  result: 'sent' | 'project' | 'completed_project'
  // Optional: the route's colour (a ClimbingRouteColor id), null when not recorded.
  color_id: string | null
  created_at: string
}

export type ShoppingItem = {
  id: string
  /** Who added it. */
  user_id: string
  list_id: string
  name: string
  checked: boolean
  created_at: string
}

export type CalendarEvent = {
  id: string
  user_id: string
  title: string
  event_date: string
  event_time: string | null
  event_end_date: string | null
  event_end_time: string | null
  notes: string | null
  location: string | null
  room: string | null
  created_at: string
  source: 'local' | 'google'
  google_event_id: string | null
  google_account_id: string | null
  html_link: string | null
  attendees: EventAttendee[] | null
}

// An event someone else invited the user to that the user has not accepted (no answer yet, or "maybe").
// Kept apart from events: the calendar sync leaves unaccepted invites out of them on purpose.
export type CalendarInvite = {
  id: string
  user_id: string
  google_account_id: string
  google_event_id: string
  title: string
  event_date: string
  event_time: string | null
  event_end_date: string | null
  event_end_time: string | null
  location: string | null
  html_link: string | null
  organizer_name: string | null
  organizer_email: string | null
  response_status: 'needsAction' | 'tentative'
  attendees: EventAttendee[] | null
  updated_at: string
  dismissed_at?: string | null
}

export type EventAttendee = {
  name: string | null
  email: string | null
  status: 'accepted' | 'declined' | 'tentative' | 'needsAction'
  self: boolean
  organizer: boolean
}

// Someone who was on an event, as remembered by an event template: a friend (linked in the app, and
// invited by email when they have one) and/or just an email address.
export type EventPerson = { friend_id: string | null; email: string | null; name: string }

// A common event the calendar has learned from past use (see supabase/migrations/20261129_add_event_templates.sql).
export type EventTemplate = {
  id: string
  user_id: string
  title: string
  title_key: string
  score: number
  last_used_at: string
  last_time: string | null
  last_duration_minutes: number | null
  last_people: EventPerson[]
  created_at: string
}

// An event title the user chose to have as a chip in the quick-add drawer (see supabase/migrations/20261129_add_quick_event_choices.sql).
export type QuickEventTitle = {
  id: string
  user_id: string
  title: string
  title_key: string
  emoji: string | null
  position: number
  created_at: string
}

// A person the user chose to have as a "With" chip: a friend, or just an email address.
export type QuickEventPerson = {
  id: string
  user_id: string
  friend_id: string | null
  email: string | null
  name: string | null
  position: number
  created_at: string
}

// Someone to invite to the events a week-planner preset creates.
export type Invitee = { email: string; name?: string | null }

// Per-weekday exception to a preset's default time (HH:MM) and duration (minutes).
export type DayOverride = { time?: string; duration?: number }

export type WeekPreset = {
  id: string
  user_id: string
  emoji: string
  title: string
  default_time: string
  default_duration_minutes: number
  days: number[]
  day_overrides: Record<string, DayOverride>
  invitees: Invitee[]
  position: number
  created_at: string
}

export type FileRecord = {
  id: string
  user_id: string
  name: string
  folder: string
  storage_path: string
  notes: string | null
  size_bytes: number
  mime_type: string
  created_at: string
  source: 'local' | 'google_drive'
  root_folder_id: string | null
  drive_file_id: string | null
  relative_path: string
  drive_modified_time: string | null
  is_starred: boolean
}

export type StockAlert = {
  id: string
  user_id: string
  symbol: string
  target_price: number
  triggered_at: string | null
  created_at: string
}

export type CurrencyAlert = {
  id: string
  user_id: string
  from_currency: string
  to_currency: string
  target_rate: number
  direction: 'above' | 'below'
  triggered_at: string | null
  created_at: string
}

export type GoogleDriveFolder = {
  id: string
  user_id: string
  folder_id: string
  folder_name: string
  created_at: string
  sync_status: 'idle' | 'syncing' | 'error'
  sync_error: string | null
  last_synced_at: string | null
}

export type UserSettings = {
  user_id: string
  auto_generate_focus_summaries_daily_today: boolean
  auto_generate_focus_summaries_daily_week: boolean
  auto_generate_focus_summaries_on_change_today: boolean
  auto_generate_focus_summaries_on_change_week: boolean
  show_focus_section: boolean
  default_focus_period: 'today' | 'week'
  bottom_nav_items: string[]
  more_sections: { id: string; title: string; items: string[] }[] | null
  today_sections_order: string[] | null
  tomorrow_banner_start: string
  tomorrow_banner_end: string
  tomorrow_banner_dismissed_at: string | null
  updated_at: string
}

export type FocusSummary = {
  id: string
  user_id: string
  period: 'today' | 'week'
  summary: string | null
  status: 'ready' | 'error'
  error: string | null
  generated_at: string | null
  updated_at: string
}

// `FocusSummary.summary` stores JSON.stringify(FocusSummaryPayload). The 'text'
// variant covers both a malformed model response and summaries generated
// before cards existed, so old cached rows keep rendering.
export type FocusCardItem = {
  type: 'todo' | 'event'
  id: string
  title: string
  date: string | null
  time: string | null
  priority?: 'low' | 'medium' | 'high'
  source?: 'local' | 'google'
}

export type FocusCard = {
  label: string
  insight: string
  items: FocusCardItem[]
}

export type FocusSummaryPayload =
  | { type: 'cards'; cards: FocusCard[]; note: string | null }
  | { type: 'text'; text: string }

export type WeatherCache = {
  id: string
  user_id: string
  latitude: number
  longitude: number
  temperature: number | null
  temperature_min: number | null
  temperature_max: number | null
  feels_like: number | null
  weather_code: number | null
  condition: string | null
  is_day: boolean | null
  humidity: number | null
  wind_speed: number | null
  status: 'ready' | 'error'
  error: string | null
  fetched_at: string | null
  updated_at: string
}

export type ApiToken = {
  id: string
  user_id: string
  label: string
  token_hash: string
  last_used_at: string | null
  created_at: string
}

export type Notification = {
  id: string
  user_id: string
  type: string
  title: string
  message: string
  read: boolean
  created_at: string
}

export type Friend = {
  id: string
  user_id: string
  name: string
  email: string | null
  notes: string | null
  details: string | null
  avatar_url: string | null
  goal_count: number
  goal_unit: 'day' | 'week' | 'month' | 'year'
  goal_mode: 'interval' | 'frequency' | 'none'
  reminder_enabled: boolean
  last_notified_date: string | null
  reminder_notified_at: string | null
  created_at: string
}

export type FriendInteraction = {
  id: string
  friend_id: string
  user_id: string
  interaction_date: string
  note: string | null
  created_at: string
}

export type TodoFriend = {
  id: string
  todo_id: string
  friend_id: string
  user_id: string
  created_at: string
}

export type EventFriend = {
  id: string
  event_id: string
  friend_id: string
  user_id: string
  created_at: string
}

export type Recipe = {
  id: string
  user_id: string
  title: string
  description: string | null
  servings: number
  image_url: string | null
  source_url: string | null
  import_method: 'manual' | 'prompt' | 'paste' | 'link'
  last_viewed_at: string | null
  created_at: string
}

export type RecipeIngredient = {
  id: string
  recipe_id: string
  user_id: string
  quantity: number | null
  unit: string | null
  name: string
  note: string | null
  position: number
  created_at: string
}

export type RecipeStep = {
  id: string
  recipe_id: string
  user_id: string
  position: number
  instruction: string
  created_at: string
}

export type RecipeCollection = {
  id: string
  user_id: string
  name: string
  emoji: string
  created_at: string
}

export type RecipeCollectionItem = {
  id: string
  recipe_id: string
  collection_id: string
  user_id: string
  created_at: string
}

export type ReadingFolder = {
  id: string
  user_id: string
  parent_id: string | null
  name: string
  created_at: string
}

export type ReadingBook = {
  id: string
  user_id: string
  folder_id: string | null
  ol_key: string | null
  title: string
  author: string | null
  cover_url: string | null
  first_publish_year: number | null
  is_read: boolean
  read_at: string | null
  is_current: boolean
  created_at: string
}

export type WorkoutExercise = {
  id: string
  user_id: string
  name: string
  icon: string
  builtin_key: string | null
  created_at: string
}

export type WorkoutPreset = {
  id: string
  user_id: string
  name: string
  is_default: boolean
  created_at: string
}

export type WorkoutPresetExercise = {
  id: string
  user_id: string
  preset_id: string
  exercise_id: string
  sets: number
  reps: number
  // Set for distance exercises (running), where sets/reps are unused placeholders.
  distance_km: number | null
  position: number
}

export type WorkoutLog = {
  id: string
  user_id: string
  preset_id: string | null
  preset_name: string | null
  log_date: string
  notes: string | null
  created_at: string
}

export type WorkoutLogExercise = {
  id: string
  user_id: string
  log_id: string
  exercise_id: string | null
  exercise_name: string
  icon: string
  sets: number
  reps: number
  // Set for distance exercises (running), where sets/reps are unused placeholders.
  distance_km: number | null
  position: number
}

export type WorkoutSettings = {
  user_id: string
  tracking_start_date: string
  reminder_enabled: boolean
  reminder_times: string[]
  last_reminder_slot: string | null
  created_at: string
}

export type RsCharacter = {
  id: string
  user_id: string
  name: string
  created_at: string
}

export type RsQuest = {
  id: string
  name: string
  difficulty: string | null
  members: boolean | null
  quest_points: number | null
  updated_at: string
}

export type RsGoalType = 'skill' | 'quest' | 'arbitrary'

export type RsGoal = {
  id: string
  user_id: string
  character_id: string
  type: RsGoalType
  skill_id: number | null
  target_level: number | null
  quest_id: string | null
  title: string | null
  completed_at: string | null
  sort_order: number
  created_at: string
}

/** 'All' is used by exploration areas, which have no tiers. */
export type RsDiaryTier = 'Beginner' | 'Easy' | 'Medium' | 'Hard' | 'Elite' | 'All'

export type RsDiaryTask = {
  id: string
  category: string
  area: string
  tier: RsDiaryTier
  name: string
  description: string | null
  position: number
  updated_at: string
}

export type RsDiaryProgress = {
  id: string
  user_id: string
  character_id: string
  task_id: string
  completed_at: string
}

export type RsArchaeologyProgress = {
  id: string
  user_id: string
  character_id: string
  artefact_key: string
  found: number
  updated_at: string
}

export type RsPvmProgress = {
  id: string
  user_id: string
  character_id: string
  goal_key: string
  completed_at: string
}

export type MealTag = 'breakfast' | 'lunch' | 'dinner' | 'dessert'

export type Meal = {
  id: string
  user_id: string
  name: string
  description: string | null
  image_url: string | null
  recipe_id: string | null
  tags: MealTag[]
  created_at: string
  /** Present when loaded with the `recipe:recipes(id,title,image_url)` embed. */
  recipe?: Pick<Recipe, 'id' | 'title' | 'image_url'> | null
}

/** A time-limited public link to a meal picker; see supabase/migrations/20261025_add_meal_shares.sql. */
export type MealShare = {
  id: string
  user_id: string
  token: string
  tag: MealTag | 'all'
  picked_meal_id: string | null
  picked_at: string | null
  expires_at: string
  created_at: string
  /** Present when loaded with the `picked:meals!picked_meal_id(id,name)` embed. */
  picked?: Pick<Meal, 'id' | 'name'> | null
}

/**
 * Who an account or a goal's scope points at: a family member's user id, or 'shared' for
 * accounts that belong to nobody in particular (stored as a null owner_user_id).
 */
export type WealthOwner = string

export type WealthItem = {
  id: string
  user_id: string
  name: string
  /** A built-in category key (see WEALTH_CATEGORIES); unknown values read as 'other'. */
  category: string
  /** The family member the account belongs to; null = Shared. (The old text `owner` column is unused.) */
  owner_user_id: string | null
  /** The family the account belongs to; null = still personal (shared with a family by share_wealth). */
  family_id: string | null
  notes: string | null
  created_at: string
}

/** One dated balance for an item. An item's current balance is its latest snapshot. */
export type WealthSnapshot = {
  id: string
  user_id: string
  item_id: string
  recorded_on: string // yyyy-MM-dd, local date
  balance: number
  currency: string // CurrencyCode, e.g. 'ils'
  created_at: string
}

export type WealthGoal = {
  id: string
  user_id: string
  name: string
  /** Always NIS. */
  target_amount: number
  target_date: string | null
  /** The family members whose accounts count toward the goal (with `scope_shared`). Ignored when item_id is set. */
  scope_owner_ids: string[]
  /** Whether the shared accounts count too. */
  scope_shared: boolean
  family_id: string | null
  /** When set, the goal tracks just this account instead of pooled wealth. */
  item_id: string | null
  notes: string | null
  created_at: string
}
