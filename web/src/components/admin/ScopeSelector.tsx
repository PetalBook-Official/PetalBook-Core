import { OverList } from '@/components/ui/layerHead'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { Check, ChevronsUpDown, Globe } from 'lucide-react'
import { ApiError } from '@/api/client'
import {
  consoleScopesQuery,
  lastScopesError,
  SWITCHER_FILL_LIMIT,
  useFirstTenants,
  useTenant,
  useTenantSearch,
  useTenantsById,
} from '@/api/admin'
import { useSession } from '@/api/hooks'
import { ownTenantOf } from '@/lib/access'
import { HOME_TENANT } from '@/lib/currentTenant'
import { adminPath, type AdminSection } from '@/lib/urls'
import { Input } from '@/components/ui/input'
import { Arrive, Reveal } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tt } from '@/i18n/tenants'
import { useDebounced } from '@/lib/useDebounced'
import { forgetScopes, rememberScope, useRecentScopes } from './recentScopes'
import { useIsSiteAdministrator, useMainClient, useScope } from './TenantScope'
import { CARD_EDGE } from '@/lib/density'
import { ScrollDown } from '@/components/ui/scroll-down'

// The console's scope selector (the server's docs/design/3-6-c.md section 7): where the console acts, the whole site or one of the
// tenants the person administers. A choice is an address (`/admin/...` or `/admin/t/<id>/...`), so a reload, a link and
// the back button keep it, and the console in the new scope reads through that scope's own cache.

// The places the person may act in, as the server lists them (GET /api/admin/scopes). It is a request of the site's
// own client, never sent in a scope (the header is for the requests of a scope, and this route answers the person's own).
export function useConsoleScopes() {
  return useQuery(consoleScopesQuery, useMainClient())
}

// Whether that list is still waited for, or could not be read. While it is asked for again after a failure the failure
// stays (`isPending` would be true again): the page that says so is not taken away and drawn anew, which would ask
// once more each time it is.
export function useScopesState() {
  const q = useConsoleScopes()
  const failed = q.data === undefined && q.errorUpdateCount > 0
  return {
    data: q.data,
    pending: q.isPending && !failed,
    failed,
    error: failed ? lastScopesError() : undefined,
    trying: failed && q.isFetching,
    retry: () => void q.refetch(),
  }
}

interface Choice {
  // 'site' or a tenant's id.
  value: string
  name: string
  // The line under the name in the list.
  sub: string
  // What the person is there, under the name of the current place.
  here: string
  // The scope of the address it leads to (null: the console's own, `/admin`).
  to: string | null
}

// The scope chosen here draws the console anew, this control with it: the focus is handed to its other self. (On a
// phone the choice closes the drawer, and the page takes the focus.)
let refocus = false
let chosen: { value: string; name: string } | null = null
const hand = (choice: { value: string; name: string }) => {
  chosen = { value: choice.value, name: choice.name }
  refocus = true
  setTimeout(() => (refocus = false), 1000)
}

// How long the typing rests before the server is asked.
const PAUSE_MS = 250

