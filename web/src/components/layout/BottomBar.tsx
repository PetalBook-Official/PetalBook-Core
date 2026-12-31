import { UpdateDot } from '@/components/update/UpdateDot'
import { useAskAtBell } from '@/components/notifications/useAskAtBell'
import { useUpdateWaits } from '@/lib/appUpdate'
import { tup } from '@/i18n/update'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useActiveSpace, useSession, useSpacePermissions, useUnreadCount, useUrls } from '@/api/hooks'
import { useSearchDialog } from '@/components/search/SearchDialog'
import { useIsMobile } from '@/hooks/use-mobile'
import { useKeyboardOpen } from '@/hooks/use-keyboard-open'
import { useKeyboardOpen as useScreenKeyboard } from '@/hooks/use-visual-viewport'
import { keepBarRoom, useShellBarPlace } from '@/lib/windowEdges'
import {
  activeEntry,
  isDocumentPath,
  isNavId,
  ME_PATH,
  NAV_ENTRIES,
  NAV_ICONS,
  navLabel,
  NOTIFICATIONS_PATH,
  type NavId,
} from '@/lib/navEntries'
import { useNavPlaces } from '@/lib/navPlaces'
import { canWrite as canWriteIn } from '@/lib/permissions'
import { has, onNavSelect, setNavBar } from '@/lib/shell'
import { useTitleBar } from '@/lib/titleBar'
import { viewAsId } from '@/lib/viewAs'
import { isSettingsPath, outOfSettings, type SettingsState } from '@/components/settings/useSettings'
import { useTheme } from '@/providers/theme'
import { tnav } from '@/i18n/nav'
import { tn } from '@/i18n/notify'
import { EXIT_MS } from '@/components/ui/exitGhost'
import { NewMenu } from './NewMenu'
import { useTenant } from './TenantProvider'

// The bar at the bottom of a phone's screen, on every page of the app: the same five entries as in the apps
// (lib/navEntries). It takes the room under 768 px that the sidebar has beside a wider page. A document page has none:
// the bar is away there (Search and New are in the page's menu). In a shell that draws the bar itself nothing is drawn here: the shell is told what to show, and
// its presses do what a press here does.
export function BottomBar() {
  const mobile = useIsMobile()
  const byShell = has('nav.bar')
  const { active, searching, unread, canCreate, creating, setCreating, press, roots } = useBar(mobile)
  const keyboard = useKeyboardOpen()
  const doc = useOnDocument(mobile)
  const updateReady = useUpdateWaits()
  const choices = <NewMenu open={creating} onOpenChange={setCreating} />
  if (byShell)
    return (
      <>
        <ShellBar
          active={active}
          searching={searching}
          unread={unread}
          canCreate={canCreate}
          updateReady={updateReady}
          press={press}
          mobile={mobile}
          editing={keyboard}
          doc={doc}
        />
        {mobile && choices}
      </>
    )
  if (!mobile) return null
  return (
    <>
      <Bar
        active={searching ? 'search' : active}
        searching={searching}
        unread={unread}
        creating={creating}
        press={press}
        roots={roots}
        keyboard={keyboard}
        doc={doc}
      />
      {choices}
    </>
  )
}

// Whether the page is a document: with the settings open over it, still the page under them. In a narrow window a page
// opened beside a list (`?peek=`) covers the list, so it is one too.
type Under = 'document' | 'peek' | null
function documentAt(pathname: string, search: string): Under {
  if (isDocumentPath(pathname)) return 'document'
  return new URLSearchParams(search).get('peek') ? 'peek' : null
}
function useOnDocument(mobile: boolean) {
  const { pathname, search, state } = useLocation()
  // Loaded again with the settings open, the page under them is the one their entry came from.
  const [under, setUnder] = useState<Under>(() => {
    const [path, query = ''] = ((state as SettingsState | null)?.from ?? '').split('#')[0].split('?')
    return documentAt(path, query)
  })
  const here = isSettingsPath(pathname) ? under : documentAt(pathname, search)
  if (here !== under) setUnder(here)
  return here === 'document' || (mobile && here === 'peek')
}

// From the press on New that closes its choices to the click of the same press.
const CLICK_MS = 700

