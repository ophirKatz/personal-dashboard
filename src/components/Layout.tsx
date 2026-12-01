import { Outlet, NavLink, useNavigate } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { Home, MoreHorizontal, X, LogOut, Settings, Mountain, Info } from 'lucide-react'
import { supabase } from '../supabase'
import { cn } from '../utils'
import { NAV_ITEMS, resolveMoreSections, DEFAULT_BOTTOM_NAV_ITEMS, BOTTOM_NAV_ITEMS_CHANGED_EVENT, MORE_SECTIONS_CHANGED_EVENT, type MoreSection, type NavItemKey } from '../lib/navItems'
import { getBottomNavItems, getMoreSections } from '../lib/userSettings'
import { useEnabledNavKeys } from '../features/modules/useModules'

const settingsNav = { to: '/settings', icon: Settings, label: 'Settings' }
const linksNav = { to: '/about', icon: Info, label: 'Links' }

export default function Layout() {
  const [morePanel, setMorePanel] = useState<'closed' | 'open' | 'closing'>('closed')
  const [bottomNavKeys, setBottomNavKeys] = useState<NavItemKey[]>(DEFAULT_BOTTOM_NAV_ITEMS)
  const [storedMoreSections, setStoredMoreSections] = useState<MoreSection[] | null>(null)
  const navigate = useNavigate()
  const tabBarRef = useRef<HTMLElement>(null)
  // Pages whose module is switched off are left out everywhere, including a bottom bar slot the user chose
  // (the choice is kept, so the page returns to it when the module is switched back on).
  const enabledKeys = useEnabledNavKeys()

  useEffect(() => {
    getBottomNavItems().then(setBottomNavKeys)
    getMoreSections().then(setStoredMoreSections)
    function handleChange(e: Event) {
      setBottomNavKeys((e as CustomEvent<NavItemKey[]>).detail)
    }
    function handleSectionsChange(e: Event) {
      setStoredMoreSections((e as CustomEvent<MoreSection[] | null>).detail)
    }
    window.addEventListener(BOTTOM_NAV_ITEMS_CHANGED_EVENT, handleChange)
    window.addEventListener(MORE_SECTIONS_CHANGED_EVENT, handleSectionsChange)
    return () => {
      window.removeEventListener(BOTTOM_NAV_ITEMS_CHANGED_EVENT, handleChange)
      window.removeEventListener(MORE_SECTIONS_CHANGED_EVENT, handleSectionsChange)
    }
  }, [])

  const primaryNav = [
    { to: '/', icon: Home, label: 'Home' },
    ...bottomNavKeys.filter(key => enabledKeys.includes(key)).map(key => ({ to: NAV_ITEMS[key].to, icon: NAV_ITEMS[key].icon, label: NAV_ITEMS[key].label })),
  ]
  const moreKeys = enabledKeys.filter(key => !bottomNavKeys.includes(key))
  const toNavItem = (key: NavItemKey) => ({ to: NAV_ITEMS[key].to, icon: NAV_ITEMS[key].icon, label: NAV_ITEMS[key].label })
  const moreFooterNav = [settingsNav, linksNav]
  const moreNav = [...moreKeys.map(toNavItem), ...moreFooterNav]
  const moreSections = resolveMoreSections(storedMoreSections, moreKeys)
    .map(({ id, title, items }) => ({ id, title, items: items.map(toNavItem) }))
    .filter(s => s.items.length > 0)

  function openMore() {
    setMorePanel('open')
  }

  function closeMore() {
    setMorePanel(s => (s === 'open' ? 'closing' : s))
  }

  function handleMoreAnimationEnd() {
    setMorePanel(s => (s === 'closing' ? 'closed' : s))
  }

  // The FAB needs to float above this bar, so publish its real measured
  // height (incl. safe-area inset) as a CSS var instead of hardcoding a
  // pixel guess that drifts out of sync whenever this bar's layout changes.
  useEffect(() => {
    const tabBar = tabBarRef.current
    if (!tabBar) return
    const updateHeight = () => {
      document.documentElement.style.setProperty('--tabbar-height', `${tabBar.offsetHeight}px`)
    }
    updateHeight()
    const observer = new ResizeObserver(updateHeight)
    observer.observe(tabBar)
    return () => observer.disconnect()
  }, [])

  async function handleSignOut() {
    await supabase.auth.signOut()
  }

  return (
    // fixed inset-0 rather than h-dvh: iOS standalone keeps a stale dvh after
    // rotating to landscape, leaving a dead strip and letting the body scroll.
    <div className="fixed inset-0 flex overflow-hidden bg-background">
      {/* Desktop sidebar - also shown on phones in landscape (>=768px wide),
          where it's shorter than its items and sits beside the notch */}
      <aside className="hidden md:flex flex-col w-[calc(13rem+env(safe-area-inset-left))] border-r border-border shrink-0 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] gap-1 overflow-y-auto overscroll-contain">
        <div className="flex items-center gap-2 px-3 py-3 mb-2">
          <Mountain className="h-5 w-5 text-primary" />
          <span className="font-semibold">Dashboard</span>
        </div>
        {[...primaryNav, ...moreNav].map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors',
                isActive
                  ? 'bg-primary text-primary-foreground font-medium'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            {label}
          </NavLink>
        ))}
        <div className="mt-auto">
          <button
            onClick={handleSignOut}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm w-full text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
          >
            <LogOut className="h-4 w-4 text-destructive" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 min-w-0 overflow-y-auto overscroll-contain">
        <div className="pt-safe px-safe md:pl-0 pb-24 md:pb-6">
          <Outlet />
        </div>
      </main>

      {/* Mobile bottom nav */}
      <nav
        ref={tabBarRef}
        className="md:hidden fixed bottom-0 left-0 right-0 bg-background/95 backdrop-blur border-t border-border flex items-center justify-around px-[max(0.25rem,env(safe-area-inset-left))] pt-1 pb-safe z-40"
      >
        {primaryNav.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={closeMore}
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl min-w-[60px] transition-colors',
                isActive ? 'text-primary' : 'text-muted-foreground',
              )
            }
          >
            <Icon className="h-5 w-5" />
            <span className="text-[10px] font-medium">{label}</span>
          </NavLink>
        ))}
        <button
          onClick={morePanel === 'open' ? closeMore : openMore}
          className={cn(
            'flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl min-w-[60px]',
            morePanel === 'open' ? 'text-primary' : 'text-muted-foreground',
          )}
        >
          <MoreHorizontal className="h-5 w-5" />
          <span className="text-[10px] font-medium">More</span>
        </button>
      </nav>

      {/* More drawer overlay */}
      {morePanel !== 'closed' && (
        <div
          className={cn(
            'md:hidden fixed inset-x-0 top-0 bottom-[var(--tabbar-height,0px)] z-30 bg-black/50 duration-200',
            morePanel === 'closing' ? 'animate-out fade-out-0' : 'animate-in fade-in-0',
          )}
          onClick={closeMore}
        >
          <div
            className={cn(
              'absolute inset-0 bg-background flex flex-col px-safe duration-200',
              morePanel === 'closing' ? 'animate-out slide-out-to-bottom' : 'animate-in slide-in-from-bottom',
            )}
            onAnimationEnd={handleMoreAnimationEnd}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 pb-4 pt-[max(1rem,env(safe-area-inset-top))] border-b border-border">
              <span className="font-semibold text-lg">More</span>
              <div className="flex items-center gap-1">
                {moreFooterNav.map(({ to, icon: Icon, label }) => (
                  <button
                    key={to}
                    onClick={() => { navigate(to); closeMore() }}
                    aria-label={label}
                    className="p-2 rounded-lg hover:bg-accent text-muted-foreground"
                  >
                    <Icon className="h-5 w-5" />
                  </button>
                ))}
                <button
                  onClick={handleSignOut}
                  aria-label="Sign out"
                  className="p-2 rounded-lg hover:bg-accent text-muted-foreground"
                >
                  <LogOut className="h-5 w-5 text-destructive" />
                </button>
                <button
                  onClick={closeMore}
                  aria-label="Close"
                  className="p-2 rounded-lg hover:bg-accent"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-6">
              {moreSections.map(({ id, title, items }) => (
                <section key={id}>
                  <h2 className="px-1 mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h2>
                  <div className="grid grid-cols-3 gap-3">
                    {items.map(({ to, icon: Icon, label }) => (
                      <button
                        key={to}
                        onClick={() => { navigate(to); closeMore() }}
                        className="flex flex-col items-center justify-center gap-2 aspect-square rounded-2xl border border-border bg-card hover:bg-accent transition-colors"
                      >
                        <Icon className="h-6 w-6 text-muted-foreground" />
                        <span className="text-sm font-medium">{label}</span>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
