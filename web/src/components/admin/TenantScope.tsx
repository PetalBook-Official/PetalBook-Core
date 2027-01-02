import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { QueryClientProvider, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { UserCog } from 'lucide-react'
import { consoleScopesQuery } from '@/api/admin'
import { keys, useSession } from '@/api/hooks'
import type { ConsoleScope, SessionInfo } from '@/api/types'
import { can, acrossSite, ownTenantOf } from '@/lib/access'
import { HOME_TENANT } from '@/lib/currentTenant'
import { scopedClient } from '@/lib/scopedClient'
import { goUp } from '@/lib/pageMotion'
import { Notice } from '@/components/layout/Notice'
import { adminPath, adminTenantPath, adminUserPath, type AdminSection } from '@/lib/urls'
import { Button } from '@/components/ui/button'
import { tt } from '@/i18n/tenants'

// The console's acting scope (the server's docs/design/3-6-c.md section 5): the whole site (null), or one tenant, in which a site
// administrator acts as that tenant's administrator. Everything under a TenantScope reads and writes through the
// tenant's own QueryClient, whose queries and mutations carry the scope header (lib/adminScope), shows no site-only
// page, builds its links inside the scope, and keeps its own copy of what the server answered, so a list read in one
// scope is never shown in another. What is above it (the tenant's page around its scoped tabs, the console's frame)
// reads through the site's client and never carries the header.

const ScopeContext = createContext<string | null>(null)
// Whether the person is a site administrator, as the site's own session says (inside a scope the session is the scope's,
// which holds no site key).
const SiteAdminContext = createContext(false)
export const useIsSiteAdministrator = (): boolean => useContext(SiteAdminContext)

// The site's own client, which a tenant's scope sits under: what the console's frame reads without the scope (the
// selector's list of scopes).
// The session as a tenant's scope shows it, by the scope's client.
const scopedSessions = new WeakMap<QueryClient, SessionInfo>()

const MainClientContext = createContext<QueryClient | null>(null)
export function useMainClient(): QueryClient {
  const here = useQueryClient()
  return useContext(MainClientContext) ?? here
}

// The tenant whose scope the page is in, null for the whole site.
export const useScope = (): string | null => useContext(ScopeContext)

// The console's addresses, inside the scope the page is in.
export function useAdminPaths() {
  const scope = useScope()
  return useMemo(
    () => ({
      scope,
      path: (section?: AdminSection, tab?: string) => adminPath(section, tab, scope),
      userPath: (id: string, tab?: string) => adminUserPath(id, tab, scope),
    }),
    [scope],
  )
}

// Whether the console acts across the whole site: a site administrator, and not inside a tenant's scope.
export function useAcrossSite(): boolean {
  const scope = useScope()
  return acrossSite(useSession().data?.user) && scope === null
}

// What the caller may do to a person's account. The server asks for the key held across the whole site, so an
// administrator of one organization, the default one too, and a site administrator inside a tenant's scope have none.
// The session lists the keys without where each is held, so it is asked with the site's own key (useAcrossSite).
export function useAccountActs(): { change: boolean; remove: boolean; viewAs: boolean } {
  const me = useSession().data?.user
  const site = useAcrossSite()
  return {
    change: site && can(me, 'tenant.users.manage'),
    remove: site && can(me, 'tenant.users.delete'),
    viewAs: site && can(me, 'tenant.users.viewAs'),
  }
}

// The organization whose console this is: the one whose scope the page is in, else the administrator's own (an address
// without a scope). Null across the site, and in the default organization, which has no memberships. An organization
// manages its memberships only: the accounts are the persons', and the site's administrators act on them.
export function useConsoleOrganization(): string | null {
  const scope = useScope()
  const me = useSession().data?.user
  const tenant = scope ?? (acrossSite(me) ? undefined : ownTenantOf(me)?.id)
  return tenant === undefined || tenant === HOME_TENANT ? null : tenant
}

// Shows its children in a tenant's scope (or, with null, the whole site's): under the tenant's QueryClient, one for
// each tenant (the tabs of its page share it). A write made in it has the site's client read the tenants again.
export function TenantScope({ tenant, children }: { tenant: string | null; children: ReactNode }) {
  const main = useQueryClient()
  const me = useSession().data?.user
  const who = me?.id ?? null
  const siteAdministrator = acrossSite(me)
  const listed = useQuery(consoleScopesQuery, main).data
  const client = useMemo(() => {
    if (tenant === null) return main
    const c = scopedClient(main, tenant, who, keys.tenants)
    const session = main.getQueryData<SessionInfo>(keys.session)
    if (session) {
      // Inside a tenant's scope the person holds what that scope gives them (the keys the list says, else a site
      // administrator's tenant keys: their site keys are set aside there), so what the console offers is what a
      // request in the scope is held to. The scope's own cache keeps it; reading the session again keeps it too.
      const keysHere =
        listed?.find((s) => s.kind === 'tenant' && s.id === tenant)?.permissions ??
        (session.user?.permissions ?? []).filter((k) => !k.startsWith('site.'))
      const here: SessionInfo = session.user
        ? { ...session, user: { ...session.user, siteAdmin: false, permissions: keysHere } }
        : session
      scopedSessions.set(c, here)
      c.setQueryDefaults(keys.session, { queryFn: () => Promise.resolve(scopedSessions.get(c) ?? here) })
      c.setQueryData(keys.session, here)
    }
    return c
  }, [main, tenant, who, listed])
  return (
    <MainClientContext.Provider value={main}>
      <SiteAdminContext.Provider value={siteAdministrator}>
        <ScopeContext.Provider value={tenant}>
          {client === main ? (
            children
          ) : (
            // A mounted query stays with the client it began with, so another tenant's pages are mounted anew.
            <QueryClientProvider key={tenant} client={client}>
              {children}
            </QueryClientProvider>
          )}
        </ScopeContext.Provider>
      </SiteAdminContext.Provider>
    </MainClientContext.Provider>
  )
}

// The one way into a tenant's console as its administrator. Entering asks for no reason (it opens no content, and every
// write in it is audited with the capacity site_admin); if the owner decides it should, the dialog goes here and
// nowhere else.
export function ManageAsButton({
  tenant,
  size,
  variant,
}: {
  tenant: string
  size?: 'sm' | 'default'
  variant?: 'default' | 'outline'
}) {
  return (
    // It may reach 8 px into the page's padding: its words are that much wider than a 320 px phone's column.
    <Button
      render={<Link to={adminPath('users', 'all', tenant)} />}
      nativeButton={false}
      size={size}
      variant={variant}
      className="max-w-[calc(100%+8px)]"
    >
      <UserCog aria-hidden="true" />
      {tt.scope.manageAs}
    </Button>
  )
}

// Whether the console in a tenant's scope says so (ScopeBanner): only where the person acts beyond their own rights there.
// The list of scopes gives the capacity: `tenant_admin` when the organization's own roles give them all they hold in it (no
// bar: it is their console), `site_admin` when some of it is held across the site only (the bar). A scope that is not in
// the list is a site administrator's entry from the organizations' list or the search (the bar); for anyone else it is
// not a place they act in. Until the list is known the answer is the likelier one, which the loading shape draws and the
// console waits for before it shows the page, so the bar is never shown and taken away.
export function bannerExpected(
  listed: readonly ConsoleScope[] | undefined,
  tenant: string,
  siteAdministrator: boolean,
): boolean {
  const here = listed?.find((s) => s.kind === 'tenant' && s.id === tenant)
  if (here) return here.capacity === 'site_admin'
  return siteAdministrator
}

// The notice that the console is in a tenant's scope, with the way out, back to the tenant's page.
export function ScopeBanner({ tenantId, name }: { tenantId: string; name: string | undefined }) {
  const navigate = useNavigate()
  return (
    <Notice
      kind="managing"
      tone="general"
      role="region"
      label={tt.scope.bannerLabel}
      slot="scope-banner"
      icon={<UserCog />}
      text={name ? tt.scope.managing(name) : tt.scope.managingLoading}
      actions={[
        {
          label: tt.scope.exit,
          onClick: () => {
            goUp()
            void navigate(adminTenantPath(tenantId))
          },
        },
      ]}
    />
  )
}