// The choices, and which one the console is in; null when there is nothing to choose or show (someone who administers
// no tenant but one has nothing to choose). In order: the whole site, then the places the server lists (the default
// organization, the server's own, first), then the organizations this person entered lately on this device, then for a
// site administrator the first organizations by name, up to SWITCHER_FILL_LIMIT organizations in all; the rest are
// searched for (`search`). The site administrator's own place, the whole site, is known before anything is read, so the
// control is there from the first draw. What is past the listed places is shown only once all of it is read
// (`pending` until then), so no row is shown and then moved or taken away.
function useChoices(): { choices: Choice[]; current: string; search: boolean; pending: boolean } | null {
  const user = useSession().data?.user
  // Asked of the site's own session: inside a tenant's scope the session is the scope's, which holds no site key.
  const site = useIsSiteAdministrator()
  const own = ownTenantOf(user)?.id
  const me = user?.id
  const scope = useScope()
  const main = useMainClient()
  const scopes = useConsoleScopes()
  const listed = scopes.data
  // A tenant the site's administrator entered from the tenant list is not in the list: it is shown too, and is the way
  // back.
  const entered = useTenant(scope).data
  // The places entered lately, on this device: the one entered now goes first.
  const recent = useRecentScopes(me)
  useEffect(() => {
    if (scope !== null) rememberScope(me, scope)
  }, [me, scope])
  const listedIds = useMemo(() => new Set((listed ?? []).flatMap((s) => (s.id ? [s.id] : []))), [listed])
  // A site administrator's remembered places are read by id (the site's client: never in a scope); anyone else's are
  // the listed ones, and the others are no longer theirs.
  const unknown = site ? recent.filter((id) => !listedIds.has(id)) : []
  const named = useTenantsById(unknown, main)
  const fill = useFirstTenants(site, main)
  const gone = unknown.filter(
    (_, i) => named[i]?.error instanceof ApiError && (named[i]?.error as ApiError).status === 404,
  )
  const goneKey = (!site && listed ? recent.filter((id) => !listedIds.has(id)) : gone).join(',')
  useEffect(() => {
    if (goneKey === '') return
    forgetScopes(me, goneKey.split(','))
  }, [me, goneKey])

  if (!listed && !site) return null
  const choices: Choice[] = []
  const has = (id: string) => choices.some((c) => c.value === id)
  if (site || listed?.some((s) => s.kind === 'site'))
    choices.push({
      value: 'site',
      name: tt.scope.selector.site,
      sub: tt.scope.selector.siteSub,
      here: tt.scope.selector.siteSub,
      to: null,
    })
  for (const s of listed ?? []) {
    if (s.kind !== 'tenant' || !s.id || has(s.id)) continue
    const here = s.capacity === 'site_admin' ? tt.scope.selector.siteSub : tt.scope.selector.tenantSub
    // A tenant administrator's own tenant is the console without a scope; only a site administrator names it.
    const to = !site && s.id === own ? null : s.id
    choices.push({
      value: s.id,
      name: s.name ?? s.id,
      sub: s.id === HOME_TENANT ? tt.scope.selector.defaultSub : tt.scope.selector.tenantSub,
      here,
      to,
    })
  }
  // The place the console is in, where the list does not hold it: first of the remembered ones, which it is.
  if (scope !== null && !has(scope))
    choices.push({
      value: scope,
      // Until it is read, the name it was chosen by.
      name: entered?.name ?? (chosen?.value === scope ? chosen.name : scope),
      sub: entered?.slug ?? '',
      here: tt.scope.selector.siteSub,
      to: scope,
    })
  const pending =
    site && (scopes.isPending || fill.isPending || named.some((q) => q.isPending && q.fetchStatus !== 'idle'))
  if (site && !pending) {
    const orgs = () => choices.filter((c) => c.value !== 'site').length
    unknown.forEach((id, i) => {
      const t = named[i]?.data
      if (t && !has(id)) choices.push({ value: id, name: t.name, sub: t.slug, here: tt.scope.selector.siteSub, to: id })
    })
    for (const t of fill.data?.items ?? []) {
      if (orgs() >= SWITCHER_FILL_LIMIT) break
      if (has(t.id)) continue
      choices.push({
        value: t.id,
        name: t.name,
        sub: t.id === HOME_TENANT ? tt.scope.selector.defaultSub : t.slug,
        here: tt.scope.selector.siteSub,
        to: t.id,
      })
    }
  }
  if (!site && (choices.length === 0 || (choices.length === 1 && choices[0].value === 'site'))) return null
  return { choices, current: scope ?? (site ? 'site' : (own ?? '')), search: site, pending }
}

// Where the console acts now, for the trail along the top; null where the selector is not shown (nothing to choose): the
// trail then starts at the section. A site administrator always has the whole site and the default organization, so their
// trail starts at the place from the first drawing, without waiting for the list; `pending` is a place whose name is not
// read yet (an organization entered from the tenant list), which the trail keeps a placeholder for.
export function useCurrentScope(): { name: string; sub: string; site: boolean; pending?: boolean } | null {
  const state = useChoices()
  const site = useIsSiteAdministrator()
  const scope = useScope()
  if (site && scope === null) return { name: tt.scope.selector.site, sub: tt.scope.selector.siteSub, site: true }
  if (!state || (state.choices.length === 1 && state.choices[0].value === 'site')) return null
  const now = state.choices.find((c) => c.value === state.current) ?? state.choices[0]
  return {
    name: now.name,
    sub: now.here,
    site: now.value === 'site',
    pending: now.value === scope && now.name === scope,
  }
}

