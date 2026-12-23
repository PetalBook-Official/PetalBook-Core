import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useInsertionEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError, onTenantGate } from '@/api/client'
import { keys, useSession } from '@/api/hooks'
import type { TenantVerify } from '@/api/types'
import { randomId } from '@/api/writeIds'
import { adoptCurrentTenantId, HOME_TENANT } from '@/lib/currentTenant'
import { hostNav, moveTo, originOf, type Move } from '@/lib/orgHost'
import {
  addressFor,
  addressSettled,
  addressSlug,
  parseAddress,
  rewriteAddress,
  settleAddress,
  writeAddressOrg,
} from '@/lib/orgAddress'
import { mainClientOf, tenantClient } from '@/lib/tenantClient'
import { viewAsId } from '@/lib/viewAs'
import { t } from '@/i18n'
import { ErrorState, PageFallback } from '@/components/common'
import { EmergencyBanner } from './EmergencyBanner'
import { VerifyDialog, VerifyGate } from './TenantVerify'
import { spaceOfPath, useOtherTenantOfSpace } from './useSpaceTenant'

// The organization the tab acts in, and the places the person may switch to (docs/api.md, "The current organization").
// Under it every query reads through the QueryClient of the current organization (lib/tenantClient), so what one
// organization's page read is never on screen in another, and every request carries the organization in its header
// (lib/currentTenant).

export interface Place {
  id: string
  // "" for the personal home.
  slug: string
  name: string
  home: boolean
  // What the organization asks of this session before it is entered (a lock in the switcher); absent when nothing.
  verify?: TenantVerify
  // The organization's logo; absent when it has none (and for the personal home).
  logo?: { url: string }
  // The host name[:port] the organization is served at; absent when it has none of its own.
  host?: string
}

interface TenantState {
  // The emergency proof the session holds for the organization the tab is in: only its administration is open until
  // `until` (docs/api.md, "Emergency accounts"); null when the session holds none.
  emergency: { tenant: string; until: string } | null
  current: string
  // The personal home first, then the organizations the person is an active member of, by name.
  places: Place[]
  switching: boolean
  switchTo: (id: string) => void
  // The address names an organization that is not one of the person's: the app shows its ordinary not-found page, and
  // nothing that says whether such an organization exists.
  notFound: boolean
  // Moves the tab to an organization of the person's without a choice in the switcher (a link to a space of another
  // organization of theirs). Its verification step, if it asks one, is shown first, as for any entry.
  adopt: (id: string) => void
}

const TenantContext = createContext<TenantState | null>(null)

// Where the person acts and where else they may. Without the provider (single-user mode, a view as a person, a test of
// one component) there is one place and nothing to switch.
export function useTenant(): TenantState {
  return (
    useContext(TenantContext) ?? {
      emergency: null,
      current: HOME_TENANT,
      places: [],
      switching: false,
      switchTo: () => undefined,
      notFound: false,
      adopt: () => undefined,
    }
  )
}

export function TenantProvider({ children }: { children: ReactNode }) {
  const session = useSession().data
  const user = session?.mode === 'accounts' ? session.user : null
  // No organization in a view as a person: what the administrator sees is the person's, in the view's own terms.
  if (!user || viewAsId() !== null) {
    adoptCurrentTenantId(null)
    writeAddressOrg(null)
    return children
  }
  return <Provider>{children}</Provider>
}

// An address of an organization that the router was given whole (the sign-in page sends the person back to one): the
// organization is taken off it and the app goes on at the path inside, with the organization written back on.
export function StripOrgAddress() {
  const { pathname, search, hash } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    const { slug, path } = parseAddress(pathname)
    writeAddressOrg(slug)
    navigate(slug === null ? '/' : { pathname: path, search, hash }, { replace: true })
  }, [pathname, search, hash, navigate])
  return null
}

