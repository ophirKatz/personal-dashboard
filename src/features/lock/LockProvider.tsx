import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import type { NavItemKey } from '../../lib/navItems'
import {
  DEFAULT_LOCKED_PAGES,
  codeScopeFor,
  DEFAULT_LOCK_CODE,
  NO_ATTEMPTS,
  attemptsLeft,
  formatCooldown,
  lockedKeyForPath,
  lockoutRemainingMs,
  pageKeyForPath,
  parseAttemptState,
  registerFailedAttempt,
  shouldRelockAfterHidden,
} from '../../lib/pageLock'
import type { AttemptState, CodeScope } from '../../lib/pageLock'
import { getLockSettings, setFamilyLockCode, setLockCode, setLockedPages } from '../../lib/userSettings'
import type { LockSettings } from '../../lib/userSettings'

const ATTEMPTS_KEY = 'pageLock.attempts'

// The wrong-code counter lives in localStorage so reloading the page doesn't
// hand out a fresh set of guesses.
function loadAttempts(): AttemptState {
  try {
    return parseAttemptState(localStorage.getItem(ATTEMPTS_KEY))
  } catch {
    return NO_ATTEMPTS
  }
}

function storeAttempts(state: AttemptState) {
  try {
    localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(state))
  } catch {
    // storage unavailable: the counter just won't survive a reload
  }
}

export type CodeResult = { ok: true } | { ok: false; message: string }

type LockContextValue = {
  /** 'error' means the lock settings couldn't be read - lockable pages stay closed. */
  status: 'loading' | 'ready' | 'error'
  lockedPages: NavItemKey[]
  usingDefaultCode: boolean
  /** The family whose code protects the family's pages, or null when the person isn't in a family. */
  familyId: string | null
  usingDefaultFamilyCode: boolean
  /** Which code opens a page: the family's (Wealth) or the person's own. */
  scopeFor: (key: NavItemKey) => CodeScope
  /** Epoch ms until which code entry is refused after too many wrong codes; 0 = not locked out. */
  lockedUntil: number
  /** Bumps whenever everything auto-locks (app was in the background), so screens holding an unlocked view can close it. */
  relockCount: number
  /** The locked page this path belongs to if it hasn't been unlocked yet, else null. */
  gatedKeyFor: (pathname: string) => NavItemKey | null
  /**
   * Checks a typed code: the page's own code when `unlock` names a page (the family's code for a
   * family page), otherwise your personal one. A right code for `unlock` also opens that page,
   * until you navigate away from it or leave the app for a while.
   */
  submitCode: (code: string, unlock?: NavItemKey) => CodeResult
  changeLockedPages: (pages: NavItemKey[]) => Promise<void>
  changeCode: (code: string) => Promise<void>
  /** Admins only; the database refuses anyone else. */
  changeFamilyCode: (code: string) => Promise<void>
  /** Checks a typed code against the family's, without opening anything (same wrong-code limits). */
  verifyFamilyCode: (code: string) => CodeResult
  retry: () => void
  /** Reads the settings again without closing anything (e.g. after joining a family). */
  refresh: () => void
}

const LockContext = createContext<LockContextValue | null>(null)

export function useLock(): LockContextValue {
  const ctx = useContext(LockContext)
  if (!ctx) throw new Error('useLock must be used inside <LockProvider>')
  return ctx
}

/**
 * Holds the page-lock settings and which pages are currently unlocked. The
 * unlocked set lives in memory only: it clears on reload, when you leave the
 * page, and when the app has been in the background for a minute.
 */