// The scope's mark: a globe for the whole site, the first letter of an organization's name.
function Avatar({ name, site, className }: { name: string; site: boolean; className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-md bg-brand/10 font-semibold text-brand ${className}`}
    >
      {site ? <Globe className="size-4" strokeWidth={1.75} /> : ([...name.trim()][0]?.toUpperCase() ?? '?')}
    </span>
  )
}

// The selector, a card under the brand at the top of the sidebar: the current scope (its mark, its name, what the person
// is there) that opens a panel to choose from when there is more than one place (or organizations to search for), else
// just the one place. `side` is the sidebar of a tablet and a desktop (`collapsed`: the folded rail shows the mark alone);
// `drawer` is the same control at the top of the phone's menu.
// With nothing to choose or show there is none.
interface ControlProps {
  variant: 'side' | 'drawer'
  collapsed?: boolean
  active: AdminSection | null
  onNavigate?: () => void
}
export function ScopeSelector(props: ControlProps) {
  const state = useChoices()
  return <Reveal open={state !== null}>{state && <Control state={state} {...props} />}</Reveal>
}

function Control({
  state,
  variant,
  collapsed = false,
  active,
  onNavigate,
}: ControlProps & { state: NonNullable<ReturnType<typeof useChoices>> }) {
  const scope = useScope()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  // Takes the focus when the control that was just used to choose a scope has been drawn anew for that scope.
  const take = useCallback(
    (el: HTMLButtonElement | null) => {
      if (el && refocus && variant === 'side') {
        refocus = false
        el.focus({ preventScroll: true })
      }
    },
    [variant],
  )
  const { choices, current, search, pending } = state
  const now = choices.find((c) => c.value === current) ?? choices[0]
  const site = now.value === 'site'
  // A place entered by its address, whose name is not read yet: room for it, not its id.
  const unnamed = now.value === scope && now.name === scope
  const wrap = (children: React.ReactNode) => (
    <div data-slot={variant === 'side' ? 'scope-side' : 'scope-drawer'} className="pt-1">
      {children}
    </div>
  )
  const label = (
    <>
      <Avatar name={now.name} site={site} className="size-8" />
      <span className="grid min-w-0 flex-1 text-left leading-tight">
        <span data-slot="scope-current" className="truncate text-sm font-medium">
          {unnamed ? <Skeleton aria-hidden="true" className="my-0.5 h-3.5 w-24 rounded" /> : <span>{now.name}</span>}
        </span>
        <span className="truncate text-xs text-muted-foreground">{now.here}</span>
      </span>
    </>
  )

  if (choices.length === 1 && !search)
    return wrap(
      collapsed ? (
        <div
          role="group"
          aria-label={`${tt.scope.selector.label}: ${now.name}`}
          title={now.name}
          className="mx-auto grid size-10 place-items-center"
        >
          <Avatar name={now.name} site={site} className="size-8" />
        </div>
      ) : (
        <div
          role="group"
          aria-label={tt.scope.selector.label}
          title={now.name}
          className={`flex min-w-0 items-center gap-2.5 rounded-lg border bg-background px-2 py-1.5 ${CARD_EDGE}`}
        >
          {label}
        </div>
      ),
    )

  return wrap(
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        ref={take}
        aria-label={tt.scope.selector.current(now.name)}
        title={now.name}
        className={
          collapsed
            ? 'mx-auto grid size-10 place-items-center rounded-md outline-none transition-colors hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-sidebar-accent/60 pointer-coarse:size-11'
            : `flex w-full min-w-0 items-center gap-2.5 rounded-lg border bg-background px-2 py-1.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-accent pointer-coarse:min-h-11 ${CARD_EDGE}`
        }
      >
        {collapsed ? <Avatar name={now.name} site={site} className="size-8" /> : label}
        {!collapsed && <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
      </PopoverTrigger>
      <PopoverContent align="start" side={collapsed ? 'right' : 'bottom'} className="w-72 gap-1 rounded-lg p-1.5">
        <ScopePanel
          choices={choices}
          current={now.value}
          search={search}
          pending={pending}
          onPick={(c) => {
            setOpen(false)
            if (c.value === now.value) return
            onNavigate?.()
            hand(c)
            void navigate(adminPath(active ?? undefined, undefined, c.to))
          }}
        />
      </PopoverContent>
    </Popover>,
  )
}

// What is in the open panel: the places of useChoices (the site first), and for a site administrator a field above them
// that searches the organizations on the server (the first few whose name or slug holds the text; the places shown that
// match are kept as they are typed). While the places past the listed ones are read, one line of the same height as a
// row says so where they will be. It is the combobox pattern of ARIA 1.2: the focus stays in the field (or, with no
// field, on the list), which names the active option with `aria-activedescendant`. Arrow keys and Home and End move,
// Enter takes the active option, Escape closes the panel.
function ScopePanel({
  choices,
  current,
  search,
  pending,
  onPick,
}: {
  choices: Choice[]
  current: string
  search: boolean
  pending: boolean
  onPick: (c: Choice) => void
}) {
  const uid = useId()
  const listId = `${uid}-list`
  const [typed, setTyped] = useState('')
  const q = useDebounced(typed.trim(), PAUSE_MS)
  const found = useTenantSearch(q, search && q !== '', useMainClient())
  const needle = typed.trim().toLowerCase()
  const listed = needle ? choices.filter((c) => c.name.toLowerCase().includes(needle)) : choices
  // The rows the server found are for the text they were asked for: while the typing has moved on (the pause, the answer on its
  // way) or what is on show is the answer to the text before, none of them is shown or can be taken.
  const settled = typed.trim() === q && !found.isPlaceholderData && !found.isFetching
  const rows: Choice[] =
    search && q !== '' && settled
      ? (found.data?.items ?? [])
          .filter((r) => !choices.some((c) => c.value === r.id))
          .map((r) => ({ value: r.id, name: r.name, sub: r.slug, here: tt.scope.selector.siteSub, to: r.id }))
      : []
  const options = [...listed, ...rows]
  const [moved, setMoved] = useState<number | null>(null)
  // Until the arrow keys or the pointer move it, the active option is the current place (nothing typed) or the first match.
  const start = needle
    ? 0
    : Math.max(
        0,
        options.findIndex((o) => o.value === current),
      )
  const at = options.length === 0 ? -1 : Math.min(moved ?? start, options.length - 1)
  const optionId = (i: number) => `${uid}-opt-${i}`
  const waiting = search && needle !== '' && !settled
  const failed = search && q !== '' && found.isError
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (options.length === 0) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setMoved(((((at < 0 ? 0 : at) + step) % options.length) + options.length) % options.length)
    } else if (e.key === 'Home' || e.key === 'End') {
      if (options.length === 0) return
      e.preventDefault()
      setMoved(e.key === 'Home' ? 0 : options.length - 1)
    } else if (e.key === 'Enter' && at >= 0) {
      e.preventDefault()
      onPick(options[at])
    }
  }
  const said = failed
    ? tt.settings.pickFailed
    : waiting
      ? tt.settings.pickLoading
      : tt.settings.pickResults(options.length)
  const list = (
    <ScrollDown
      as="ul"
      id={listId}
      role="listbox"
      aria-label={tt.scope.selector.label}
      aria-activedescendant={!search && at >= 0 ? optionId(at) : undefined}
      tabIndex={search ? -1 : 0}
      data-slot="scope-list"
      className="max-h-64 rounded-md py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {options.map((c, i) => (
        <li
          key={c.value}
          id={optionId(i)}
          role="option"
          aria-selected={c.value === current}
          data-value={c.value}
          data-active={i === at ? '' : undefined}
          title={c.sub && c.value !== 'site' ? `${c.name} (${c.sub})` : c.name}
          className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm data-[active]:bg-muted pointer-coarse:min-h-11"
          // Pressing an option must not take the focus from the field.
          onMouseDown={(e) => e.preventDefault()}
          onMouseMove={() => i !== at && setMoved(i)}
          onClick={() => onPick(c)}
        >
          <Check className={`size-4 shrink-0 ${c.value === current ? '' : 'invisible'}`} aria-hidden="true" />
          <span className="grid min-w-0 flex-1">
            <span data-slot="scope-name" className="truncate">
              {c.name}
            </span>
            <span className="truncate text-xs text-muted-foreground">{c.sub}</span>
          </span>
        </li>
      ))}
    </ScrollDown>
  )
  return (
    // (No box of its own: in a low window the list gets shorter, and the field stays.)
    <div data-slot="scope-panel" className="contents" onKeyDown={onKey}>
      {search && (
        <OverList>
          <Input
            role="combobox"
            aria-label={tt.scope.selector.search}
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={at >= 0 ? optionId(at) : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder={tt.scope.selector.search}
            value={typed}
            className="h-10 pointer-coarse:h-11 lg:h-8"
            onChange={(e) => {
              setTyped(e.target.value)
              setMoved(null)
            }}
          />
        </OverList>
      )}
      {list}
      <Arrive
        waiting={
          pending &&
          !needle && (
            <p
              data-slot="scope-loading"
              aria-hidden="true"
              className="flex min-h-12 items-center px-2 text-xs text-muted-foreground"
            >
              {tt.scope.selector.loadingMore}
            </p>
          )
        }
      />
      <div role="status" data-slot="scope-status" className="sr-only">
        {search ? said : ''}
      </div>
      {search && options.length === 0 && !waiting && !failed && needle !== '' && (
        <p data-slot="scope-none" className="px-2 py-1.5 text-sm text-muted-foreground">
          {tt.settings.pickNone}
        </p>
      )}
      {failed && <p className="px-2 py-1.5 text-sm text-danger-text">{tt.settings.pickFailed}</p>}
      {search && !needle && (
        <p data-slot="scope-hint" className="border-t px-2 pt-1.5 pb-1 text-xs text-muted-foreground">
          {tt.scope.selector.searchHint}
        </p>
      )}
      {found.data?.next && rows.length > 0 && !failed && (
        <p data-slot="scope-more" className="border-t px-2 py-1.5 text-xs text-muted-foreground">
          {tt.settings.pickMore}
        </p>
      )}
    </div>
  )
}
