import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { Check, ChevronsUpDown, Globe } from 'lucide-react'
import { consoleScopesQuery, useTenant, useTenantSearch } from '@/api/admin'
import { useSession } from '@/api/hooks'
import { ownTenantOf } from '@/lib/access'
import { adminPath, type AdminSection } from '@/lib/urls'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tt } from '@/i18n/tenants'
import { useDebounced } from '@/lib/useDebounced'
import { useIsSiteAdministrator, useMainClient, useScope } from './TenantScope'

// The console's scope selector (the server's docs/design/3-6-c.md section 7): where the console acts, the whole site or one of the
// tenants the person administers. A choice is an address (`/admin/...` or `/admin/t/<id>/...`), so a reload, a link and
// the back button keep it, and the console in the new scope reads through that scope's own cache.

// The places the person may act in, as the server lists them (GET /api/admin/scopes). It is a request of the site's
// own client, never sent in a scope (the header is for the requests of a scope, and this route answers the person's own).
export function useConsoleScopes() {
  return useQuery(consoleScopesQuery, useMainClient())
}

interface Choice {
  // 'site' or a tenant's id.
  value: string
  name: string
  sub: string
  // The scope of the address it leads to (null: the console's own, `/admin`).
  to: string | null
}

// How long the typing rests before the server is asked.
const PAUSE_MS = 250

// The choices, and which one the console is in; null when there is nothing to choose or show (someone who administers
// no tenant but one has nothing to choose). A site administrator always has it: their other organisations are not listed
// (there may be thousands), so they are searched for; `search` says so. Their own place, the whole site, is known before the
// list is read, so the control is there from the first draw.
function useChoices(): { choices: Choice[]; current: string; search: boolean } | null {
  const user = useSession().data?.user
  // Asked of the site's own session: inside a tenant's scope the session is the scope's, which holds no site key.
  const site = useIsSiteAdministrator()
  const own = ownTenantOf(user)?.id
  const scope = useScope()
  const listed = useConsoleScopes().data
  // A tenant the site's administrator entered from the tenant list is not in the list: it is shown too, and is the way
  // back.
  const entered = useTenant(scope).data
  if (!listed && !site) return null
  const choices: Choice[] = (listed ?? []).flatMap((s) => {
    if (s.kind === 'site')
      return [{ value: 'site', name: tt.scope.selector.site, sub: tt.scope.selector.siteSub, to: null }]
    if (!s.id) return []
    // A tenant administrator's own tenant is the console without a scope; only a site administrator names it.
    const to = !site && s.id === own ? null : s.id
    return [{ value: s.id, name: s.name ?? s.id, sub: tt.scope.selector.tenantSub, to }]
  })
  if (site && !choices.some((c) => c.value === 'site'))
    choices.unshift({ value: 'site', name: tt.scope.selector.site, sub: tt.scope.selector.siteSub, to: null })
  if (scope !== null && !choices.some((c) => c.value === scope))
    choices.push({ value: scope, name: entered?.name ?? scope, sub: tt.scope.selector.siteSub, to: scope })
  if (!site && (choices.length === 0 || (choices.length === 1 && choices[0].value === 'site'))) return null
  return { choices, current: scope ?? (site ? 'site' : (own ?? '')), search: site }
}

// Where the console acts now, for the trail along the top; null where the selector is not shown (nothing to choose), and
// where the site is the only place there is (a site administrator who has not entered an organisation's scope): the trail
// then starts at the section.
export function useCurrentScope(): { name: string; sub: string; site: boolean } | null {
  const state = useChoices()
  if (!state || (state.choices.length === 1 && state.choices[0].value === 'site')) return null
  const now = state.choices.find((c) => c.value === state.current) ?? state.choices[0]
  return { name: now.name, sub: now.sub, site: now.value === 'site' }
}

// The scope's mark: a globe for the whole site, the first letter of an organisation's name.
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
// is there) that opens a panel to choose from when there is more than one place (or organisations to search for), else
// just the one place. `side` is the sidebar of a tablet and a desktop (`collapsed`: the folded rail shows the mark alone);
// `drawer` is the same control at the top of the phone's menu.
export function ScopeSelector({
  variant,
  collapsed = false,
  active,
  onNavigate,
}: {
  variant: 'side' | 'drawer'
  collapsed?: boolean
  active: AdminSection | null
  onNavigate?: () => void
}) {
  const state = useChoices()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  if (!state) return null
  const { choices, current, search } = state
  const now = choices.find((c) => c.value === current) ?? choices[0]
  const site = now.value === 'site'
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
          {now.name}
        </span>
        <span className="truncate text-xs text-muted-foreground">{now.sub}</span>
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
          className="flex min-w-0 items-center gap-2.5 rounded-lg border bg-background px-2 py-1.5"
        >
          {label}
        </div>
      ),
    )

  return wrap(
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={tt.scope.selector.current(now.name)}
        title={now.name}
        className={
          collapsed
            ? 'mx-auto grid size-10 place-items-center rounded-md outline-none transition-colors hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-sidebar-accent/60 pointer-coarse:size-11'
            : 'flex w-full min-w-0 items-center gap-2.5 rounded-lg border bg-background px-2 py-1.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-accent pointer-coarse:min-h-11'
        }
      >
        {collapsed ? <Avatar name={now.name} site={site} className="size-8" /> : label}
        {!collapsed && <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side={collapsed ? 'right' : 'bottom'}
        className="w-72 max-w-[calc(100vw-1.5rem)] gap-1 p-1.5"
      >
        <ScopePanel
          choices={choices}
          current={now.value}
          search={search}
          onPick={(c) => {
            setOpen(false)
            if (c.value === now.value) return
            onNavigate?.()
            void navigate(adminPath(active ?? undefined, undefined, c.to))
          }}
        />
      </PopoverContent>
    </Popover>,
  )
}

// What is in the open panel: the places the server lists (the site first), and for a site administrator a field above them
// that searches the organisations on the server (the first few whose name or slug holds the text; the listed places that
// match are shown as they are typed). It is the combobox pattern of ARIA 1.2: the focus stays in the field (or, with no
// field, on the list), which names the active option with `aria-activedescendant`. Arrow keys and Home and End move,
// Enter takes the active option, Escape closes the panel.
function ScopePanel({
  choices,
  current,
  search,
  onPick,
}: {
  choices: Choice[]
  current: string
  search: boolean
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
          .map((r) => ({ value: r.id, name: r.name, sub: r.slug, to: r.id }))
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
    <ul
      id={listId}
      role="listbox"
      aria-label={tt.scope.selector.label}
      aria-activedescendant={!search && at >= 0 ? optionId(at) : undefined}
      tabIndex={search ? -1 : 0}
      data-slot="scope-list"
      className="max-h-64 overflow-y-auto rounded-md py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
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
    </ul>
  )
  return (
    <div data-slot="scope-panel" className="grid min-w-0 gap-1" onKeyDown={onKey}>
      {search && (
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
      )}
      {list}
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
