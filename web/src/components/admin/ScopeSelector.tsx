import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { ChevronsUpDown, Globe } from 'lucide-react'
import { consoleScopesQuery, useTenant } from '@/api/admin'
import { useSession } from '@/api/hooks'
import { acrossSite, ownTenantOf } from '@/lib/access'
import { adminPath, type AdminSection } from '@/lib/urls'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { tt } from '@/i18n/tenants'
import { useMainClient, useScope } from './TenantScope'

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

// The choices, and which one the console is in; null when there is nothing to choose or show (a site administrator who
// administers no tenant of their own has only the site).
function useChoices(): { choices: Choice[]; current: string } | null {
  const user = useSession().data?.user
  const site = acrossSite(user)
  const own = ownTenantOf(user)?.id
  const scope = useScope()
  const listed = useConsoleScopes().data
  // A tenant the site's administrator entered from the tenant list is not in the list: it is shown too, and is the way
  // back.
  const entered = useTenant(scope).data
  if (!listed) return null
  const choices: Choice[] = listed.flatMap((s) => {
    if (s.kind === 'site')
      return [{ value: 'site', name: tt.scope.selector.site, sub: tt.scope.selector.siteSub, to: null }]
    if (!s.id) return []
    // A tenant administrator's own tenant is the console without a scope; only a site administrator names it.
    const to = !site && s.id === own ? null : s.id
    return [{ value: s.id, name: s.name ?? s.id, sub: tt.scope.selector.tenantSub, to }]
  })
  if (scope !== null && !choices.some((c) => c.value === scope))
    choices.push({ value: scope, name: entered?.name ?? scope, sub: tt.scope.selector.siteSub, to: scope })
  if (choices.length === 0 || (choices.length === 1 && choices[0].value === 'site')) return null
  return { choices, current: scope ?? (site ? 'site' : (own ?? '')) }
}

// Where the console acts now, for the trail along the top; null where the selector is not shown (nothing to choose).
export function useCurrentScope(): { name: string; sub: string; site: boolean } | null {
  const state = useChoices()
  if (!state) return null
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
// is there) that opens a menu to choose from when there is more than one place, else just the one place. `side` is the
// sidebar of a tablet and a desktop (`collapsed`: the folded rail shows the mark alone); `drawer` is the same control
// at the top of the phone's menu.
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
  if (!state) return null
  const { choices, current } = state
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

  if (choices.length === 1)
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
    <DropdownMenu>
      <DropdownMenuTrigger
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
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side={collapsed ? 'right' : 'bottom'}
        className="w-72 max-w-[calc(100vw-1.5rem)]"
      >
        <DropdownMenuRadioGroup
          aria-label={tt.scope.selector.label}
          value={now.value}
          onValueChange={(v) => {
            const to = choices.find((c) => c.value === v)
            if (!to || to.value === now.value) return
            onNavigate?.()
            void navigate(adminPath(active ?? undefined, undefined, to.to))
          }}
        >
          {choices.map((c) => (
            <DropdownMenuRadioItem key={c.value} value={c.value} title={c.name} className="min-h-10">
              <span className="grid min-w-0">
                <span data-slot="scope-name" className="truncate">
                  {c.name}
                </span>
                <span className="truncate text-xs text-muted-foreground">{c.sub}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>,
  )
}
