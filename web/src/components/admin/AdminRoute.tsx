import { Fragment, type ReactNode } from 'react'
import { Navigate, useLocation, type NavigateProps } from 'react-router'
import { useHoldCover } from '@/components/ui/cover'
import { useOpening } from '@/components/ui/motion'
import { sliding } from '@/components/ui/slide'
import { isKnown, isOn, SITE_PLACE, usePresence } from '@/lib/known'
import { drawnPage } from '@/lib/pageMotion'
import { shapeOfPath, TENANTS_TABS } from './adminShapes'
import { adminTenantPath } from '@/lib/urls'
import { TriangleAlert } from 'lucide-react'
import { ApiError } from '@/api/client'
import { useReportsOverdue, useSiteSettings, useTenant, useTenantOverview, useUserRow } from '@/api/admin'
import { useSession } from '@/api/hooks'
import { useAnyGuestTexts } from '@/api/guests'
import { useApprovals } from '@/api/safeguards'
import { useTenant as usePlace } from '@/components/layout/TenantProvider'
import { AdminContentSkeleton, AdminPagePlaceholder } from '@/components/skeletons'
import { ErrorState } from '@/components/common'
import { NoAdministration } from './AdminGate'
import { acrossSite, administers, can, ownTenantOf } from '@/lib/access'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { AdminLayout } from './AdminLayout'
import { chunk } from '@/lib/chunk'
import { useAdminAnnouncement } from '@/api/announcements'
import { tan } from '@/i18n/announcements'
import { DefaultSettings } from './DefaultSettings'
import { AdminPage } from './AdminPage'
import { emergencyNav, HOME_KEYS, NAV, navFor, type NavSection, type NavTab } from './adminNav'
import { useConsoleFeature } from './useConsoleFeature'
import { useThirdPartyShown } from './thirdParty/held'
import { useRolesAccess } from './roles/useRolesAccess'
import { useScopesState } from './ScopeSelector'
import { newAddress, newTenantAddress } from './settings/oldAddress'
import { hasOrgSettingsTab, useSettingsShown } from './settings/present'

// An announcement's page is a chunk of its own, as the other large pages are.
const AnnouncementPage = chunk<{ id: string }>(() =>
  import('./announcements/AnnouncementPage').then((m) => ({ default: m.AnnouncementPage })),
)

// The server counts overdue reports up to here, which stands for this many or more.
const OVERDUE_MAX = 100

// The tenant made with the server: its people are no organization's (their spaces are their own).
const DEFAULT_TENANT_ID = '0000000000'
import { bannerExpected, ScopeBanner, TenantScope, useAdminPaths, useConsoleOrganization } from './TenantScope'
import { useBackToList, useListEntries } from './listBack'
import { TenantPage } from './TenantPage'
import { PersonPage } from './users/PersonPage'
import { CARD_EDGE } from '@/lib/density'

// A redirect passes through an empty page: a copy that lies over it from the crossing into the administration stays.
function Redirect(props: NavigateProps) {
  useHoldCover(true)
  return <Navigate {...props} />
}

// A person's or an organization's own page, and the list it was opened from, take each other's place with a
// fade; on a phone as every page (ui/slide).
function Arriving({ of, children }: { of: string; children: ReactNode }) {
  return (
    <div ref={useOpening<HTMLDivElement>(of, undefined, () => sliding() || drawnPage())}>
      <Fragment key={of}>{children}</Fragment>
    </div>
  )
}

// The list of the places the person administers could not be read.
function ScopesFailed() {
  const { trying, retry, error } = useScopesState()
  return (
    <div className={`transition-opacity duration-fast ${trying ? 'opacity-60' : ''}`}>
      <ErrorState place="list" message={tc.scopesFailed} onRetry={retry} error={error} />
    </div>
  )
}

