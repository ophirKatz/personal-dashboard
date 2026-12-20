import { Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useEffect, useState, lazy, Suspense } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from './supabase'
import Layout from './components/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Unlock from './pages/Unlock'
import { LockProvider } from './features/lock/LockProvider'
import LockGate from './features/lock/LockGate'
import { checkStockAlerts, checkCurrencyAlerts, checkFriendReminders } from './features/notifications/notifications'
import { syncPushSubscription } from './lib/push'
import { preloadGameProgress } from './features/games/puzzles/progress'
import { LEVEL_COUNTS, type GameKey } from './features/games/puzzles/levelMeta'
import { upsertPrimaryGoogleAccount } from './lib/googleAccounts'
import { inviteTokenFromPath, joinPath, rememberPendingInvite, takePendingInvite } from './features/family/familyInvites'
import ModulesProvider from './features/modules/ModulesProvider'
import ModuleGate from './features/modules/ModuleGate'
import { useModules } from './features/modules/useModules'
import { CONSENT_PATH, authorizationIdFromSearch, consentUrl, rememberPendingAuthorization, takePendingAuthorization } from './features/oauth/consent'
import type { FeatureKey, ModuleId } from './lib/modules'

// Lazy-loaded so their dependencies (recharts, pdfjs/react-pdf, etc.) stay out
// of the bundle needed for the initial Home Screen load.
const Habits = lazy(() => import('./pages/Habits'))
const Todos = lazy(() => import('./pages/Todos'))
const Climbing = lazy(() => import('./pages/Climbing'))
const Shopping = lazy(() => import('./pages/Shopping'))
const Calendar = lazy(() => import('./pages/Calendar'))
const Planner = lazy(() => import('./pages/Planner'))
const Files = lazy(() => import('./pages/Files'))
const Converter = lazy(() => import('./pages/Converter'))
const Stocks = lazy(() => import('./pages/Stocks'))
const Wealth = lazy(() => import('./pages/Wealth'))
const Settings = lazy(() => import('./pages/Settings'))
const About = lazy(() => import('./pages/About'))
const Friends = lazy(() => import('./pages/Friends'))
const Recipes = lazy(() => import('./pages/Recipes'))
const Reading = lazy(() => import('./pages/Reading'))
const RuneScape = lazy(() => import('./pages/RuneScape'))
const QuestGuide = lazy(() => import('./pages/QuestGuide'))
const Archaeology = lazy(() => import('./pages/Archaeology'))
const Pvm = lazy(() => import('./pages/Pvm'))
const PvmBars = lazy(() => import('./pages/PvmBars'))
const RecipeDetail = lazy(() => import('./pages/RecipeDetail'))
const RecipeEditor = lazy(() => import('./pages/RecipeEditor'))
const MealIdeas = lazy(() => import('./pages/MealIdeas'))
const MealDetail = lazy(() => import('./pages/MealDetail'))
const Games = lazy(() => import('./pages/Games'))
const Workout = lazy(() => import('./pages/Workout'))
const DiceRoller = lazy(() => import('./pages/DiceRoller'))
const Petdoku = lazy(() => import('./pages/Petdoku'))
const Pointers = lazy(() => import('./pages/Pointers'))
const MazePaint = lazy(() => import('./pages/MazePaint'))
const PdfTools = lazy(() => import('./pages/PdfTools'))
const SharedMealPicker = lazy(() => import('./pages/SharedMealPicker'))
const Baby = lazy(() => import('./pages/Baby'))
const Family = lazy(() => import('./pages/Family'))
const FamilyJoin = lazy(() => import('./pages/FamilyJoin'))
const OAuthConsent = lazy(() => import('./pages/OAuthConsent'))

function PageFallback() {
  return (
    <div className="flex justify-center pt-20">
      <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  )
}

