import { useEffect, useState } from 'react'
import { Plus, Link2 } from 'lucide-react'
import { supabase } from '../supabase'
import type { Todo, Friend, TodoFriend } from '../supabase'
import type { User } from '@supabase/supabase-js'
import TodoItem from '../features/todos/TodoItem'
import TaskDrawer from '../features/todos/TaskDrawer'
import GoogleTaskItem from '../features/todos/GoogleTaskItem'
import { refreshGoogleTasks, deleteGoogleTask } from '../features/todos/googleTasks'
import { connectGoogle, isGoogleConnected } from '../lib/googleAuth'
import { Fab } from '../components/ui/fab'
import { today } from '../utils'
import { useModules } from '../features/modules/useModules'
import { withoutGoogleItems } from '../lib/modules'
import { useMoveTargets } from '../features/todos/moveTodo'

type Filter = 'overdue' | 'today' | 'upcoming' | 'all' | 'completed'

function dueSortKey(todo: Todo): string {
  if (!todo.due_date) return '9999-12-31T23:59'
  return `${todo.due_date}T${todo.due_time ?? '23:59'}`
}

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'today', label: 'Today' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'all', label: 'All' },
  { key: 'completed', label: 'Done' },
]

export default function Todos() {
  const { ready, featureOn } = useModules()
  const googleTasksOn = featureOn('tasks.googleSync')
  const friendLinksOn = featureOn('tasks.friendLinks')
  const [user, setUser] = useState<User | null>(null)
  const moveTargets = useMoveTargets(user?.id ?? null, ready && featureOn('tasks.moveToFamily'))
  const [todos, setTodos] = useState<Todo[]>([])
  const [friends, setFriends] = useState<Friend[]>([])
  const [todoFriends, setTodoFriends] = useState<TodoFriend[]>([])
  const [googleConnected, setGoogleConnected] = useState(true)
  const [filter, setFilter] = useState<Filter>('upcoming')
  const [showForm, setShowForm] = useState(false)
  const [editingTodo, setEditingTodo] = useState<Todo | undefined>()
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setUser(user))
  }, [])

  async function load() {
    const [todosRes, friendsRes, todoFriendsRes, connected] = await Promise.all([
      supabase.from('todos').select('*').order('created_at', { ascending: false }),
      friendLinksOn ? supabase.from('friends').select('*').order('name') : Promise.resolve({ data: [] as Friend[] }),
      friendLinksOn ? supabase.from('todo_friends').select('*') : Promise.resolve({ data: [] as TodoFriend[] }),
      // Not asking: with Google Tasks off there is nothing to offer to connect.
      googleTasksOn ? isGoogleConnected() : Promise.resolve(true),
    ])
    setTodos(withoutGoogleItems(todosRes.data ?? [], googleTasksOn))
    setFriends(friendsRes.data ?? [])
    setTodoFriends(todoFriendsRes.data ?? [])
    setGoogleConnected(connected)
    setLoading(false)
  }

  function friendsForTodo(todoId: string): Friend[] {
    const ids = new Set(todoFriends.filter(tf => tf.todo_id === todoId).map(tf => tf.friend_id))
    return friends.filter(f => ids.has(f.id))
  }

  // Waits for the stored module settings, so what is switched off is never loaded.
  useEffect(() => {
    if (!ready) return
    load().then(() => {
      if (googleTasksOn) refreshGoogleTasks().then(load)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  async function deleteTodo(todo: Todo) {
    if (todo.source === 'google') {
      await deleteGoogleTask(todo)
    } else {
      await supabase.from('todos').delete().eq('id', todo.id)
    }
    load()
  }

  const t = today()

  const filtered = todos.filter(todo => {
    if (filter === 'completed') return todo.completed
    if (todo.completed) return false
    const due = todo.due_date
    if (filter === 'overdue') return due && due < t
    if (filter === 'today') return !due || due === t
    if (filter === 'upcoming') return due && due > t
    return true
  }).sort((a, b) => dueSortKey(a).localeCompare(dueSortKey(b)))

  return (
    <div className="p-4 max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">Tasks</h1>

      {/* Filter tabs */}
      <div className="flex gap-1 bg-muted p-1 rounded-xl mb-5 overflow-x-auto">
        {FILTERS.map(f => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`flex-1 px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
              filter === f.key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {!loading && !googleConnected && (
        <button
          onClick={connectGoogle}
          className="w-full flex items-center justify-center gap-2 mb-5 p-3 rounded-xl border border-dashed border-border text-sm font-medium text-muted-foreground hover:bg-accent transition-colors"
        >
          <Link2 className="h-4 w-4" />
          Connect Google Tasks
        </button>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <div className="text-4xl mb-3">✅</div>
          <p className="font-medium">No tasks here</p>
          <p className="text-sm mt-1">{filter === 'completed' ? 'Complete some tasks first' : 'Tap + to add a task'}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(todo => todo.source === 'local' ? (
            <TodoItem
              key={todo.id}
              todo={todo}
              linkedFriends={friendsForTodo(todo.id)}
              moveTargets={moveTargets}
              onEdit={() => { setEditingTodo(todo); setShowForm(true) }}
              onDelete={() => deleteTodo(todo)}
              onChange={load}
            />
          ) : (
            <GoogleTaskItem
              key={todo.id}
              task={todo}
              linkedFriends={friendsForTodo(todo.id)}
              onEdit={() => { setEditingTodo(todo); setShowForm(true) }}
              onDelete={() => deleteTodo(todo)}
              onChange={load}
            />
          ))}
        </div>
      )}

      {user && (
        <Fab onClick={() => { setEditingTodo(undefined); setShowForm(true) }} aria-label="Add task">
          <Plus className="h-6 w-6" />
        </Fab>
      )}

      {user && showForm && (
        <TaskDrawer
          open={showForm}
          onClose={() => setShowForm(false)}
          onSave={load}
          todo={editingTodo}
          userId={user.id}
          friends={friends}
          linkedFriendIds={editingTodo ? friendsForTodo(editingTodo.id).map(f => f.id) : []}
        />
      )}
    </div>
  )
}