// The administration: the sidebar's sections, each with the pages along its top, and a page of its own for each person.
// It is a route of its own, loaded only when an administrator goes there (see the gate in App.tsx), and everything on
// it is an endpoint only administrators may call. The address is `/admin/<section>/<tab>` or `/admin/user/<id>/<tab>`;
// the older `/admin/manage`, `/admin/recycle`, `/admin/access` and `/admin/usage` open in their new place.
//
// A site administrator may manage one tenant as its administrator: the same console under `/admin/t/<id>/...`, in that
// tenant's scope (the server's docs/design/3-6-c.md section 5): the same pages a tenant's administrator has, every request carrying
// the scope header, and a bar on top that says so and leads out. A tenant's own page for the site is
// `/admin/tenants/<id>/<tab>`.
export default function AdminRoute() {
  const { pathname } = useLocation()
  const parts = pathname
    .split('/')
    .filter(Boolean)
    .slice(1)
    .map((s) => decodeURIComponent(s))
  const scoped = parts[0] === 't' && parts[1] !== undefined
  const scope = scoped ? parts[1] : null
  const rest = scoped ? parts.slice(2) : parts
  const user = useSession().data?.user
  const siteUser = acrossSite(user)
  const scopes = useScopesState()
  // A session that holds an organization by its emergency proof has that organization's console and no other: the list
  // of places it may administer is not open to it, so the address is the organization's own.
  const forced = usePlace().emergency?.tenant ?? null
  if (forced !== null && scope !== forced)
    return <Redirect to={['/admin', 't', encodeURIComponent(forced), ...(scoped ? rest : parts)].join('/')} replace />
  // Who is not a site administrator may enter the scope of a tenant they hold a role in besides their own (the list
  // of scopes says which); their own tenant is their console already, and any other is an address that leads there.
  if (scope !== null && !siteUser && forced === null) {
    if (scopes.pending) return <AdminPagePlaceholder shape={shapeOfPath(pathname)} />
    // Without the list it is not known whether they may: the page says so, and nothing leads elsewhere.
    if (scopes.failed)
      return (
        <AdminLayout sections={[]} active={null}>
          <ScopesFailed />
        </AdminLayout>
      )
    // Their own tenant is their console without a scope only while they administer it: someone who holds a role
    // there and administers it only through the list of scopes stays in the scope (the other way, to "/admin", would
    // send them straight back here: a loop that never settles).
    const own = scope === ownTenantOf(user)?.id
    const listed = scopes.data?.some((s) => s.kind === 'tenant' && s.id === scope)
    if (!listed || (own && administers(user))) return <Redirect to={['/admin', ...rest].join('/')} replace />
  }
  // Someone who administers nothing in their own tenant, only others (a role there), lands in the first of them.
  if (scope === null && !administers(user)) {
    if (scopes.pending) return <AdminPagePlaceholder shape={shapeOfPath(pathname)} />
    // Without the list it is not known whether they may: the page says so, and nothing leads elsewhere.
    if (scopes.failed)
      return (
        <AdminLayout sections={[]} active={null}>
          <ScopesFailed />
        </AdminLayout>
      )
    const first = scopes.data?.find((s) => s.kind === 'tenant' && s.id)
    if (first?.id) return <Redirect to={['/admin', 't', encodeURIComponent(first.id), ...rest].join('/')} replace />
  }
  return (
    <TenantScope tenant={scope}>
      <Console scope={scope} segments={rest} siteUser={siteUser} />
    </TenantScope>
  )
}

