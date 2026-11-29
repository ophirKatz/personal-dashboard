import { useEffect, useState } from 'react'
import { Bell, CalendarPlus, ShoppingCart, Mountain, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../supabase'
import type { HabitLog, HabitStatus, Todo, CalendarEvent, Notification, Friend } from '../supabase'
import { today, tomorrow, advanceRecurrence, cn } from '../utils'
import { addDays, format } from 'date-fns'
import { refreshGoogleCalendarEvents } from '../features/calendar/googleCalendar'
import { toggleGoogleTask } from '../features/todos/googleTasks'
import { postponeToTomorrow, postponeToDateTime } from '../features/todos/postpone'
import { logFriendInteractionsForCompletedTask } from '../features/todos/friendInteractions'
import CurrentlyReadingWidget from '../features/reading/CurrentlyReadingWidget'
import FocusSection from '../features/focus/FocusSection'
import TodaySection from '../features/today/TodaySection'
import type { TodayEvent } from '../features/today/TodaySection'
import WorkoutWidget from '../features/workout/WorkoutWidget'
import { getDisplayName, getShowFocusSection } from '../lib/userSettings'
import { greetingText } from '../lib/greeting'
import ShoppingItemDrawer from '../features/shopping/ShoppingItemDrawer'
import QuickLogSessionDrawer from '../features/climbing/QuickLogSessionDrawer'
import { fetchNextClimbingSession, nextSessionLabel } from '../features/climbing/nextClimbingSession'
import { fetchClimbLogPending } from '../features/climbing/climbLogPending'
import { fetchItemsToBuyCount, itemsToBuyLabel } from '../features/shopping/itemsToBuy'
import QuickLinkCard from '../features/dashboard/QuickLinkCard'
import TaskDrawer from '../features/todos/TaskDrawer'
import QuickAddEvent from '../features/calendar/QuickAddEvent'
import { SavedNoticeBar, useSavedNotice } from '../features/calendar/SavedNotice'
import CircleCheckPlus from '../components/icons/CircleCheckPlus'
import { Button } from '../components/ui/button'
import { fetchHabitsV2Enabled, loadHabitStatuses, toggleHabitCompletion } from '../features/habits/habitStatus'

export default function Dashboard() {
  const [habits, setHabits] = useState<HabitStatus[]>([])
  const [recentHabitLogs, setRecentHabitLogs] = useState<HabitLog[]>([])
  const [habitsV2Enabled, setHabitsV2Enabled] = useState(false)
  const [todos, setTodos] = useState<Todo[]>([])
  const [tomorrowTodos, setTomorrowTodos] = useState<Todo[]>([])
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [loading, setLoading] = useState(true)
  const [showFocusSection, setShowFocusSection] = useState(true)
  const [user, setUser] = useState<User | null>(null)
  // undefined until the stored name is known, so the greeting never shows a name that is about to change.
  const [displayName, setName] = useState<string | null | undefined>(undefined)
  const [showAddItem, setShowAddItem] = useState(false)
  const [showLogSession, setShowLogSession] = useState(false)
  // Quick-link subtitles: undefined while loading, '—' if the query failed.
  const [shoppingSubtitle, setShoppingSubtitle] = useState<string | undefined>()
  const [climbingSubtitle, setClimbingSubtitle] = useState<string | undefined>()
  // A climbing session has ended and none has been logged since: the card glows until one is.
  const [climbLogPending, setClimbLogPending] = useState(false)
  const [showAddTask, setShowAddTask] = useState(false)
  const [showAddEvent, setShowAddEvent] = useState(false)
  const [friends, setFriends] = useState<Friend[]>([])

  const navigate = useNavigate()
  // After adding an event: said here, because the event may well be on a day this page does not show.
  const { notice, setNotice, showSaved, undo: undoEvent } = useSavedNotice(() => { loadLocalData() })

  function loadShoppingSubtitle() {
    fetchItemsToBuyCount().then(n => setShoppingSubtitle(itemsToBuyLabel(n)), () => setShoppingSubtitle('—'))
  }

  function loadClimbingSubtitle() {
    fetchNextClimbingSession().then(e => setClimbingSubtitle(nextSessionLabel(e)), () => setClimbingSubtitle('—'))
  }

  function loadClimbLogPending() {
    fetchClimbLogPending().then(setClimbLogPending, () => setClimbLogPending(false))
  }

  async function loadLocalData() {
    const t = today()
    const in7 = format(addDays(new Date(), 7), 'yyyy-MM-dd')
    // A week back is enough lookback to know which "due" period any habit
    // (even 1x/week) currently sits in — see isHabitDueToday in utils.ts.
    const habitLogsSince = format(addDays(new Date(), -7), 'yyyy-MM-dd')

    const v2 = await fetchHabitsV2Enabled()
    setHabitsV2Enabled(v2)

    const [{ statuses: habitStatuses, logs: habitLogs }, todosRes, tomorrowTodosRes, eventsRes, notificationsRes, friendsRes] = await Promise.all([
      loadHabitStatuses(v2, habitLogsSince),
      supabase.from('todos').select('*').eq('completed', false).or(`due_date.eq.${t},due_date.is.null`).order('created_at'),
      supabase.from('todos').select('*').eq('completed', false).eq('due_date', tomorrow()).order('created_at'),
      supabase.from('events').select('*').gte('event_date', t).lte('event_date', in7).order('event_date').order('event_time'),
      supabase.from('notifications').select('*').eq('read', false).order('created_at', { ascending: false }),
      supabase.from('friends').select('*').order('name'),
    ])

    setHabits(habitStatuses)
    setRecentHabitLogs(habitLogs)
    setTodos(todosRes.data ?? [])
    setTomorrowTodos(tomorrowTodosRes.data ?? [])
    setEvents(eventsRes.data ?? [])
    setNotifications(notificationsRes.data ?? [])
    setFriends(friendsRes.data ?? [])
    setLoading(false)
  }

  useEffect(() => {
    loadShoppingSubtitle()
    loadClimbingSubtitle()
    loadClimbLogPending()
    loadLocalData().then(() => {
      refreshGoogleCalendarEvents().then(() => {
        loadLocalData()
        loadClimbingSubtitle()
        // The sync is what records that a session ended, so look again once it has run.
        loadClimbLogPending()
      })
    })
    getShowFocusSection().then(setShowFocusSection)
    getDisplayName().then(setName, () => setName(null))
    supabase.auth.getUser().then(({ data: { user } }) => setUser(user))
  }, [])

  async function toggleHabit(habit: HabitStatus) {
    const habitLogs = recentHabitLogs.filter(l => l.habit_id === habit.id)
    await toggleHabitCompletion(habit, habitLogs, habitsV2Enabled)
    const habitLogsSince = format(addDays(new Date(), -7), 'yyyy-MM-dd')
    const { statuses, logs } = await loadHabitStatuses(habitsV2Enabled, habitLogsSince)
    setRecentHabitLogs(logs)
    setHabits(statuses)
  }

  async function dismissNotification(id: string) {
    await supabase.from('notifications').update({ read: true }).eq('id', id)
    setNotifications(prev => prev.filter(n => n.id !== id))
  }

  async function completeTodo(id: string) {
    const todo = todos.find(t => t.id === id) ?? tomorrowTodos.find(t => t.id === id)
    if (!todo) return
    if (todo.source === 'google') {
      await toggleGoogleTask(todo)
    } else if (todo.due_date && todo.recurrence_interval && todo.recurrence_unit) {
      const nextDue = advanceRecurrence(todo.due_date, todo.recurrence_interval, todo.recurrence_unit)
      const nextRemindAt = todo.remind_at && todo.due_time ? new Date(`${nextDue}T${todo.due_time}`).toISOString() : null
      await supabase.from('todos').update({ due_date: nextDue, remind_at: nextRemindAt, notified_at: null }).eq('id', id)
      logFriendInteractionsForCompletedTask(id)
    } else {
      await supabase.from('todos').update({ completed: true, completed_at: new Date().toISOString() }).eq('id', id)
      logFriendInteractionsForCompletedTask(id)
    }
    setTodos(prev => prev.filter(t => t.id !== id))
    setTomorrowTodos(prev => prev.filter(t => t.id !== id))
  }

  async function postponeTodo(id: string, target: Date | 'tomorrow') {
    const todo = todos.find(t => t.id === id)
    if (!todo) return

    let nextDueDate: string
    let nextDueTime: string | null
    if (target === 'tomorrow') {
      await postponeToTomorrow(todo)
      nextDueDate = tomorrow()
      nextDueTime = todo.due_time
    } else {
      await postponeToDateTime(todo, target)
      nextDueDate = format(target, 'yyyy-MM-dd')
      nextDueTime = format(target, 'HH:mm:ss')
    }

    // Postponing within today (e.g. "in 1 hour") should keep the task
    // visible in the Today section, just no longer flagged as overdue —
    // only drop it once it's actually due on a future day.
    if (nextDueDate === today()) {
      setTodos(prev => prev.map(t => (t.id === id ? { ...t, due_date: nextDueDate, due_time: nextDueTime } : t)))
    } else {
      setTodos(prev => prev.filter(t => t.id !== id))
    }
  }

  const sortedEvents = [...events].sort((a, b) => {
    const dateCompare = a.event_date.localeCompare(b.event_date)
    if (dateCompare !== 0) return dateCompare
    return (a.event_time ?? '99:99:99').localeCompare(b.event_time ?? '99:99:99')
  })

  const t = today()
  const dueHabits = habits.filter(h => h.is_due_today)
  const toTodayEvent = (event: CalendarEvent): TodayEvent => ({
    id: event.id,
    title: event.title,
    time: event.event_time,
    endTime: event.event_end_time,
    endDate: event.event_end_date,
    location: event.location,
    room: event.room,
    source: event.source,
  })
  const todayEvents = sortedEvents.filter(event => event.event_date === t).map(toTodayEvent)
  const tomorrowEvents = sortedEvents.filter(event => event.event_date === tomorrow()).map(toTodayEvent)

  return (
    <div className="p-4 max-w-2xl mx-auto space-y-5">
      {/* The greeting gets the full width; the date and the two quick adds share the row below it.
          Side by side with the greeting there is no room for two buttons on a phone: it wrapped. */}
      <div className="pt-2">
        <h1 className={cn('text-2xl font-bold transition-opacity', displayName === undefined && 'opacity-0')}>
          {greetingText(displayName, new Date().getHours())}
        </h1>
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted-foreground text-sm">{format(new Date(), 'EEEE, MMMM d')}</p>
          {/* Told apart by what they make: a calendar for an event, a round checkmark for a task */}
          <div className="flex shrink-0 items-center gap-2">
            <Button
              size="icon"
              className="rounded-full shadow-xl"
              aria-label="Add event"
              title="Add event"
              onClick={() => { setNotice(null); setShowAddEvent(true) }}
            >
              <CalendarPlus className="h-5 w-5" />
            </Button>
            <Button
              size="icon"
              className="rounded-full shadow-xl"
              aria-label="Add task"
              title="Add task"
              onClick={() => setShowAddTask(true)}
            >
              <CircleCheckPlus className="h-5 w-5" />
            </Button>
          </div>
        </div>
      </div>

      {notice && <SavedNoticeBar notice={notice} onUndo={undoEvent} onDismiss={() => setNotice(null)} />}

      {/* Notifications */}
      {!loading && notifications.length > 0 && (
        <div className="space-y-2">
          {notifications.map(n => (
            <div
              key={n.id}
              onClick={n.type === 'friend_reminder' ? () => navigate('/friends') : undefined}
              className={cn(
                'flex items-start gap-3 p-3.5 rounded-xl border bg-primary/5 border-primary/30',
                n.type === 'friend_reminder' && 'cursor-pointer hover:bg-primary/10 transition-colors',
              )}
            >
              <Bell className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">{n.title}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{n.message}</p>
              </div>
              <button
                onClick={e => { e.stopPropagation(); dismissNotification(n.id) }}
                className="p-1 rounded-lg hover:bg-accent text-muted-foreground shrink-0"
                title="Dismiss"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Quick links: each shows live status and has a "+" for its quick-add drawer (also opened by long press) */}
      <div className="grid grid-cols-2 gap-3">
        <QuickLinkCard
          to="/shopping"
          label="Shopping"
          icon={ShoppingCart}
          iconClassName="bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
          subtitle={shoppingSubtitle}
          onQuickAdd={() => setShowAddItem(true)}
          quickAddLabel="Add shopping item"
          longPressHint="Long press to add an item"
        />
        <QuickLinkCard
          to="/climbing"
          label="Climbing"
          icon={Mountain}
          iconClassName="bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-400"
          subtitle={climbingSubtitle}
          glow={climbLogPending}
          onQuickAdd={() => setShowLogSession(true)}
          quickAddLabel="Log climbing session"
          longPressHint="Long press to log a session"
        />
      </div>

      {/* Today: habits, tasks due today, today's events, and weather */}
      {!loading && (
        <TodaySection
          habits={dueHabits}
          totalHabitsCount={habits.length}
          onToggleHabit={toggleHabit}
          todos={todos}
          onCompleteTodo={completeTodo}
          onPostponeTodo={postponeTodo}
          events={todayEvents}
          tomorrowTodos={tomorrowTodos}
          tomorrowEvents={tomorrowEvents}
        />
      )}

      {/* Workout: full until one is logged today, then a compact row */}
      {!loading && <WorkoutWidget />}

      {/* Currently reading: only rendered while a book is set on the Reading page */}
      {!loading && <CurrentlyReadingWidget />}

      {/* Focus */}
      {!loading && showFocusSection && <FocusSection />}

      {loading && (
        <div className="flex justify-center pt-6">
          <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {!loading && habits.length === 0 && todos.length === 0 && events.length === 0 && (
        <div className="text-center py-16 text-muted-foreground">
          <div className="text-5xl mb-4">🌅</div>
          <p className="font-semibold text-lg text-foreground">Welcome!</p>
          <p className="text-sm mt-1">Start by adding habits and tasks.</p>
        </div>
      )}

      {user && (
        <ShoppingItemDrawer
          open={showAddItem}
          onClose={() => setShowAddItem(false)}
          onSave={loadShoppingSubtitle}
          userId={user.id}
        />
      )}
      {user && (
        <QuickLogSessionDrawer
          open={showLogSession}
          onClose={() => setShowLogSession(false)}
          onSaved={() => { setShowLogSession(false); loadClimbLogPending() }}
          userId={user.id}
        />
      )}
      {user && showAddEvent && (
        <QuickAddEvent
          user={user}
          onClose={() => setShowAddEvent(false)}
          onSaved={result => { setShowAddEvent(false); showSaved(result, true); loadLocalData() }}
        />
      )}
      {user && showAddTask && (
        <TaskDrawer
          open={showAddTask}
          onClose={() => setShowAddTask(false)}
          onSave={loadLocalData}
          userId={user.id}
          friends={friends}
          linkedFriendIds={[]}
        />
      )}
    </div>
  )
}

function Section({ title, badge, badgeClass, children }: {
  title: string; badge?: string; badgeClass?: string; children: React.ReactNode
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">{title}</h2>
        {badge && <span className={`text-xs font-medium ${badgeClass ?? 'text-muted-foreground'}`}>{badge}</span>}
      </div>
      {children}
    </div>
  )
}

