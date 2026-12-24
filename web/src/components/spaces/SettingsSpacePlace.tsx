import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api, ApiError } from '@/api/client'
import { HeldSpace, holdSpaceAway, SpaceElsewhere, useSpaces } from '@/api/hooks'
import { useTenant } from '@/components/layout/TenantProvider'
import { useOtherTenantOfSpace } from '@/components/layout/useSpaceTenant'
import type { SettingsState } from '@/components/settings/useSettings'
import { didNotLeave, mayLeave } from '@/lib/leaving'
import { addressFor } from '@/lib/orgAddress'
import { hostNav, moveTo, useTenantHost } from '@/lib/orgHost'
import { t } from '@/i18n'

const notMoved = () => new ApiError(0, 'internal', t.tenantSwitcher.handoffFailed)

// The settings of a space name the space and not its organization (a notification's link, one in the account settings):
// a space of another organization of the person's takes the tab there, to these same settings.
export function SettingsSpacePlace({ children }: { children: ReactNode }) {
  const space = useContext(HeldSpace) ?? ''
  const list = useSpaces()
  const { current, places } = useTenant()
  const sessionHost = useTenantHost()
  const listed = !!list.data?.spaces.some((s) => s.id === space)
  const other = useOtherTenantOfSpace(space, !!list.data && !listed, current, places)
  const to = places.find((p) => p.id === other.tenant)
  const target = to ? `${space}:${to.id}` : null
  const { pathname, search, hash, state } = useLocation()
  const navigate = useNavigate()
  // The place that could not be gone to, and how often the person asked to try again.
  const [stuck, setStuck] = useState<{ target: string; error: Error } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const error = stuck && stuck.target === target ? stuck.error : null
  const moving = !!to && !error

  // No page of the space is drawn behind the dialog meanwhile: it would move the tab itself (layout/SpaceGate).
  const away = !listed && (other.pending || !!to)
  useLayoutEffect(() => (away ? holdSpaceAway(space) : undefined), [away, space])

  // Each place is gone to once, and once more for each try the person asks for.
  const tried = useRef<string | null>(null)
  // Where the settings still are: an answer that comes after they were closed or changed moves nothing, and what the
  // page behind still asks goes with them.
  const wanted = useRef<AbortSignal | null>(null)
  useEffect(() => {
    const here = new AbortController()
    wanted.current = here.signal
    return () => {
      tried.current = null
      here.abort()
    }
  }, [target])

  useEffect(() => {
    if (!to || !target) return
    if (tried.current === `${target}:${attempt}`) return
    tried.current = `${target}:${attempt}`
    const signal = wanted.current!
    const was = state as SettingsState | null
    const go = () => {
      const inside = addressFor(to.home ? null : to.slug, pathname) + search + hash
      const move = moveTo(to, sessionHost)
      if (!move) {
        // The page behind was of the organization that is left, and would take the tab back there: the space's home
        // stands there instead. Close still goes back to where the person was.
        const next = was?.from ? { ...was, space, from: `/s/${encodeURIComponent(space)}` } : was
        // Not adopt: it leaves the tab in the personal home at an address that is not a space's.
        void navigate({ pathname, search, hash }, { replace: true, state: next, mask: inside })
        return
      }
      const stay = (e: Error) => {
        didNotLeave()
        if (!signal.aborted) setStuck({ target, error: e })
      }
      const assign = (url: string) => {
        // A page that asks before it is left is still here if the person says to stay.
        window.addEventListener('beforeunload', (e) => setTimeout(() => e.defaultPrevented && stay(notMoved())), {
          once: true,
        })
        hostNav.assign(url)
      }
      if (move.kind === 'go') return assign(new URL(move.url).origin + inside)
      api.handoff(move.host, inside).then(
        ({ url }) => (signal.aborted ? didNotLeave() : assign(url)),
        (e: unknown) => stay(e instanceof ApiError && e.message ? e : notMoved()),
      )
    }
    // The page behind goes with the organization that is left: what it holds is asked about first.
    void mayLeave(signal).then((may) => {
      // The settings were closed, or are of another space, by the time it was answered.
      if (signal.aborted) return may ? didNotLeave() : undefined
      if (may) return go()
      if (was?.from) void navigate(-1)
      else void navigate('/', { replace: true })
    })
  }, [to, target, attempt, space, state, pathname, search, hash, navigate, sessionHost])

  const { pending, failed, retry } = other
  const sought = useMemo(
    () => ({
      space,
      pending: pending || moving,
      failed: error ?? failed,
      retry: error
        ? () => {
            setStuck(null)
            setAttempt((n) => n + 1)
          }
        : retry,
    }),
    [space, pending, moving, error, failed, retry],
  )
  return <SpaceElsewhere.Provider value={sought}>{children}</SpaceElsewhere.Provider>
}