function Console({ scope, segments, siteUser }: { scope: string | null; segments: string[]; siteUser: boolean }) {
  const [first, second, third] = segments
  const { search, pathname } = useLocation()
  const { path } = useAdminPaths()
  // A site administrator acting in a tenant: asked of the site's own session (inside the scope the session is the scope's).
  const actsAsSite = siteUser
  const site = actsAsSite && scope === null
  const tenant = useTenant(scope)
  const scopes = useScopesState()
  const me = useSession().data?.user
  const ownTenant = ownTenantOf(me)
  const ownTenantName = ownTenant?.name
  // An organization's console: a tenant's (its own administrator's, or a site administrator's in its scope), not the
  // default tenant's, which is no organization.
  // The default organization's console: a site administrator's in its scope, or its own administrator's.
  const inDefault = !site && (scope ?? ownTenant?.id) === DEFAULT_TENANT_ID
  const org = useConsoleOrganization() !== null
  // The page of third-party apps and tokens is not there for an organization's administrator while both are off above.
  const thirdParty = useThirdPartyShown(
    site ? undefined : (scope ?? ownTenant?.id),
    !actsAsSite && can(me, 'tenant.tokens.read'),
  )
  const thirdPartyAsked = first === 'security' && (second === undefined || second === 'access')
  // At its own address a remembered "off" decides nothing: the server's answer does.
  const thirdPartyListed = isOn(thirdParty.page) || (thirdPartyAsked && isOn(thirdParty.told))
  // A session that holds the organization by its emergency proof is offered its administration only.
  const holding = usePlace().emergency !== null
  // An organization's page of a section's settings is there only with a line on it.
  const settingsShown = useSettingsShown(
    org && can(me, 'tenant.settings.read') ? (scope ?? ownTenant?.id) : undefined,
    holding,
  )
  // A former address (settings/oldAddress.ts) is on its way to where its settings stand now: what is listed there is
  // asked for in its place. (A person's page and an organization's are never former addresses.)
  const moved =
    first === 'user' || (first === 'tenants' && second !== undefined && !TENANTS_TABS.includes(second))
      ? null
      : newAddress(first, second, search, { site, asDefault: inDefault })
  const wanted = moved && !moved.tenant ? { section: moved.section, tab: moved.tab } : { section: first, tab: second }
  const settingsAsked =
    org && hasOrgSettingsTab(wanted.section) && (wanted.tab === undefined || wanted.tab === 'settings')
  const settingsListed = (section: string) => {
    if (!org || !hasOrgSettingsTab(section)) return true
    const shown = settingsShown(section)
    // At its own address a remembered "off" decides nothing: the server's answer does.
    return isOn(shown.page) || (settingsAsked && section === wanted.section && isOn(shown.told))
  }
  // The audit log is the console's tenant's only while the site gives it (features.tenantAudit): a tenant's own
  // administrator's, and a site administrator's in that tenant's scope; the whole site's console always has it.
  // Until it is known to be on it is not listed (nothing is listed and then taken away); an address of it waits for the
  // server's own answer.
  const auditFeature = useConsoleFeature('features.tenantAudit')
  const auditOff = !isOn(auditFeature.shown) && !site
  // The roles page is the organization's, while roles are on and the person may read them.
  const roles = useRolesAccess()
  // The home is for whoever holds a key that opens one of its blocks (what the route admits, inside this scope), and
  // never for an emergency proof, which does not reach it.
  // The site's list of requests to join is a page only while the site holds new members for approval.
  const siteSettings = useSiteSettings(site && first === 'users')
  const requestsOn = isOn(
    usePresence(
      'registration.approval',
      siteSettings.data &&
        siteSettings.data.settings.find((x) => x.key === 'registration.approval')?.site.value === true,
      SITE_PLACE,
    ),
  )
  // The texts of guests are a page while a space holds any; its own address stays open when the last one goes.
  const guestTexts = usePresence(
    'guests.held',
    useAnyGuestTexts(site && can(me, 'site.storage.manage')),
    site ? SITE_PLACE : null,
  )
  const guestTextsOn = isOn(guestTexts) || (first === 'spaces' && second === 'guests')
  // The requests that wait for this administrator, counted while the users pages are open.
  const approvals = useApprovals(first === 'users' && (can(me, 'tenant.users.viewAs') || can(me, 'tenant.data.export')))
  const waiting = approvals.data?.approvals.length ?? 0
  const homeOn = !holding && HOME_KEYS.some((k) => can(me, k))
  const sections = (holding ? emergencyNav : (s: NavSection[]) => s)(
    navFor(site, org, inDefault)
      .filter((s) => (s.key !== 'roles' || roles.available) && (s.key !== 'home' || homeOn))
      .map((s) => ({
        ...s,
        // The default organization has no settings of its own (its people follow the site's): in its console, in its
        // scope or its own administrator's, the section is one page that says so (and leads a site administrator to
        // the site's).
        tabs: (inDefault && s.key === 'settings'
          ? siteUser
            ? DEFAULT_SETTINGS_TABS
            : DEFAULT_SETTINGS_TABS_OWN
          : s.tabs
        )
          .filter(
            (x) =>
              !(inDefault && x.ownLayer) &&
              (x.needs === undefined || can(me, x.needs)) &&
              (x.needsAny === undefined || x.needsAny.some((k) => can(me, k))) &&
              (s.key !== 'users' || x.key !== 'requests' || requestsOn) &&
              (s.key !== 'spaces' || x.key !== 'guests' || guestTextsOn) &&
              (s.key !== 'security' || x.key !== 'access' || thirdPartyListed) &&
              (s.key !== 'audit' || x.key !== 'audit' || !auditOff) &&
              (x.key !== 'settings' || settingsListed(s.key)),
          )
          // The number waiting for this administrator, on the approvals tab.
          .map((x) =>
            s.key === 'users' && x.key === 'approvals' && waiting > 0 ? { ...x, label: `${x.label} (${waiting})` } : x,
          ),
      }))
      // A section whose pages the person holds no key for (the feedback's) is not offered.
      .filter((s) => s.tabs.length > 0)
      // Where a section's own address is a former one, its item leads to the first tab the person has.
      .map((s) =>
        newAddress(s.key, undefined, '', { site, asDefault: inDefault })
          ? { ...s, to: path(s.key, s.tabs[0]!.key) }
          : s,
      )
      // Sign-in and security with only the page of third-party apps and tokens left is that page, by its name.
      .map((s) =>
        s.key === 'security' && s.tabs.length === 1 && s.tabs[0]!.key === 'access'
          ? { ...s, label: s.tabs[0]!.label }
          : s,
      ),
  )
  // How many open reports are past their time, at the item of the section (the list's own count, asked with one row).
  const overdue = useReportsOverdue(sections.some((s) => s.tabs.some((x) => x.key === 'reports'))).data ?? 0
  const person = first === 'user' && second !== undefined
  // A tenant's own page: `/admin/tenants/<id>/<tab>`; the section's own pages are tenants, plans and domains.
  const ofTenant = site && first === 'tenants' && second !== undefined && !TENANTS_TABS.includes(second)
  // One announcement's own page: `/admin/announcements/<id>`.
  const ofAnnouncement = site && first === 'announcements' && second !== undefined && second !== 'announcements'
  // The console's own address is the home (when it is offered); the first section otherwise.
  const section = person ? sections.find((s) => s.key === 'users') : sections.find((s) => s.key === (first ?? 'home'))
  const tabs = section?.tabs ?? []
  const detailed = person || ofTenant
  useListEntries(detailed)
  const toList = useBackToList(person ? 'users' : 'tenants')
  // What the address needs is still being read: the frame is drawn with what is known and only the content waits.
  // What leads elsewhere, and what is not there, are decided once the answers are. Without the list of places it is not
  // known what the person holds in this one: the page says so in place of its content.
  const failed = scope !== null && scopes.failed
  const reading =
    failed ||
    // (An answer that failed is one too: it is asked for again beside the page, not in place of it.)
    (scope !== null && !tenant.isFetched) ||
    (!section && first === 'roles' && roles.pending) ||
    (first === 'audit' &&
      (second === undefined || second === 'audit') &&
      !section?.tabs.some((x) => x.key === 'audit') &&
      !isKnown(auditFeature.told)) ||
    (thirdPartyAsked && !thirdPartyListed && !isKnown(thirdParty.told)) ||
    (settingsAsked &&
      can(me, 'tenant.settings.read') &&
      (wanted.tab === 'settings' || !sections.some((s) => s.key === wanted.section)) &&
      !sections.some((s) => s.key === wanted.section && s.tabs.some((x) => x.key === 'settings')) &&
      !isKnown(settingsShown(wanted.section).told)) ||
    (site && first === 'users' && second === 'requests' && siteSettings.isPending)
  // A section that is not listed yet is named all the same.
  const unlisted = reading ? NAV.find((s) => s.key === first) : undefined
  const named =
    section ??
    (unlisted && !actsAsSite && unlisted.key === 'security'
      ? { ...unlisted, label: tc.tabs.security.access }
      : unlisted)
  // The names for the trail of a detail page: the same queries the page itself reads, so no further request.
  const personRow = useUserRow(second ?? '', person)
  const tenantRow = useTenantOverview(second ?? '', ofTenant)
  // The frame is one width for every page; a page that is a form keeps its own readable width inside it.
  const tab = person || ofTenant || ofAnnouncement ? undefined : (tabs.find((x) => x.key === second) ?? tabs[0])
  const announced = useAdminAnnouncement(second ?? '', ofAnnouncement)
  const announcedTitle = announced.data ? announced.data.texts[announced.data.lang]?.title || tan.list.untitled : ''
  useDocumentTitle(
    `${(person || ofTenant ? named?.label : tab && tabs.length > 1 && tab.label !== named?.label ? `${tab.label} · ${named?.label}` : named?.label) ?? tc.title} · ${tc.title} · ${t.appName}`,
  )

  // A tenant that is not there (or not this person's to manage) is an address that does not exist.
  if (scope !== null && tenant.isError && tenant.error instanceof ApiError && tenant.error.status === 404)
    return <NoAdministration />
  // As any address that leads nowhere, by the server's own answer alone.
  if (thirdParty.gone && thirdPartyAsked && (second === 'access' || !section)) return <NoAdministration />
  // In a scope, not even the sections are known before the list of places is.
  if (scope !== null && scopes.pending)
    return <AdminPagePlaceholder shape={{ ...shapeOfPath(pathname), scoped: false }} />
  // Where a redirect may lead: a tab listed for this person; else the first of its section, else the first page they
  // have. Never to an address that leads on again, so nobody is sent twice or back and forth.
  const listed = (key: string | undefined, tabKey?: string) => {
    const s = sections.find((x) => x.key === key) ?? sections[0]
    const to = s?.tabs.find((x) => x.key === tabKey) ?? s?.tabs[0]
    if (!s || !to) return path()
    // A section's own address is its first tab's, unless that address is a former one.
    return to === s.tabs[0] ? (s.to ?? path(s.key)) : path(s.key, to.key)
  }
  if (!reading && sections.length === 0) return <NoAdministration />
  // A former address leads to where its settings stand now, where that is listed for this person.
  if (!reading && moved) {
    const there = sections.some((s) => s.key === moved.section && s.tabs.some((x) => x.key === moved.tab))
    const to = moved.tenant
      ? `${adminTenantPath(moved.tenant, moved.tab)}${moved.search}`
      : there
        ? `${path(moved.section, moved.tab)}${moved.search}`
        : listed(moved.section)
    return <Redirect to={to} replace />
  }
  // One organization's page at the site had its strip by the former groups.
  const old = !reading && ofTenant && third === 'settings' ? newTenantAddress(search) : null
  if (old) return <Redirect to={`${adminTenantPath(second!, old.tab)}${old.search}`} replace />
  if (!reading) {
    // /admin/home is the home's own address, /admin.
    if (first === 'home' && section) return <Redirect to={path('home')} replace />
    if (!section) return <Redirect to={listed(sections[0]?.key)} replace />
    // A person's page is their account's, which only the site's administrators act on: an organization's console lists
    // its members and has no page of a person (3.7).
    if (person && (scope !== null || org)) return <Redirect to={listed('users')} replace />
    if (!person && !ofTenant && !ofAnnouncement && second !== undefined && tab?.key !== second)
      return <Redirect to={listed(section.key)} replace />
    if (!person && !ofTenant && third !== undefined) return <Redirect to={path(section.key, tab?.key)} replace />
  }

  const help = pageHelp(`${named?.key}/${tab?.key}`, site, scope !== null ? tenant.data?.name : ownTenantName)
  return (
    <AdminLayout
      sections={
        overdue > 0
          ? sections.map((s) =>
              s.key === 'reports'
                ? {
                    ...s,
                    badge: {
                      text: overdue >= OVERDUE_MAX ? `${OVERDUE_MAX - 1}+` : String(overdue),
                      label: tc.overdueReports(overdue, OVERDUE_MAX),
                    },
                  }
                : s,
            )
          : sections
      }
      active={named?.key ?? null}
      tab={!person && !ofTenant && tabs.length > 1 ? tab?.label : undefined}
      detail={
        person
          ? (personRow.data?.user.name ?? tc.crumbPerson)
          : ofTenant
            ? (tenantRow.data?.tenant.name ?? tc.crumbTenant)
            : ofAnnouncement
              ? announcedTitle
              : undefined
      }
      onBack={detailed ? toList : undefined}
      // Acting beyond one's own rights says so, and leads out to the organization's page: a site administrator's entry from
      // the list or the search, or a scope where something is held across the site only. Whoever administers the
      // organization by its own roles (capacity tenant_admin) is in their console, not acting, and has none.
    >
      {scope !== null && bannerExpected(scopes.data, scope, actsAsSite) && (
        <ScopeBanner tenantId={scope} name={tenant.data?.name} />
      )}
      {/* Keyed: nothing typed or asked for one person or organization stays on another's page. */}
      <Arriving of={person || ofTenant || ofAnnouncement ? (second ?? '') : ''}>
        {!reading && person ? (
          <PersonPage key={second} id={second} tab={third} />
        ) : !reading && ofTenant ? (
          <TenantPage key={second} id={second} tab={third} />
        ) : !reading && ofAnnouncement ? (
          <AnnouncementPage key={second} id={second} waiting={<AdminContentSkeleton content="form" />} />
        ) : (
          <AdminPage
            title={named?.label ?? tc.title}
            // While something is read its line is kept free.
            description={reading && help ? '\u00a0' : help}
            tabs={tabs.map((x) => ({
              key: x.key,
              label: x.label,
              to: path(named?.key, x.key),
              preload: x.preload,
            }))}
            active={tab?.key}
            before={org && scope !== null && tenant.data?.emergencyWarning ? <EmergencyWarning /> : undefined}
            contentKey={`${named?.key}/${tab?.key}`}
            narrow={!tab?.wide}
          >
            {failed ? (
              <ScopesFailed />
            ) : reading ? (
              <AdminContentSkeleton content={shapeOfPath(pathname).content} />
            ) : (
              tab?.render()
            )}
          </AdminPage>
        )}
      </Arriving>
    </AdminLayout>
  )
}

