import { useEffect, useState } from 'react'
import { Bell, CalendarPlus, X } from 'lucide-react'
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
import ShoppingCard from '../features/shopping/ShoppingCard'
import ClimbingCard from '../features/climbing/ClimbingCard'
import { useModules } from '../features/modules/useModules'
import { featureOn, moduleOn } from '../features/modules/moduleStore'
import { isNotificationVisible, visibleSlots, withoutGoogleItems, type CardId } from '../lib/modules'
import TaskDrawer from '../features/todos/TaskDrawer'
import { useMoveTargets } from '../features/todos/moveTodo'
import QuickAddEvent from '../features/calendar/QuickAddEvent'
import { SavedNoticeBar, useSavedNotice } from '../features/calendar/SavedNotice'
import PendingInvitesBanner, { waitingInvites, type PendingInvite } from '../features/calendar/PendingInvitesBanner'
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
  // Bumped when the calendar sync has run, so the cards that depend on its result look again.
  const [syncVersion, setSyncVersion] = useState(0)
  const [showAddTask, setShowAddTask] = useState(false)
  const [showAddEvent, setShowAddEvent] = useState(false)
  const [friends, setFriends] = useState<Friend[]>([])
  const [invites, setInvites] = useState<PendingInvite[]>([])

  const navigate = useNavigate()
  const { ready, config, slots } = useModules()
  const moveTargets = useMoveTargets(user?.id ?? null, ready && featureOn('tasks.moveToFamily'))
  // After adding an event: said here, because the event may well be on a day this page does not show.
  const { notice, setNotice, showSaved, undo: undoEvent } = useSavedNotice(() => { loadLocalData() })

  async function loadLocalData() {
    const t = today()
    const in7 = format(addDays(new Date(), 7), 'yyyy-MM-dd')
    // A week back is enough lookback to know which "due" period any habit
    // (even 1x/week) currently sits in — see isHabitDueToday in utils.ts.
    const habitLogsSince = format(addDays(new Date(), -7), 'yyyy-MM-dd')

    // What a switched-off module or feature would show isn't loaded at all.
    const habitsOn = moduleOn('habits')
    const v2 = habitsOn ? await fetchHabitsV2Enabled() : false
    setHabitsV2Enabled(v2)

    const [{ statuses: habitStatuses, logs: habitLogs }, todosRes, tomorrowTodosRes, eventsRes, notificationsRes, friendsRes, invitesRes] = await Promise.all([
      habitsOn ? loadHabitStatuses(v2, habitLogsSince) : Promise.resolve({ statuses: [], logs: [] }),
      supabase.from('todos').select('*').eq('completed', false).or(`due_date.eq.${t},due_date.is.null`).order('created_at'),
      supabase.from('todos').select('*').eq('completed', false).eq('due_date', tomorrow()).order('created_at'),
      supabase.from('events').select('*').gte('event_date', t).lte('event_date', in7).order('event_date').order('event_time'),
      supabase.from('notifications').select('*').eq('read', false).order('created_at', { ascending: false }),
      // Only the task drawer's friend picker uses them.
      featureOn('tasks.friendLinks') ? supabase.from('friends').select('*').order('name') : Promise.resolve({ data: [] as Friend[] }),
      // Invites nobody has answered yet. Not loaded while the feature is off; a missing table (migration not applied) means none.
      featureOn('calendar.invites')
        ? supabase.from('calendar_invites').select('id, title, event_date, event_time, response_status').is('dismissed_at', null).gte('event_date', t)
          .order('event_date').order('event_time').then(r => waitingInvites(r.data ?? []) as PendingInvite[], () => [] as PendingInvite[])
        : Promise.resolve([] as PendingInvite[]),
    ])

    const googleTasks = featureOn('tasks.googleSync')
    setHabits(habitStatuses)
    setRecentHabitLogs(habitLogs)
    setTodos(withoutGoogleItems(todosRes.data ?? [], googleTasks))
    setTomorrowTodos(withoutGoogleItems(tomorrowTodosRes.data ?? [], googleTasks))
    setEvents(withoutGoogleItems(eventsRes.data ?? [], featureOn('calendar.googleSync')))
    setNotifications(notificationsRes.data ?? [])
    setFriends(friendsRes.data ?? [])
    setInvites(invitesRes)
    setLoading(false)
  }

  // Waits for the stored module settings, so nothing that is switched off is loaded just to be thrown away.
  useEffect(() => {
    if (!ready) return
    loadLocalData().then(() => {
      if (!featureOn('calendar.googleSync')) return
      refreshGoogleCalendarEvents().then(() => {
        loadLocalData()
        // The sync is what finds the next climbing session and records that one ended.
        setSyncVersion(v => v + 1)
      })
    })
    getShowFocusSection().then(setShowFocusSection)
    getDisplayName().then(setName, () => setName(null))
    supabase.auth.getUser().then(({ data: { user } }) => setUser(user))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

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

  const visibleNotifications = notifications.filter(n => isNotificationVisible(config, n.type))
  // No cards until the stored settings are known, so a card that is switched off never flashes on first open.
  const shown = ready ? visibleSlots(config, slots) : []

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

  const quickLinks = shown.filter(s => s.slot.size === 'small' && s.card).map(s => s.card as CardId)
  const widgets = shown.filter(s => s.slot.size === 'large' && s.card).map(s => s.card as CardId)

  function renderCard(card: CardId) {
    switch (card) {
      case 'shoppingLink':
        return <ShoppingCard key={card} userId={user?.id ?? null} />
      case 'climbingLink':
        return <ClimbingCard key={card} userId={user?.id ?? null} refreshKey={syncVersion} />
      case 'todayCard':
        // Today: habits, tasks due today, today's events, and weather
        return !loading && (
          <TodaySection
            key={card}
            habits={dueHabits}
            totalHabitsCount={habits.length}
            onToggleHabit={toggleHabit}
            todos={todos}
            onCompleteTodo={completeTodo}
            onPostponeTodo={postponeTodo}
            moveTargets={moveTargets}
            onTodoMoved={id => {
              setTodos(prev => prev.filter(t => t.id !== id))
              setTomorrowTodos(prev => prev.filter(t => t.id !== id))
            }}
            events={todayEvents}
            tomorrowTodos={tomorrowTodos}
            tomorrowEvents={tomorrowEvents}
          />
        )
      // Workout: full until one is logged today, then a compact row
      case 'workout':
        return !loading && <WorkoutWidget key={card} />
      // Currently reading: only rendered while a book is set on the Reading page
      case 'reading':
        return !loading && <CurrentlyReadingWidget key={card} />
      case 'focus':
        return !loading && showFocusSection && <FocusSection key={card} />
    }
  }

  return (
    <div className="p-4 max-w-2xl mx-auto space-y-5">
      <div className="pt-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className={cn('text-xl font-bold transition-opacity', displayName === undefined && 'opacity-0')}>
            {greetingText(displayName, new Date().getHours())}
          </h1>
          <p className="text-muted-foreground text-sm">{format(new Date(), 'EEEE, MMMM d')}</p>
        </div>
        {/* Two quick adds, told apart by what they make: a calendar for an event, a round checkmark for a
            task. Small, so both fit beside the greeting on a phone; -mt-1 centres them on its first line. */}
        <div className="-mt-1 flex shrink-0 items-center gap-2">
          <Button
            size="icon"
            className="h-9 w-9 rounded-full shadow-xl"
            aria-label="Add event"
            title="Add event"
            onClick={() => { setNotice(null); setShowAddEvent(true) }}
          >
            <CalendarPlus className="h-[18px] w-[18px]" />
          </Button>
          <Button
            size="icon"
            className="h-9 w-9 rounded-full shadow-xl"
            aria-label="Add task"
            title="Add task"
            onClick={() => setShowAddTask(true)}
          >
            <CircleCheckPlus className="h-[18px] w-[18px]" />
          </Button>
        </div>
      </div>

      {notice && <SavedNoticeBar notice={notice} onUndo={undoEvent} onDismiss={() => setNotice(null)} />}

      {/* Notifications */}
      {!loading && visibleNotifications.length > 0 && (
        <div className="space-y-2">
          {visibleNotifications.map(n => (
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

      {!loading && <PendingInvitesBanner invites={invites} />}

      {/* The cards the user chose for each slot, in slot order. Quick links are small and sit two to a row. */}
      {quickLinks.length > 0 && <div className="grid grid-cols-2 gap-3">{quickLinks.map(renderCard)}</div>}
      {widgets.map(renderCard)}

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