// Where an emergency proof reaches: the administration is the only place of the app that reads nothing it does not
// open, so every other address goes there.
function OnlyAdministration({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  if (!pathname.startsWith('/admin')) return <Navigate to="/admin" replace />
  return children
}

// The organization the address names is the tab's (`/o/{slug}/…`: lib/orgAddress); a space's own address leaves the
// tab where it is for the space to decide (SpaceGate); any other address is the personal home's, except the first one
// of the tab, which has no organization to say and takes the one the server remembers (a plain link, a bookmark).
function Provider({ children }: { children: ReactNode }) {
  const here = useQueryClient()
  const main = mainClientOf(here)
  const navigate = useNavigate()
  const location = useLocation()
  const session = useSession().data!
  const user = session.user!
  // The organization's host the page is served on, when it is one.
  const sessionHost = session.host
  // The organization the tab was in, when the address does not say.
  const [kept, setKept] = useState<string | null>(null)
  const [switching, setSwitching] = useState(false)

  const places = useMemo<Place[]>(() => {
    const orgs = (user.tenants ?? [])
      .filter((o) => o.state === 'active')
      .map((o): Place => ({
        id: o.id,
        slug: o.slug,
        name: o.name,
        home: false,
        ...(o.verify ? { verify: o.verify } : {}),
        ...(o.logo ? { logo: o.logo } : {}),
        ...(o.host ? { host: o.host } : {}),
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    return [{ id: HOME_TENANT, slug: '', name: t.tenantSwitcher.home, home: true }, ...orgs]
  }, [user.tenants])

  const known = (id: string | null | undefined) => id != null && places.some((p) => p.id === id)
  // Where the tab was, while it is still one of the person's places, else the one the server says (their last choice,
  // or the organization they administer).
  const fallback = known(kept) ? kept! : known(user.current) ? user.current! : HOME_TENANT
  const slug = addressSlug(location.key)
  const named = slug === null ? undefined : places.find((p) => !p.home && p.slug === slug)
  const notFound = slug !== null && !named
  const onSpace = location.pathname === '/s' || location.pathname.startsWith('/s/')
  const current = named ? named.id : slug !== null || onSpace || !addressSettled() ? fallback : HOME_TENANT
  // The requests carry it from the commit on, before any effect of the new organization's pages: not while rendering,
  // where the pages of the one before may still be at work.
  useInsertionEffect(() => adoptCurrentTenantId(current))
  const herePlace = places.find((p) => p.id === current)
  const wanted = herePlace && !herePlace.home ? herePlace.slug : null
  writeAddressOrg(wanted)
  const client = useMemo(() => tenantClient(main, user.id, current), [main, user.id, current])

  // The organization asks for a verification, and the address is a space's: the space may be one of another
  // organization of the person's, and its pages (SpaceGate, which asks otherwise) are not shown until the step is
  // taken, so it is asked here, before the step is.
  // The same when the address names the organization: the space's place is entered instead, with its own address
  // (adopt, below).
  const lookup = useOtherTenantOfSpace(
    onSpace ? spaceOfPath(location.pathname) : '',
    herePlace?.verify !== undefined,
    current,
    places,
  )
  if (slug === null && lookup.tenant && kept !== lookup.tenant) setKept(lookup.tenant)

  // The tab's organization is kept for the addresses that do not say (a space's), and the session says what the person
  // holds where they now act: once for each change, whether it came from the switcher, a link or back and forward.
  if (kept !== current) setKept(current)
  const before = useRef<{ tenant: string; client: typeof client } | null>(null)
  // The tab has an address of its own from here on: one that names no organization is the personal home's.
  useEffect(() => {
    settleAddress(true)
    return () => settleAddress(false)
  }, [])
  useEffect(() => {
    const prev = before.current
    before.current = { tenant: current, client }
    if (prev && prev.tenant !== current) {
      // What the old organization was still reading is not wanted: it would carry the new header.
      void prev.client.cancelQueries()
      void main.invalidateQueries({ queryKey: keys.session })
    }
  }, [current, client, main])

  // The address shows the organization the tab is in: one that does not (a plain link, or a space's, opened in an
  // organization) is written again with it, in place, so that reload and back and forward keep it.
  // A space's address that names none is left to the space (SpaceGate writes it once it knows where the space is; for
  // an organization that asks for a verification it is known when the lookup above has ended).
  const spaceSettled = herePlace?.verify !== undefined && !lookup.pending && !lookup.tenant
  useEffect(() => {
    if (notFound || slug === wanted || (slug === null && onSpace && !spaceSettled)) return
    navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true })
  }, [notFound, slug, wanted, onSpace, spaceSettled, navigate, location.pathname, location.search, location.hash])

  // A place that is served at another host than this page's. From the app's host the session is carried over to an
  // organization's own host with a ticket (handoff); a session on an organization's host is that organization's alone, so
  // leaving it goes to the other place's origin, which has a session of its own or its sign-in page. Once begun it is not
  // begun again.
  const handing = useRef(false)
  const move = useCallback((m: Move) => {
    if (handing.current) return
    handing.current = true
    setSwitching(true)
    // The browser asks for a page that does not want to be left. If the person stays, the place can be chosen again.
    const assign = (url: string) => {
      const stayed = () =>
        setTimeout(() => {
          handing.current = false
          setSwitching(false)
        })
      window.addEventListener('beforeunload', stayed, { once: true })
      hostNav.assign(url)
    }
    if (m.kind === 'go') return assign(m.url)
    api
      .handoff(m.host)
      .then(({ url }) => assign(url))
      .catch((e: unknown) => {
        handing.current = false
        setSwitching(false)
        toast.error(e instanceof ApiError && e.message ? e.message : t.tenantSwitcher.handoffFailed)
      })
  }, [])
  const hostOf = useCallback((place: Place) => moveTo(place, sessionHost), [sessionHost])

  // A change of organization is one navigation that carries the new address (the router's mask): a page that asks before
  // it is left is asked first, and the tab changes only when the router arrives. A refusal changes nothing.
  // The location it arrives at says which choice it is, so that another way there is not taken for it.
  const entering = useRef<string | null>(null)
  const go = useCallback(
    (place: Place, path: string) => {
      entering.current = randomId()
      void navigate(path, {
        mask: addressFor(place.home ? null : place.slug, path),
        state: { entering: entering.current },
      })
    },
    [navigate],
  )
  // Arrived: the server remembers the choice for plain links (a request without the header).
  useEffect(() => {
    const arrived = (location.state as { entering?: string } | null)?.entering
    if (!arrived || arrived !== entering.current) return
    entering.current = null
    setSwitching(true)
    api
      .setSessionTenant(current)
      .catch((e: unknown) => {
        // The terms page says why.
        if (e instanceof ApiError && e.code === 'terms_required') return
        // A 404 says the person is no longer there, and so does the session; else only the choice was not kept.
        const gone = e instanceof ApiError && e.status === 404
        toast.error(gone ? t.tenantSwitcher.failed : t.tenantSwitcher.notRemembered)
      })
      .finally(() => setSwitching(false))
  }, [location.key, location.state, current])

  // Entering a place: the address of its own.
  const enter = useCallback(
    (id: string) => {
      const place = places.find((p) => p.id === id)
      if (!place) return
      const away = hostOf(place)
      if (away) return move(away)
      go(place, '/')
    },
    [places, go, hostOf, move],
  )

  // The organization whose verification step is open as a dialog: the person chose it in the switcher, and it asks
  // more of the session than it has proved. Nothing of it is read until the step is taken.
  const [asking, setAsking] = useState<string | null>(null)
  const switchTo = useCallback(
    (id: string) => {
      const place = places.find((p) => p.id === id)
      if (id === current || switching || !place) return
      // Another host: the one it is served at asks for what it needs of the session itself.
      const away = hostOf(place)
      if (away) return move(away)
      // An emergency proof is held already: the tab goes in, to the administration.
      if (place.verify && place.verify.code !== 'emergency_scope') setAsking(id)
      else enter(id)
    },
    [current, switching, places, enter, hostOf, move],
  )

  // A request the organization refused for want of its proof (it names itself in the answer): the session is read
  // again, and says which organization asks what. The step is then shown, not an error.
  useEffect(() => onTenantGate(() => void main.invalidateQueries({ queryKey: keys.session })), [main])

  // A verification that came back failed says why (the server's redirect carries the code), once.
  useEffect(() => {
    const query = new URLSearchParams(location.search)
    const code = query.get('verify_error')
    if (code === null) return
    toast.error((t.tenantVerify.errors as Record<string, string | undefined>)[code] ?? t.tenantVerify.failed, {
      id: 'verify-error',
      duration: 10_000,
    })
    query.delete('verify_error')
    const rest = query.toString()
    navigate({ pathname: location.pathname, search: rest ? `?${rest}` : '' }, { replace: true })
  }, [location.pathname, location.search, navigate])

  // The security settings are the account's: they are opened from the personal home, which asks nothing.
  const toSecurity = useCallback(() => {
    setAsking(null)
    // On an organization's host the account is on the app's.
    if (sessionHost) return move({ kind: 'go', url: originOf(sessionHost.app, '/settings/security') })
    const home = places.find((p) => p.home)!
    if (current !== HOME_TENANT) return go(home, '/settings/security')
    void navigate('/settings/security')
  }, [current, places, go, navigate, sessionHost, move])

  const asked = asking === null ? undefined : places.find((p) => p.id === asking)

  // The tab is in an organization it holds by its emergency proof: its administration, and the bar that says so.
  const holding = herePlace?.verify?.code === 'emergency_scope' ? herePlace.verify : null
  const emergency = useMemo(
    () => (herePlace && holding ? { tenant: herePlace.id, until: holding.until ?? '' } : null),
    [herePlace, holding],
  )
  // A link that leads to a place of the person's (a space of it): the tab goes there, as for a choice made in the
  // switcher but for the address, which is the link's own. When that address names another organization (a link kept
  // from before the space moved, or one to a space of the personal home under `/o/{slug}/`), the organization it names
  // would put the tab straight back: the address is written again, in place, for the place the space is in (the plain
  // path for the home). The path inside is the same, so the router's location does not change: only the address does,
  // before anything renders again, with no entry added to the history.
  const adopt = useCallback(
    (id: string) => {
      const place = places.find((p) => p.id === id)
      if (id === current || !place) return
      const away = hostOf(place)
      if (away) return move(away)
      if (addressSlug(location.key) !== null) rewriteAddress(location.key, place.home ? null : place.slug)
      setKept(id)
    },
    [current, places, hostOf, move, location.key],
  )
  // The address is the browser's, written outside React (adopt writes it, then moves the tab): an effect's work.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (slug !== null && lookup.tenant) adopt(lookup.tenant)
  }, [slug, lookup.tenant, adopt])
  const state = useMemo(
    () => ({ emergency, current, places, switching, switchTo, notFound, adopt }),
    [emergency, current, places, switching, switchTo, notFound, adopt],
  )
  return (
    <TenantContext.Provider value={state}>
      <QueryClientProvider client={client}>
        {/* One tree for each organization: a query that lived under another organization's client would keep it. */}
        <Fragment key={current}>
          {herePlace && emergency && (
            <EmergencyBanner org={herePlace.name} until={emergency.until} onLeave={() => enter(HOME_TENANT)} />
          )}
          {herePlace?.verify && !emergency && (lookup.pending || lookup.tenant) ? (
            <PageFallback />
          ) : herePlace?.verify && !emergency && lookup.failed ? (
            // Where the space is could not be asked: the space may be another place's, so the person is not asked to
            // verify for this one; the error, and a way to ask again.
            <ErrorState place="screen" message={lookup.failed.message} error={lookup.failed} onRetry={lookup.retry} />
          ) : herePlace?.verify && !emergency ? (
            // The organization the tab is in asks: the step stands in place of its pages.
            <VerifyGate
              key={herePlace.id}
              place={herePlace}
              onVerified={() => main.invalidateQueries({ queryKey: keys.session })}
              onHome={() => enter(HOME_TENANT)}
              toSecurity={toSecurity}
            />
          ) : emergency ? (
            <OnlyAdministration>{children}</OnlyAdministration>
          ) : (
            children
          )}
        </Fragment>
        {asked?.verify && asked.id !== current && (
          <VerifyDialog
            key={asked.id}
            place={asked}
            onClose={() => setAsking(null)}
            onVerified={async () => {
              // The session says the organization is open now; then it is entered.
              await main.invalidateQueries({ queryKey: keys.session })
              setAsking(null)
              enter(asked.id)
            }}
            toSecurity={toSecurity}
          />
        )}
      </QueryClientProvider>
    </TenantContext.Provider>
  )
}