const DEFAULT_SETTINGS_TABS: NavTab[] = [
  { key: 'general', label: tc.sections.settings, render: () => <DefaultSettings link /> },
]
const DEFAULT_SETTINGS_TABS_OWN: NavTab[] = [
  { key: 'general', label: tc.sections.settings, render: () => <DefaultSettings link={false} /> },
]

// The organization requires single sign-on and has no ready emergency account: said on every page of its console, as
// nobody could get in to manage it if the identity provider failed.
function EmergencyWarning() {
  return (
    <div
      role="alert"
      data-slot="emergency-warning"
      className={`mb-3 flex min-w-0 items-start gap-2 rounded-lg border border-danger/40 bg-danger-soft p-3 text-sm ${CARD_EDGE}`}
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger-text" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="font-medium break-words text-danger-text">{tc.emergencyWarning.title}</p>
        <p className="break-words text-muted-foreground">{tc.emergencyWarning.body}</p>
      </div>
    </div>
  )
}

// A page's line of help: in a tenant (its own administrator, or the site's in its scope) the pages that speak of the
// whole server speak of the tenant.
function pageHelp(key: string, site: boolean, tenantName: string | undefined): string | undefined {
  const inTenant = site ? undefined : tc.pageHelpTenant[key]
  return inTenant ? inTenant(tenantName) : (tc.pageHelp as Record<string, string>)[key]
}