// What the bar shows and does, whoever draws it.
function useBar(mobile: boolean) {
  const { pathname, state, key } = useLocation()
  const navigate = useNavigate()
  const session = useSession().data
  const { id: space, spaces, resolving, failed } = useActiveSpace()
  const { current: tenant } = useTenant()
  const urls = useUrls()
  const canCreate = canWriteIn(spaces.find((s) => s.id === space))
  // What New offers is open: on the page and in the space it was opened on.
  const [createOn, setCreateOn] = useState<string | null>(null)
  const place = `${space ?? ''} ${pathname}`
  const creating = createOn === place && canCreate && mobile
  const closedByEntry = useRef(-Infinity)
  const setCreating = (open: boolean, byEntry = false) => {
    if (byEntry) closedByEntry.current = performance.now()
    setCreateOn(open ? place : null)
  }
  const search = useSearchDialog()
  const ask = useAskAtBell()
  const viewing = viewAsId() !== null
  // The person's own notifications: none without an account, nor in a view as another person (as for the bell).
  const signedIn = !!session?.user && session.mode === 'accounts'
  const unread = useUnreadCount(mobile && signedIn && !viewing).data ?? 0
  const active = activeEntry(pathname)
  // What a picture of a page would be wrong without: an app that keeps some is told that it changed, and not what it is.
  const { dark, palette } = useTheme()
  const rights = useSpacePermissions()
  // (Whether the first row begins after the system's window buttons.)
  const { start } = useTitleBar()
  const look = JSON.stringify([rights, viewAsId(), signedIn, dark, palette, document.documentElement.lang, start])
  const home = space ? urls.home() : '/'
  const go = useNavPlaces({ places: mobile, person: session?.user?.id ?? '', tenant, space: space ?? '', home, look })
  const roots = { home, notifications: NOTIFICATIONS_PATH, me: ME_PATH }

  // Search and New open over the page: from the settings the page under them comes back first, and then this is pressed.
  const later = useRef<{ id: NavId; at: number } | null>(null)
  const leaveSettings = (id: NavId) => {
    if (!isSettingsPath(pathname)) return false
    later.current = { id, at: performance.now() }
    const opened = state as SettingsState | null
    if (opened?.from) void navigate(outOfSettings(opened))
    else void navigate('/', { replace: true })
    return true
  }

  // An entry that cannot act now says why; none of them goes away.
  const say = (text: string) => void toast.info(text, { id: 'nav' })
  const press = (id: NavId) => {
    // Pressed again before the page is back: this is the one that counts. (A page that has not come by now does not.)
    if (later.current && performance.now() - later.current.at < 1000) {
      later.current.id = id
      return
    }
    later.current = null
    if (id !== 'new') setCreating(false)
    // The phone's bell (components/notifications/useAskAtBell).
    if (id === 'notifications') ask()
    if (id === 'search') {
      if (!search.isOpen && !leaveSettings(id)) search.open()
    } else if (id === 'new') {
      if (canCreate) {
        if (leaveSettings(id)) return
        search.close()
        // Pressed again it closes. (The press has closed it already in the web's own bar.)
        const closed = performance.now() - closedByEntry.current < CLICK_MS
        closedByEntry.current = -Infinity
        if (!closed) setCreating(!creating)
        // (A list that could not be read is not known to be empty.)
      } else if (!resolving) say(spaces.length === 0 ? (failed?.message ?? tnav.noSpace) : tnav.readOnly)
    } else if (id === 'notifications' && viewing) say(tnav.notInView)
    else if (id === 'notifications' && !signedIn) say(tnav.needAccount)
    else {
      // Over a page of the entry, the search only goes: the page under it is where the person was.
      const under = search.isOpen && id === active
      search.close()
      if (!under) go(id, roots[id])
    }
  }
  const latest = useRef(press)
  useEffect(() => {
    latest.current = press
  })
  useEffect(() => {
    if (!later.current) return
    // One step did not lead out of the settings.
    if (isSettingsPath(pathname)) return void (later.current = null)
    // Once the settings are gone from the page: as they go they give the focus back, which what opens now is to have.
    const timer = setTimeout(() => {
      const id = later.current?.id
      later.current = null
      if (id) latest.current(id)
    })
    return () => clearTimeout(timer)
  }, [key, pathname])
  return {
    active,
    searching: search.isOpen,
    unread: viewing || !signedIn ? 0 : unread,
    canCreate,
    creating,
    setCreating,
    press,
    roots,
  }
}