export function LockProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [settings, setSettings] = useState<LockSettings>({ code: DEFAULT_LOCK_CODE, lockedPages: DEFAULT_LOCKED_PAGES, family: null })
  const [unlocked, setUnlocked] = useState<NavItemKey[]>([])
  const [relockCount, setRelockCount] = useState(0)
  const [attempts, setAttempts] = useState<AttemptState>(loadAttempts)
  const attemptsRef = useRef(attempts)
  const { pathname } = useLocation()

  const load = useCallback(() => {
    setStatus('loading')
    getLockSettings()
      .then(s => {
        setSettings(s)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  // A background re-read: a failure keeps what is already known instead of closing every page.
  const refresh = useCallback(() => {
    getLockSettings()
      .then(s => setSettings(s))
      .catch(() => {})
  }, [])

  useEffect(() => { load() }, [load])

  // Unlocking is per visit: leaving a page locks it again.
  useEffect(() => {
    const here = pageKeyForPath(pathname)
    setUnlocked(prev => (prev.every(k => k === here) ? prev : prev.filter(k => k === here)))
  }, [pathname])

  // An installed app can sit unlocked in someone's pocket; lock everything
  // once it's been in the background for a while.
  useEffect(() => {
    let hiddenAt: number | null = null
    function onVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      if (shouldRelockAfterHidden(hiddenAt, Date.now())) {
        setUnlocked([])
        setRelockCount(n => n + 1)
      }
      hiddenAt = null
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [])

  const commitAttempts = useCallback((next: AttemptState) => {
    attemptsRef.current = next
    setAttempts(next)
    storeAttempts(next)
  }, [])

  const gatedKeyFor = useCallback(
    (path: string) => {
      const key = lockedKeyForPath(path, settings.lockedPages)
      return key && !unlocked.includes(key) ? key : null
    },
    [settings.lockedPages, unlocked],
  )

  // One place for the wrong-code counting, whichever code is being checked.
  const check = useCallback(
    (code: string, expected: string | undefined, unlock?: NavItemKey): CodeResult => {
      const now = Date.now()
      const current = attemptsRef.current
      const remaining = lockoutRemainingMs(current, now)
      if (remaining > 0) return { ok: false, message: `Too many wrong codes. Try again in ${formatCooldown(remaining)}.` }

      if (code === expected) {
        commitAttempts(NO_ATTEMPTS)
        if (unlock) setUnlocked(prev => (prev.includes(unlock) ? prev : [...prev, unlock]))
        return { ok: true }
      }

      const next = registerFailedAttempt(current, now)
      commitAttempts(next)
      const cooldown = lockoutRemainingMs(next, now)
      if (cooldown > 0) return { ok: false, message: `Too many wrong codes. Try again in ${formatCooldown(cooldown)}.` }
      const left = attemptsLeft(next)
      return { ok: false, message: `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` }
    },
    [commitAttempts],
  )

  const submitCode = useCallback(
    (code: string, unlock?: NavItemKey): CodeResult => {
      const family = unlock && codeScopeFor(unlock, settings.family !== null) === 'family'
      return check(code, family ? settings.family?.code : settings.code, unlock)
    },
    [settings.code, settings.family, check],
  )

  const verifyFamilyCode = useCallback((code: string): CodeResult => check(code, settings.family?.code), [settings.family, check])

  const changeLockedPages = useCallback(
    async (pages: NavItemKey[]) => {
      const previous = settings.lockedPages
      setSettings(s => ({ ...s, lockedPages: pages }))
      try {
        await setLockedPages(pages)
      } catch (e) {
        setSettings(s => ({ ...s, lockedPages: previous }))
        throw e
      }
    },
    [settings.lockedPages],
  )

  const changeCode = useCallback(async (code: string) => {
    await setLockCode(code)
    setSettings(s => ({ ...s, code }))
  }, [])

  const changeFamilyCode = useCallback(
    async (code: string) => {
      const id = settings.family?.id
      if (!id) throw new Error('Not in a family')
      await setFamilyLockCode(id, code)
      setSettings(s => (s.family?.id === id ? { ...s, family: { id, code } } : s))
    },
    [settings.family?.id],
  )

  const scopeFor = useCallback((key: NavItemKey) => codeScopeFor(key, settings.family !== null), [settings.family])

  const value = useMemo<LockContextValue>(
    () => ({
      status,
      lockedPages: settings.lockedPages,
      usingDefaultCode: settings.code === DEFAULT_LOCK_CODE,
      familyId: settings.family?.id ?? null,
      usingDefaultFamilyCode: settings.family?.code === DEFAULT_LOCK_CODE,
      scopeFor,
      lockedUntil: attempts.lockedUntil,
      relockCount,
      gatedKeyFor,
      submitCode,
      changeLockedPages,
      changeCode,
      changeFamilyCode,
      verifyFamilyCode,
      retry: load,
      refresh,
    }),
    [status, settings, attempts.lockedUntil, relockCount, scopeFor, gatedKeyFor, submitCode, verifyFamilyCode, changeLockedPages, changeCode, changeFamilyCode, load, refresh],
  )

  return <LockContext.Provider value={value}>{children}</LockContext.Provider>
}
