import { OverList } from '@/components/ui/layerHead'
import {
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import { ArrowLeft, ChevronRight, PanelLeft, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react'
import { useActiveSpace, useSession } from '@/api/hooks'
import { can } from '@/lib/access'
import { goLevel, goUp } from '@/lib/pageMotion'
import { adminReturn, returnTo, type AdminReturn } from '@/lib/navPlaces'
import { useTenant } from '@/components/layout/TenantProvider'
import { has } from '@/lib/shell'
import { underWindow, useScrolledUnder } from '@/lib/scrolledUnder'
import { useTitleBar, useTitleRow } from '@/lib/titleBar'
import { useIsMobile } from '@/hooks/use-mobile'
import { FindField, FindHits } from '@/components/find/Find'
import { tfd } from '@/i18n/find'
import { RowMenuButton } from '@/components/layout/AppMenuButton'
import { AdminWindowButtons } from '@/components/layout/WindowButtons'
import { BackButton, justWentBack } from '@/components/layout/BackButton'
import { Logo } from '@/components/brand/Logo'
import { ADMIN_MAIN, ADMIN_MAX } from '@/components/layout/frames'
import { SideHost } from '@/components/layout/sideHost'
import { topBarFrame } from '@/components/layout/topBarStyles'
import { arrive } from '@/components/ui/arrive'
import { Rows, useChanging } from '@/components/ui/motion'
import { useStillUnderPointer } from '@/lib/known'
import { useSidebar } from '@/components/ui/sidebar'
import { cn } from 'cn'
import { Button, buttonVariants } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { spaceUrls, type AdminSection } from '@/lib/urls'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { NAV_GROUPS, type NavSection } from './adminNav'
import { BarBackContext, useBackInBar } from './listBack'
import { VersionBadge } from './VersionBadge'
import { useAdminFind } from './useAdminFind'
import { useAdminPaths, useScope } from './TenantScope'
import { ScopeSelector, useCurrentScope } from './ScopeSelector'
import { ScrollDown } from '@/components/ui/scroll-down'

// A row of the rail: 32 px with a mouse, 44 px on a touch screen and in the phone's drawer. Collapsed, a row is a
// square centered in the rail, so the icon is on the rail's center line and the highlight is a square round it; open,
// it is a full-width row.
const RAIL_ITEM =
  'flex h-11 items-center rounded-md text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 md:h-8 pointer-coarse:min-h-11'
const RAIL_ICON_ONLY = 'mx-auto w-10 justify-center md:w-8 pointer-coarse:w-11'
// The foot's items are smaller than the sections: a desktop row is 32 px, a touch screen keeps 44 px.
const FOOT_ITEM =
  'flex h-8 items-center rounded-md text-xs text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11 pointer-coarse:min-w-11'

// The administration's frame: the sections in the app's sidebar (a drawer on a phone, a rail that folds), and the page
// beside it under a header as tall as the app's. Without the app's shell around it, it draws the sidebar itself.
export function AdminLayout({
  sections,
  active,
  banner,
  tab,
  detail,
  onBack,
  children,
}: {
  sections: NavSection[]
  active: AdminSection | null
  // The label of the page open in the section, for the trail along the top; none where the section has one page.
  tab?: string
  // The name of the person or the tenant whose page is open (what the page is, until it is known).
  detail?: string
  // Leaves that page for its list.
  onBack?: () => void
  // The bar that says the console is in a tenant's scope (ScopeBanner): under the header, in the page's column, so the
  // sidebar and the header never move for it.
  banner?: ReactNode
  children: ReactNode
}) {
  // Open or folded is the app's own choice, one for each width class (lib/sidebarMemory).
  const { state, toggleSidebar } = useSidebar()
  const collapsed = state === 'collapsed'
  const host = useContext(SideHost)
  const [open, setOpen] = useState(false)
  const drawer = useRef<HTMLDivElement>(null)
  // What the drawer leads to is as deep as where the person was (but for the way out).
  const picked = () => {
    goLevel()
    setOpen(false)
  }
  const { id, spaces } = useActiveSpace()
  const space = spaces.find((s) => s.id === id)
  // Only the administrators of the whole server may read the build (it is in the server's status).
  const scope = useScope()
  const user = useSession().data?.user
  const site = can(user, 'site.status.read') && scope === null
  const tenant = useTenant().current
  const back = wayBack(adminReturn(user?.id ?? '', tenant), id ?? undefined, space?.name)
  // In a window without a title bar the window's top row is a phone's top bar, or the sidebar's head and the trail beside
  // it, unless a banner above the app is (apps.md §7.5). With the shell's menu button beside it, the button of the sections looks like
  // the app's own sidebar button, not like a second menu.
  const phone = useIsMobile()
  const bar = useTitleBar()
  const titleRow = useTitleRow(!bar.banner)
  const isRow = titleRow['data-titlebar-row'] === ''
  const wide = isRow && !phone
  // With controls at the left the window's buttons follow them at one place, over the sidebar's head or, while it is
  // folded and narrower than the controls, over the trail, which then starts at the window's edge.
  const lead = wide && bar.start
  // The system's buttons alone in that row (a tablet's window): the brand stands beside them, or under them when folded.
  const beside = !bar.on && bar.start && !bar.banner && !phone
  const current = sections.find((s) => s.key === active)
  // One thing at the top left of a phone: Back on a page opened from a list, the sections everywhere else.
  const [told, setTold] = useState<{ back: () => void } | null>(null)
  const tell = useCallback((back: (() => void) | null) => setTold(back && { back }), [])
  const leave = told?.back ?? onBack
  const inBar = useBackInBar()
  // The sections come into the app's sidebar, which stands.
  const side = useRef<HTMLElement>(null)
  const phoneBar = useRef<HTMLElement>(null)
  useScrolledUnder(phoneBar, underWindow)
  useLayoutEffect(() => {
    if (host && side.current) arrive([side.current])
  }, [host])
  const name = useChanging<HTMLParagraphElement>(current?.label ?? tc.title)

  const rail = (
    <aside
      ref={side}
      aria-label={tc.nav}
      data-collapsed={collapsed || undefined}
      className={
        host === undefined
          ? `sticky top-(--viewas-h) hidden h-[calc(100dvh-var(--viewas-h))] shrink-0 flex-col border-r bg-sidebar pt-[calc(var(--app-top)-var(--viewas-h))] text-sidebar-foreground md:flex ${collapsed ? 'w-16' : 'w-64'}`
          : 'flex min-h-0 w-full flex-1 flex-col'
      }
    >
      {lead && <div className="h-14 shrink-0" />}
      {beside && collapsed && <div data-slot="controls-room" className="h-(--topbar-row) shrink-0" />}
      <Nav
        sections={sections}
        active={active}
        back={back}
        collapsed={collapsed}
        unfold={toggleSidebar}
        head={(wide && !lead) || (beside && !collapsed) ? titleRow : undefined}
        scopeControl={<ScopeSelector variant="side" collapsed={collapsed} active={active} />}
        version={<VersionBadge site={site} collapsed={collapsed} />}
        fold={
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? tc.expand : tc.collapse}
            aria-expanded={!collapsed}
            title={collapsed ? tc.expand : tc.collapse}
            className={`${FOOT_ITEM} shrink-0 justify-center ${collapsed ? 'mx-auto size-8' : 'size-8'}`}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-4 shrink-0" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="size-4 shrink-0" aria-hidden="true" />
            )}
          </button>
        }
      />
    </aside>
  )

  return (
    <div
      className="flex min-h-dvh max-md:min-h-[calc(100dvh-var(--bottom-inset)-1rem)] w-full min-w-0 flex-col bg-background"
      data-slot="admin-layout"
    >
      {lead && (
        <div
          data-slot="admin-lead"
          className="fixed top-0 left-[max(var(--bar-side),var(--row-l))] z-30 flex h-[calc(3.5rem+var(--bar-raise))] items-center pb-px"
          {...titleRow}
        >
          <AdminWindowButtons menu />
        </div>
      )}
      <div className="flex min-w-0 flex-1">
        {host === undefined ? rail : host && createPortal(rail, host)}
        <div className="flex min-w-0 flex-1 flex-col">
          <header
            ref={phoneBar}
            data-stands="frame"
            // Its round button is as big as in the app's own bar (bars.css); nothing in it folds.
            data-fold="0"
            className={`${topBarFrame} md:hidden`}
            {...(phone ? titleRow : {})}
          >
            {bar.on ? (
              <AdminWindowButtons menu={isRow && phone}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setOpen(true)}
                  aria-label={tc.menu}
                  aria-haspopup="dialog"
                  className="size-7 shrink-0 pointer-coarse:size-7"
                >
                  <PanelLeft aria-hidden="true" />
                </Button>
              </AdminWindowButtons>
            ) : inBar && leave ? (
              <BackButton up="/admin" onBack={leave} />
            ) : (
              // The app's own sidebar button (SidebarTrigger), in its place and at its size.
              <button
                type="button"
                // Not by the second press of a double press on Back, which stood here. (The keyboard's has no count.)
                onClick={(e) => (e.detail > 0 && justWentBack()) || setOpen(true)}
                aria-label={tc.menu}
                aria-haspopup="dialog"
                className={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), 'bar-button size-9 shrink-0')}
              >
                <PanelLeft aria-hidden="true" />
              </button>
            )}
            <p ref={name} className="min-w-0 flex-1 truncate text-sm font-medium">
              {current?.label ?? tc.title}
            </p>
          </header>
          <Crumbs
            section={current}
            tab={tab}
            detail={detail}
            row={wide ? titleRow : undefined}
            // Clear of the buttons before it, in the row they share while the sidebar is folded.
            className={
              !bar.on
                ? 'pl-8'
                : lead
                  ? `transition-[margin-left,padding-left] duration-base ease-move motion-reduce:transition-none ${collapsed ? `-ml-16 ${has('menu.popup') ? 'pl-[calc(var(--row-l)+6.75rem)]' : 'pl-[calc(var(--row-l)+4.75rem)]'}` : 'pl-8'}`
                  : 'gap-4 pl-3'
            }
          >
            {bar.on && !phone && !lead && <AdminWindowButtons menu={wide && collapsed} />}
          </Crumbs>
          {banner}
          <div data-slot="admin-main" className={`@container/admin ${ADMIN_MAIN} ${ADMIN_MAX}`}>
            <BarBackContext.Provider value={tell}>{children}</BarBackContext.Provider>
          </div>
        </div>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent
            ref={drawer}
            initialFocus={() => drawer.current?.querySelector<HTMLElement>('nav a') ?? drawer.current}
            side="left"
            showCloseButton
            className="flex flex-col data-[side=left]:w-[min(calc(20rem+var(--safe-left)),calc(100vw-3rem))] gap-0 bg-sidebar p-0 text-sidebar-foreground md:hidden"
          >
            <SheetTitle className="sr-only">{tc.nav}</SheetTitle>
            <Nav
              sections={sections}
              active={active}
              back={back}
              collapsed={false}
              version={<VersionBadge site={site} collapsed={false} />}
              closeRoom
              scopeControl={<ScopeSelector variant="drawer" active={active} onNavigate={picked} />}
              onNavigate={picked}
            />
          </SheetContent>
        </Sheet>
      </div>
    </div>
  )
}