// The checks that raise in-app notifications. Each belongs to a feature, so it only runs while that feature is
// on, and only once the stored settings are known (so a switched-off feature never gets a first run).
function BackgroundChecks({ userId }: { userId: string }) {
  const { ready, featureOn } = useModules()
  useEffect(() => {
    if (!ready) return
    if (featureOn('stocks.priceAlert')) checkStockAlerts(userId)
    if (featureOn('converter.alerts')) checkCurrencyAlerts(userId)
    if (featureOn('friends.reminders')) checkFriendReminders(userId)
    // Once per sign-in: switching a feature on later doesn't need an immediate check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, userId])
  return null
}

// A page that belongs to a module (and maybe one of its features), shown only while those are on.
/** /baby/join/:token, from invites sent before the Family page: same token, new address. */
function OldInviteLink() {
  const { token = '' } = useParams()
  return <Navigate to={joinPath(token)} replace />
}

function gated(module: ModuleId, element: JSX.Element, feature?: FeatureKey) {
  return <ModuleGate module={module} feature={feature}>{element}</ModuleGate>
}

export default function App() {
  // Public pages live outside the auth gate, so a visitor without a session sees
  // them instead of <Login />, and none of the signed-in effects (alerts, push
  // sync) run for them.
  return (
    <Routes>
      <Route
        path="pick/:token"
        element={<Suspense fallback={<PageFallback />}><SharedMealPicker /></Suspense>}
      />
      <Route path="*" element={<AuthedApp />} />
    </Routes>
  )
}

function AuthedApp() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null)
      // provider_refresh_token is only present right after the OAuth redirect,
      // never on later session reads, so it must be persisted here.
      if (event === 'SIGNED_IN' && session?.provider_refresh_token && session.user?.email) {
        upsertPrimaryGoogleAccount({
          userId: session.user.id,
          email: session.user.email,
          refreshToken: session.provider_refresh_token,
          accessToken: session.provider_token ?? null,
        }).then()
      }
    })
    return () => subscription.unsubscribe()
  }, [])

  // An invite link opened while signed out: remember it across the Google sign-in (which returns
  // to the home page), then carry on to it once signed in.
  useEffect(() => {
    if (user !== null) return
    const token = inviteTokenFromPath(location.pathname)
    if (token) rememberPendingInvite(token)
  }, [user, location.pathname])

  useEffect(() => {
    if (!user) return
    const token = takePendingInvite()
    if (token) navigate(joinPath(token), { replace: true })
  }, [user, navigate])

  // The same for an app (Claude, over MCP) asking for access: the consent page's request id is kept
  // across the sign-in redirect, then the page is reopened.
  useEffect(() => {
    if (user !== null || location.pathname !== CONSENT_PATH) return
    const id = authorizationIdFromSearch(location.search)
    if (id) rememberPendingAuthorization(id)
  }, [user, location.pathname, location.search])

  useEffect(() => {
    if (!user) return
    const id = takePendingAuthorization()
    if (id) navigate(consentUrl(id), { replace: true })
  }, [user, navigate])

  useEffect(() => {
    if (user) syncPushSubscription()
    if (user) preloadGameProgress(Object.keys(LEVEL_COUNTS) as GameKey[])
  }, [user])

  if (user === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!user) return <Login />

  return (
    <ModulesProvider userId={user.id}>
      <BackgroundChecks userId={user.id} />
      <LockProvider>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route element={<Layout />}>
              {/* The code screen sits outside the gate; every other page goes through it. */}
              <Route path="unlock" element={<Unlock />} />
              <Route element={<LockGate />}>
                <Route index element={<Dashboard />} />
                <Route path="habits" element={gated('habits', <Habits />)} />
                <Route path="todos" element={<Todos />} />
                <Route path="climbing" element={gated('climbing', <Climbing />)} />
                <Route path="shopping" element={gated('shopping', <Shopping />)} />
                <Route path="calendar" element={<Calendar />} />
                <Route path="planner" element={gated('calendar', <Planner />, 'calendar.planner')} />
                <Route path="files" element={gated('files', <Files />)} />
                <Route path="converter" element={gated('converter', <Converter />)} />
                <Route path="stocks" element={gated('stocks', <Stocks />)} />
                <Route path="wealth" element={gated('wealth', <Wealth />)} />
                {/* Finance was split into Converter + Stocks; keep old links working. */}
                <Route path="finance" element={<Navigate to="/converter" replace />} />
                <Route path="settings/*" element={<Settings />} />
                <Route path="about" element={<About />} />
                <Route path="friends" element={gated('friends', <Friends />)} />
                <Route path="recipes" element={gated('recipes', <Recipes />)} />
                <Route path="reading" element={gated('reading', <Reading />)} />
                <Route path="runescape" element={gated('runescape', <RuneScape />)} />
                <Route path="runescape/quests/:name" element={gated('runescape', <QuestGuide />, 'runescape.quests')} />
                <Route path="runescape/archaeology" element={gated('runescape', <Archaeology />, 'runescape.archaeology')} />
                <Route path="runescape/pvm" element={gated('runescape', <Pvm />, 'runescape.pvm')} />
                <Route path="runescape/pvm/bars" element={gated('runescape', <PvmBars />, 'runescape.abilityBars')} />
                <Route path="recipes/new" element={gated('recipes', <RecipeEditor />)} />
                <Route path="recipes/:id" element={gated('recipes', <RecipeDetail />)} />
                <Route path="recipes/:id/edit" element={gated('recipes', <RecipeEditor />)} />
                <Route path="meals" element={gated('meals', <MealIdeas />)} />
                <Route path="meals/:id" element={gated('meals', <MealDetail />)} />
                <Route path="workout" element={gated('workout', <Workout />)} />
                <Route path="baby" element={gated('baby', <Baby />)} />
                <Route path="family" element={gated('family', <Family />)} />
                <Route path="family/join/:token" element={gated('family', <FamilyJoin />, 'family.sharing')} />
                {/* Invite links sent before the Family page existed. */}
                <Route path="baby/join/:token" element={<OldInviteLink />} />
                <Route path="games" element={gated('games', <Games />)} />
                <Route path="pdf-tools" element={gated('pdf', <PdfTools />)} />
                <Route path="games/dice" element={gated('games', <DiceRoller />, 'games.dice')} />
                <Route path="games/petdoku" element={gated('games', <Petdoku />, 'games.petdoku')} />
                <Route path="games/petdoku/:level" element={gated('games', <Petdoku />, 'games.petdoku')} />
                <Route path="games/pointers" element={gated('games', <Pointers />, 'games.pointers')} />
                <Route path="games/pointers/:level" element={gated('games', <Pointers />, 'games.pointers')} />
                <Route path="games/maze-paint" element={gated('games', <MazePaint />, 'games.mazePaint')} />
                <Route path="games/maze-paint/:level" element={gated('games', <MazePaint />, 'games.mazePaint')} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Route>
          </Routes>
        </Suspense>
      </LockProvider>
    </ModulesProvider>
  )
}