function Bar({
  active,
  searching,
  unread,
  creating,
  press,
  roots,
  keyboard,
  doc,
}: {
  active: NavId
  searching: boolean
  unread: number
  creating: boolean
  press: (id: NavId) => void
  roots: Record<'home' | 'notifications' | 'me', string>
  keyboard: boolean
  doc: boolean
}) {
  const waits = useUpdateWaits()
  // (Beside the search it holds still: the keyboard lies over it.)
  const away = doc || (keyboard && !searching)
  // It is over the search, also while that fades.
  const [over, setOver] = useState(searching)
  if (searching && !over) setOver(true)
  useEffect(() => {
    if (searching || !over) return
    const timer = setTimeout(() => setOver(false), EXIT_MS)
    return () => clearTimeout(timer)
  }, [searching, over])
  // The room it takes (index.css, --bottom-inset). "away" is for the keyboard, which is over the safe area too; on a
  // document the page keeps that free as it does where there is no bar.
  const room = keyboard ? 'away' : doc ? undefined : 'shown'
  useLayoutEffect(() => {
    const root = document.documentElement
    if (!room) return
    root.dataset.bottomBar = room
    return () => void delete root.dataset.bottomBar
  }, [room])
  return (
    <nav
      aria-label={tnav.label}
      data-slot="bottom-bar"
      data-state={away ? 'away' : 'shown'}
      data-over={over ? '' : undefined}
      inert={away}
      className="fixed inset-x-0 bottom-0 z-30 data-over:z-[51] grid h-[calc(var(--bar-h)+var(--safe-bottom))] grid-cols-5 grid-rows-[minmax(0,1fr)] border-t border-border/60 bg-background/85 pr-(--safe-right) pb-(--safe-bottom) pl-(--safe-left) backdrop-blur transition-[translate,visibility] duration-rise ease-move data-[state=away]:invisible data-[state=away]:translate-y-full data-[state=away]:duration-sink print:hidden"
    >
      {NAV_ENTRIES.map(({ id, icon }) => {
        const Icon = NAV_ICONS[icon.web]
        const on = id === active
        const label = navLabel(id)
        const inner = (
          <>
            <span
              className={`relative flex items-center justify-center transition-transform duration-fast group-active/nav:scale-95 h-[22px] ${id === 'new' ? 'w-[48px] text-primary' : ''}`}
            >
              {id === 'new' && (
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 -inset-y-[2px] rounded-full transition-colors duration-fast ${creating ? 'bg-primary/25' : 'bg-primary/12'}`}
                />
              )}
              <Icon
                aria-hidden="true"
                className={`size-[22px] transition-[fill-opacity] duration-fast ${on ? '[fill-opacity:0.18]' : '[fill-opacity:0]'}`}
                fill="currentColor"
                strokeWidth={1.75}
              />
              {id === 'notifications' && <Count n={unread} />}
              {/* A new version of the app: its card is on "Me". */}
              {id === 'me' && <UpdateDot className="-top-1 left-[calc(50%+7px)]" />}
            </span>
            <span className="max-w-full truncate tracking-[-0.01em] text-[min(0.6875rem,14px)] leading-[min(0.875rem,18px)]">
              {label}
            </span>
          </>
        )
        // The bar has its height in px and gives every entry all of it: no minimum of its own (`data-touch-free`).
        const look = `group/nav flex min-w-0 flex-col items-center justify-center gap-[5px] outline-none transition-colors duration-fast select-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset low:flex-row low:gap-[6px] ${on ? 'font-medium text-brand' : 'text-muted-foreground'}`
        if (id === 'search' || id === 'new')
          return (
            <button
              key={id}
              type="button"
              data-nav={id}
              data-touch-free
              aria-haspopup={id === 'new' ? 'menu' : 'dialog'}
              aria-expanded={id === 'new' ? creating : undefined}
              aria-current={on ? 'page' : undefined}
              onClick={() => press(id)}
              className={look}
            >
              {inner}
            </button>
          )
        return (
          <Link
            key={id}
            to={roots[id]}
            data-nav={id}
            data-touch-free
            aria-current={on ? 'page' : undefined}
            aria-label={
              id === 'notifications' && unread > 0
                ? tn.bell.unread(unread)
                : id === 'me' && waits
                  ? tup.dot(label)
                  : undefined
            }
            onClick={(e: MouseEvent) => {
              // A press with a key held opens a tab or a window: the link's own way.
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
              e.preventDefault()
              press(id)
            }}
            className={look}
          >
            {inner}
          </Link>
        )
      })}
    </nav>
  )
}

// How many are unread, on the icon (in px, as the icon is: the bar does not grow with the text). It fades out with the number it had.
function Count({ n }: { n: number }) {
  const [last, setLast] = useState(n)
  if (n > 0 && n !== last) setLast(n)
  return (
    <span
      aria-hidden="true"
      data-slot="nav-count"
      className={`absolute -top-[4px] left-[calc(50%+3px)] flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-destructive px-[4px] text-[10px] leading-none font-medium text-white tabular-nums transition-[scale,opacity] duration-fast ease-move ${n > 0 ? 'scale-100 opacity-100' : 'scale-50 opacity-0'}`}
    >
      {n > 0 || last > 0 ? tn.bell.count(n > 0 ? n : last) : ''}
    </span>
  )
}

// A dialog or a sheet has the screen: the web's own bar is under it, and a shell's is to go. The settings and the search of
// a phone are pages (`data-page`): whether the bar stays beside those is said below, by the page, and not by their ground,
// which is on the screen a moment longer than they are.
const OVERLAY = ':is([data-slot="dialog-overlay"], [data-slot="alert-dialog-overlay"], [data-slot="sheet-overlay"])'
const overlaid = () => document.querySelector(`${OVERLAY}:not([data-page])`) !== null
function subscribeOverlaid(changed: () => void) {
  // What lies over the page is put at the end of the body, and a dialog over the settings at the end of their box there.
  const seen = new MutationObserver(() => {
    watch()
    changed()
  })
  const watch = () => {
    seen.observe(document.body, { childList: true })
    for (const box of document.querySelectorAll('body > :has(> [data-page])')) seen.observe(box, { childList: true })
  }
  watch()
  return () => seen.disconnect()
}

function ShellBar({
  active: of,
  searching,
  unread,
  canCreate,
  updateReady,
  press,
  mobile,
  editing,
  doc,
}: {
  active: NavId
  searching: boolean
  unread: number
  canCreate: boolean
  updateReady: boolean
  press: (id: NavId) => void
  mobile: boolean
  // The keyboard is up, or the editor's own bar is at the bottom without one.
  editing: boolean
  doc: boolean
}) {
  const { pathname } = useLocation()
  // At the side the bar covers nothing of the page: it stays in a document and in the settings, and while a page is
  // written in with no keyboard on the screen. At the bottom it makes room there.
  const side = useShellBarPlace() === 'side'
  const keyboard = useScreenKeyboard()
  // (Beside the search it holds still at the bottom: the keyboard lies over it.)
  const makesRoom = side ? keyboard : (editing && !searching) || doc || isSettingsPath(pathname)
  const under = useSyncExternalStore(subscribeOverlaid, overlaid, () => false)
  // Beside the search, that is the entry that is on.
  const active = searching ? 'search' : of
  const visible = mobile && !makesRoom && !under
  // Whether the page keeps the bar's height free. A bar at the side has no height to keep, and stays in a document.
  const room = mobile && (side || !doc)
  // (Before the page is put back where it was, which useNavPlaces does in the component around this one.)
  useLayoutEffect(() => keepBarRoom(room), [room])
  useLayoutEffect(() => () => keepBarRoom(false), [])
  useEffect(
    () => setNavBar({ active, visible, unread, canCreate, room, updateReady }),
    [active, visible, unread, canCreate, room, updateReady],
  )
  // The pages around signing in have no bar.
  useEffect(
    () => () =>
      setNavBar({ active: 'home', visible: false, unread: 0, canCreate: false, room: false, updateReady: false }),
    [],
  )
  const latest = useRef(press)
  useEffect(() => {
    latest.current = press
  })
  useEffect(() => onNavSelect((id) => isNavId(id) && latest.current(id)) ?? undefined, [])
  return null
}