interface Back {
  to: string
  text: string
  press?: (e: MouseEvent) => void
}

// Where the way out of the administration leads: to the page it was entered from, as far down as the person was there;
// with nothing to return to (a link into the administration, a reload of another one), to the space's home.
function wayBack(kept: AdminReturn | null, space: string | undefined, name: string | undefined): Back {
  const urls = space ? spaceUrls(space) : null
  const home = urls ? urls.home() : '/'
  const to = kept?.to ?? home
  const inSpace = !kept || (!!urls && (kept.to === urls.base || kept.to.startsWith(`${urls.base}/`)))
  return {
    to,
    text: name && inSpace ? tc.back(name) : tc.backFallback,
    press: kept
      ? (e: MouseEvent) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
          returnTo(kept, home)
        }
      : undefined,
  }
}

function Nav({
  sections,
  active,
  back,
  collapsed,
  version,
  fold,
  scopeControl,
  closeRoom,
  head,
  onNavigate,
  unfold,
}: {
  sections: NavSection[]
  active: AdminSection | null
  back: Back
  collapsed: boolean
  // The build (a site administrator's only), above the foot's row.
  version?: ReactNode
  // The button that folds the rail; the drawer has none.
  fold?: ReactNode
  // Where the console acts: the card under the brand.
  scopeControl?: ReactNode
  // The drawer's close button sits at the top right, over the brand row: leave it room.
  closeRoom?: boolean
  // The brand row is the window's top row, as tall, with the shell's menu in it.
  head?: { 'data-titlebar-row'?: '' }
  onNavigate?: () => void
  // Opens the folded rail, for the field.
  unfold?: () => void
}) {
  const { path } = useAdminPaths()
  const labelId = useId()
  // In the order they stand. None comes at or above the one under the pointer.
  const all = [undefined, ...NAV_GROUPS.map((g) => g.key)].flatMap((g) => sections.filter((s) => s.group === g))
  const nav = useRef<HTMLElement>(null)
  const { find, choose } = useAdminFind(sections)
  const picked = (hit: Parameters<typeof choose>[0]) => {
    choose(hit)
    onNavigate?.()
  }
  // The field is what a press of the folded rail's button was for.
  const asked = useRef(false)
  const field = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (!asked.current || collapsed) return
    asked.current = false
    field.current?.focus()
  }, [collapsed])
  const hidden = find.searching && find.ready && !collapsed
  const still = useStillUnderPointer(
    nav,
    all.map((s) => s.key),
  )
  const shown = still.flatMap((key) => all.find((s) => s.key === key) ?? [])
  const groups = NAV_GROUPS.map((g) => ({ ...g, sections: shown.filter((s) => s.group === g.key) })).filter(
    (g) => g.sections.length > 0,
  )
  const item = ({ key, label, Icon, badge, tabs }: NavSection) => {
    const on = key === active
    // The section opens at its first page.
    const preload = tabs[0]?.preload
    return (
      <li key={key} data-listed={key}>
        <Link
          to={path(key)}
          onClick={onNavigate}
          onPointerEnter={preload}
          onPointerDown={preload}
          onFocus={preload}
          aria-current={on ? 'page' : undefined}
          title={collapsed ? label : undefined}
          aria-label={collapsed ? (badge ? t.fmt.labeled(label, badge.label) : label) : undefined}
          className={`relative ${RAIL_ITEM} ${collapsed ? RAIL_ICON_ONLY : 'gap-2.5 px-3'} ${on ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground' : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-foreground'}`}
        >
          <Icon aria-hidden="true" className={`size-4 shrink-0 ${on ? 'text-brand' : ''}`} strokeWidth={1.75} />
          {!collapsed && <span className="truncate">{label}</span>}
          <Badge badge={badge} collapsed={collapsed} />
        </Link>
      </li>
    )
  }
  return (
    <>
      <OverList className={`px-2 pb-1 [--fade-ground:var(--sidebar)] ${head ? '' : 'pt-2'}`}>
        <div
          data-slot="admin-brand"
          {...head}
          className={`flex items-center ${head ? 'h-14 pb-px' : 'h-10'} ${collapsed ? 'mx-auto w-10 justify-center md:w-8 pointer-coarse:w-11' : `gap-2 ${head && has('menu.popup') ? 'pl-1' : head || closeRoom ? 'pl-[max(0.75rem,calc(var(--row-l,0px)-0.5rem))]' : 'pl-3'} ${closeRoom ? 'pr-12' : 'pr-3'}`}`}
        >
          {head && !collapsed && <RowMenuButton className="size-7 pointer-coarse:size-7" />}
          <Logo />
          {!collapsed && (
            <>
              <span className="truncate text-sm font-semibold">{t.appName}</span>
              <span
                data-slot="admin-tag"
                className="ml-auto shrink-0 rounded-sm border px-1.5 text-[11px] leading-4 text-muted-foreground"
              >
                {tc.adminTag}
              </span>
            </>
          )}
        </div>
        {scopeControl}
        {collapsed ? (
          <button
            type="button"
            aria-label={tfd.label}
            title={tfd.label}
            data-slot="find-open"
            onClick={() => {
              asked.current = true
              unfold?.()
            }}
            className={`${FOOT_ITEM} mx-auto mt-1 size-8 justify-center`}
          >
            <Search className="size-4 shrink-0" aria-hidden="true" />
          </button>
        ) : (
          <div className="pt-2.5">
            <FindField ref={field} find={find} onChoose={picked} />
          </div>
        )}
      </OverList>
      {/* The list keeps its place under what is found. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ScrollDown
          as="nav"
          ref={nav}
          aria-label={tc.nav}
          className={`scroll-gutter scroll-thin min-h-0 flex-1 py-1.5 pr-2 pl-2 ${hidden ? 'invisible' : ''}`}
        >
          <Rows className="grid gap-0.5 pointer-coarse:gap-0">
            {/* The home stands first, outside every group; the groups follow under their labels. A group none of whose
              sections the person may open is not drawn. On the folded rail the labels are for a screen reader and a thin
              line parts the groups. */}
            {shown.filter((s) => !s.group).map(item)}
            {groups.map((g) => (
              <li
                key={g.key}
                data-slot="nav-group"
                data-group={g.key}
                className={collapsed ? 'mt-1 border-t pt-1' : 'mt-2.5'}
              >
                <p
                  id={`${labelId}-${g.key}`}
                  className={
                    collapsed ? 'sr-only' : 'px-3 pb-0.5 text-[11px] leading-4 font-medium text-muted-foreground'
                  }
                  data-slot="nav-group-label"
                >
                  {g.label}
                </p>
                <Rows aria-labelledby={`${labelId}-${g.key}`} className="grid gap-0.5 pointer-coarse:gap-0">
                  {g.sections.map(item)}
                </Rows>
              </li>
            ))}
          </Rows>
        </ScrollDown>
        {!collapsed && <FindHits find={find} onChoose={picked} scrolls className="absolute inset-0 px-2 py-1.5" />}
      </div>
      <div data-slot="admin-foot" className="grid shrink-0 gap-0.5 border-t p-2">
        {version}
        {/* Back and fold share one row of small items; on the folded rail they stack, as icons. */}
        <div className={collapsed ? 'grid gap-0.5' : 'flex items-center gap-1'}>
          <Link
            to={back.to}
            onClick={(e) => {
              onNavigate?.()
              goUp()
              back.press?.(e)
            }}
            title={collapsed ? back.text : undefined}
            aria-label={back.text}
            className={`${FOOT_ITEM} ${collapsed ? 'mx-auto size-8 justify-center' : 'min-w-0 flex-1 gap-2 px-3'}`}
          >
            <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span className="truncate">{back.text}</span>}
          </Link>
          {fold}
        </div>
      </div>
    </>
  )
}

