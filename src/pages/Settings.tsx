import { useEffect, useRef } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigationType, type NavigationType } from 'react-router-dom'
import { cn } from '../utils'
import { SETTINGS_ROOT, settingsRoutePath, slideDirection, type SlideDirection } from '../lib/settingsNav'
import RootPage from '../features/settings/pages/RootPage'
import AccountsPage from '../features/settings/pages/AccountsPage'
import NotificationsPage from '../features/settings/pages/NotificationsPage'
import SecurityPage from '../features/settings/pages/SecurityPage'
import PageLockPage from '../features/settings/pages/PageLockPage'
import SiriShortcutsPage from '../features/settings/pages/SiriShortcutsPage'
import ModulesPage from '../features/settings/pages/ModulesPage'
import ModuleDetailPage from '../features/settings/pages/ModuleDetailPage'
import HomeScreenPage from '../features/settings/pages/HomeScreenPage'
import AppearancePage from '../features/settings/pages/AppearancePage'
import FocusPage from '../features/settings/pages/FocusPage'
import TodayCardPage from '../features/settings/pages/TodayCardPage'
import BottomBarPage from '../features/settings/pages/BottomBarPage'
import MorePagePage from '../features/settings/pages/MorePagePage'

/**
 * Which way the page that just opened should slide in. Stays the same across
 * re-renders of the same page (so the animation isn't restarted), and is null
 * for the first page shown: opening Settings itself isn't animated.
 */
function useSlideDirection(pathname: string, navigationType: NavigationType): SlideDirection | null {
  const state = useRef<{ pathname: string; direction: SlideDirection | null }>({ pathname, direction: null })
  if (state.current.pathname !== pathname) {
    // Browser back/forward (and the iOS edge-swipe) already animate natively; sliding the page in again
    // on top of that is the "double animation" jump. Only animate navigation made inside the app.
    const direction = navigationType === 'POP' ? null : slideDirection(state.current.pathname, pathname)
    state.current = { pathname, direction }
  }
  return state.current.direction
}

// Settings is a stack of pages, like the iPhone app: the root lists the
// categories and each one opens a page of its own. The tree is in lib/settingsNav.ts.
export default function Settings() {
  const { pathname } = useLocation()
  const direction = useSlideDirection(pathname, useNavigationType())
  const ref = useRef<HTMLDivElement>(null)

  // The app scrolls inside <main>; a newly opened page starts at the top.
  useEffect(() => {
    ref.current?.closest('main')?.scrollTo({ top: 0 })
  }, [pathname])

  return (
    // The sliding page starts off-screen to the side; clip it so it doesn't add a horizontal scrollbar.
    <div className="overflow-x-clip">
      <div
        ref={ref}
        key={pathname}
        className={cn(
          'p-4 max-w-2xl mx-auto',
          direction === 'push' && 'animate-settings-push motion-reduce:animate-none',
          direction === 'pop' && 'animate-settings-pop motion-reduce:animate-none',
        )}
      >
        <Routes>
          <Route index element={<RootPage />} />
          <Route path={settingsRoutePath('accounts')} element={<AccountsPage />} />
          <Route path={settingsRoutePath('notifications')} element={<NotificationsPage />} />
          <Route path={settingsRoutePath('security')} element={<SecurityPage />} />
          <Route path={settingsRoutePath('pageLock')} element={<PageLockPage />} />
          <Route path={settingsRoutePath('siriShortcuts')} element={<SiriShortcutsPage />} />
          <Route path={settingsRoutePath('modules')} element={<ModulesPage />} />
          <Route path={`${settingsRoutePath('modules')}/:moduleId`} element={<ModuleDetailPage />} />
          <Route path={settingsRoutePath('appearance')} element={<AppearancePage />} />
          <Route path={settingsRoutePath('homeScreen')} element={<HomeScreenPage />} />
          <Route path={settingsRoutePath('focus')} element={<FocusPage />} />
          <Route path={settingsRoutePath('todayCard')} element={<TodayCardPage />} />
          <Route path={settingsRoutePath('bottomBar')} element={<BottomBarPage />} />
          <Route path={settingsRoutePath('morePage')} element={<MorePagePage />} />
          <Route path="*" element={<Navigate to={SETTINGS_ROOT.path} replace />} />
        </Routes>
      </div>
    </div>
  )
}
