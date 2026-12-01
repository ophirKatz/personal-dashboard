import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, MapPin, Pencil, Share2, Trash2 } from 'lucide-react'
import { supabase } from '../../supabase'
import type { ClimbingSession, ClimbingAttempt } from '../../supabase'
import { formatDate } from '../../utils'
import { haptic } from '../../lib/haptics'
import EditSessionDrawer from './EditSessionDrawer'
import { RouteColorDot } from './RouteColorPicker'
import { shareSessionToWhatsApp } from './shareSession'
import { CLIMB_RESULT_BADGE, CLIMB_RESULT_LABEL } from './climbResult'

type SessionWithAttempts = ClimbingSession & { attempts: ClimbingAttempt[] }

export default function SessionHistory() {
  const [sessions, setSessions] = useState<SessionWithAttempts[]>([])
  // section id -> label, for the sessions that have one
  const [sectionLabels, setSectionLabels] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [editingSession, setEditingSession] = useState<SessionWithAttempts | null>(null)

  async function load() {
    const { data: sessionsData } = await supabase
      .from('climbing_sessions')
      .select('*')
      .order('session_date', { ascending: false })
      .limit(50)

    if (!sessionsData?.length) { setSessions([]); setLoading(false); return }

    const { data: attemptsData } = await supabase
      .from('climbing_attempts')
      .select('*')
      .in('session_id', sessionsData.map(s => s.id))

    // A failed read just leaves the sessions without a section label.
    const { data: sectionsData } = await supabase.from('climbing_sections').select('id, label')
    setSectionLabels(Object.fromEntries((sectionsData ?? []).map((s: { id: string; label: string }) => [s.id, s.label])))

    setSessions(sessionsData.map(s => ({
      ...s,
      attempts: (attemptsData ?? []).filter(a => a.session_id === s.id),
    })))
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  function toggleExpand(id: string) {
    setExpanded(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  async function deleteSession(session: SessionWithAttempts) {
    if (!confirm('Delete this session and all its attempts?')) return
    haptic('warning')
    await supabase.from('climbing_sessions').delete().eq('id', session.id)
    load()
  }

  if (loading) return <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>

  if (!sessions.length) return (
    <div className="text-center py-12 text-muted-foreground">
      <div className="text-4xl mb-3">🧗</div>
      <p className="font-medium">No sessions yet</p>
    </div>
  )

  return (
    <div className="space-y-3">
      {sessions.map(session => {
        const sends = session.attempts.filter(a => a.result === 'sent')
        const projects = session.attempts.filter(a => a.result === 'project')
        const completedProjects = session.attempts.filter(a => a.result === 'completed_project')
        const isOpen = expanded.has(session.id)
        const sectionLabel = session.section_id ? sectionLabels[session.section_id] : undefined

        const sendsByGrade = sends.reduce<Record<string, number>>((acc, a) => {
          acc[a.grade] = (acc[a.grade] ?? 0) + 1
          return acc
        }, {})

        return (
          <div key={session.id} className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="w-full flex items-center gap-3 p-4">
              <button
                className="flex-1 text-left"
                onClick={() => toggleExpand(session.id)}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium">{formatDate(session.session_date)}</span>
                  {sectionLabel && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                      <MapPin className="h-3 w-3" />
                      {sectionLabel}
                    </span>
                  )}
                </div>
                <div className="text-sm text-muted-foreground mt-0.5">
                  {session.attempts.length} attempts · {sends.length} sent · {projects.length} project
                  {completedProjects.length > 0 && ` · ${completedProjects.length} completed`}
                </div>
                {sends.length > 0 && (
                  <div className="flex gap-1.5 mt-2 flex-wrap">
                    {Object.entries(sendsByGrade).map(([grade, count]) => (
                      <span key={grade} className="text-xs bg-green-100 dark:bg-green-500/15 text-green-700 dark:text-green-300 px-2 py-0.5 rounded-full font-medium">
                        {grade} ×{count}
                      </span>
                    ))}
                  </div>
                )}
                {session.notes && <p className="text-xs text-muted-foreground mt-1 italic">"{session.notes}"</p>}
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => { haptic('selection'); shareSessionToWhatsApp(session) }}
                  className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground"
                  aria-label="Share to WhatsApp"
                >
                  <Share2 className="h-4 w-4" />
                </button>
                <button onClick={() => setEditingSession(session)} className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground">
                  <Pencil className="h-4 w-4" />
                </button>
                <button onClick={() => deleteSession(session)} className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-destructive">
                  <Trash2 className="h-4 w-4" />
                </button>
                <button onClick={() => toggleExpand(session.id)} className="p-1.5 text-muted-foreground">
                  {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
              </div>
            </div>
            {isOpen && (
              <div className="border-t border-border px-4 pb-4 pt-3 space-y-1.5">
                {session.attempts.map(a => (
                  <div key={a.id} className="flex items-center gap-3 text-sm">
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${CLIMB_RESULT_BADGE[a.result]}`}>
                      {CLIMB_RESULT_LABEL[a.result]}
                    </span>
                    <span>{a.grade}</span>
                    <RouteColorDot color={a.color} />
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })}

      {editingSession && (
        <EditSessionDrawer
          open
          onClose={() => setEditingSession(null)}
          onSaved={load}
          session={editingSession}
        />
      )}
    </div>
  )
}