// The trail along the top of a tablet's and a desktop's page: where the console acts, the section, and the page of the
// section when it has several, or the person's or tenant's name on a detail page. The scope's name stays from a tablet up
// (the rail starts folded there), cut short with the whole name in its title; nothing of it where the selector is not shown.
function Crumbs({
  section,
  tab,
  detail,
  row,
  className,
  children,
}: {
  section: NavSection | undefined
  tab?: string
  detail?: string
  // Its marks where it is the window's top row, and the window's buttons where they start it.
  row?: { 'data-titlebar-row'?: '' }
  className: string
  children?: ReactNode
}) {
  const scope = useCurrentScope()
  const bar = useRef<HTMLElement>(null)
  useScrolledUnder(bar, underWindow)
  const { path } = useAdminPaths()
  const label = section?.label ?? tc.title
  // A page named like its section is the section itself: one crumb.
  const page = tab && tab !== label ? tab : undefined
  const trail: { key: string; label: string; to?: string; scope?: boolean; pending?: boolean }[] = []
  if (scope) trail.push({ key: 'scope', label: scope.name, scope: true, pending: scope.pending })
  trail.push({ key: 'section', label, to: (page || detail) && section ? path(section.key) : undefined })
  if (page) trail.push({ key: 'tab', label: page })
  if (detail) trail.push({ key: 'detail', label: detail })
  return (
    <header
      ref={bar}
      data-slot="admin-topbar"
      data-stands="frame"
      className={`bar-line bar-strip sticky top-0 z-20 hidden h-(--topbar-h) shrink-0 items-center border-b bg-background/85 pt-(--app-top) pr-[max(2rem,var(--clear-r),var(--row-end))] pb-(--topbar-under) backdrop-blur md:flex ${className}`}
      {...row}
    >
      {children}
      <nav aria-label={tc.crumbsLabel} className="min-w-0">
        <Rows as="ol" className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
          {trail.map((c, i) => {
            const last = i === trail.length - 1
            return (
              <Crumb
                key={c.key}
                name={c.pending ? '' : c.label}
                data-crumb={c.key}
                className={`flex min-w-0 items-center gap-1.5 ${c.scope ? 'max-w-36 lg:max-w-56' : ''} ${last ? '' : 'shrink-0'}`}
              >
                {c.pending ? (
                  <Skeleton data-slot="crumb-skeleton" aria-hidden="true" className="h-4 w-24 rounded lg:w-32" />
                ) : c.to ? (
                  <Link
                    to={c.to}
                    className="truncate rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    {c.label}
                  </Link>
                ) : (
                  <span title={c.label} className={`truncate ${last ? 'font-medium text-foreground' : ''}`}>
                    {c.label}
                  </span>
                )}
                {!last && <ChevronRight className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />}
              </Crumb>
            )
          })}
        </Rows>
      </nav>
    </header>
  )
}

// A part of the trail: another name in its place fades in.
function Crumb({ name, ...li }: { name: string } & ComponentProps<'li'>) {
  return <li ref={useChanging<HTMLLIElement>(name)} {...li} />
}

// What waits in a section: it fades in where it comes to a list that is there already, or says something else.
function Badge({ badge, collapsed }: { badge: NavSection['badge']; collapsed: boolean }) {
  const el = useChanging<HTMLSpanElement>(badge?.text ?? '')
  if (!badge) return null
  if (collapsed)
    return (
      <span
        ref={el}
        aria-hidden="true"
        data-slot="nav-badge"
        className="absolute top-1 right-1 size-2 rounded-full bg-danger"
      />
    )
  return (
    <span
      ref={el}
      data-slot="nav-badge"
      title={badge.label}
      className="ml-auto shrink-0 rounded-full bg-danger-soft px-1.5 text-xs leading-5 font-medium text-danger-text tabular-nums"
    >
      <span aria-hidden="true">{badge.text}</span>
      <span className="sr-only">{badge.label}</span>
    </span>
  )
}
