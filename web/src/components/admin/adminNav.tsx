import { lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react'
import { mayPreload } from '@/lib/preload'
import { readAhead } from '@/lib/staleChunk'
import {
  Activity,
  BadgeCheck,
  Building2,
  Database,
  FileArchive,
  FileText,
  Flag,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Mail,
  MessageSquareText,
  Quote,
  Shield,
  UserRound,
  Users,
  UsersRound,
} from 'lucide-react'
import { Late, SectionSkeleton } from '@/components/skeletons'
import type { PermissionKey } from '@/api/types'
import { tc } from '@/i18n/console'
import { tdom } from '@/i18n/domains'
import { thost } from '@/i18n/hosts'
import { tscim } from '@/i18n/scim'
import { tw } from '@/i18n/welcome'
import { tm } from '@/i18n/mail'
import { tt } from '@/i18n/tenants'
import { GROUP_IDS } from './settings/categories'
import type { AdminSection } from '@/lib/urls'
import { GroupsPanel } from './GroupsPanel'
import { SettingsPanel } from './SettingsPanel'
import { SpacesPanel } from './SpacesPanel'
import { StatusPanel } from './StatusPanel'
import { TenantsPanel } from './TenantsPanel'
import { UsagePanel } from './UsagePanel'
import { TenantStorageUsage } from './TenantStorageUsage'
import { TenantStorageMoves } from './TenantStorageMoves'
import { HomePanel } from './home/HomePanel'
import { InvitesPanel } from './users/InvitesPanel'
import { UsersList } from './users/UsersList'

// The administration's chunks: the daily text's page is the biggest and the least visited; the security pages carry
// the providers and the audit log; the storage ones the rules and the connections.
// A page's chunk can be read ahead (`preload`), and a page whose chunk was read is drawn at once, with no placeholder.
function lazyNamed<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  let ready: ComponentType | null = null
  const read = () => load().then((m) => ({ default: (ready = m[name]) }))
  const Lazy = lazy(read) as unknown as ComponentType
  function Page() {
    // Chosen once: the other of the two would be another component, and draw the page anew.
    const [Chosen] = useState<ComponentType>(() => ready ?? Lazy)
    return <Chosen />
  }
  Page.preload = () => {
    if (!ready && mayPreload()) void readAhead(read)
  }
  return Page
}
const DailySettings = lazyNamed(() => import('./daily/DailySettings'), 'DailySettings')
const DailySources = lazyNamed(() => import('./daily/DailySources'), 'DailySources')
const ManagePanel = lazyNamed(() => import('./manage/ManagePanel'), 'ManagePanel')
const DeletedPeople = lazyNamed(() => import('./manage/RecyclePanel'), 'DeletedPeople')
const ExportsPanel = lazyNamed(() => import('./manage/ExportsPanel'), 'ExportsPanel')
const DeletedSpaces = lazyNamed(() => import('./manage/RecyclePanel'), 'DeletedSpaces')
const AccessPanel = lazyNamed(() => import('./AccessPanel'), 'AccessPanel')
const StorageRules = lazyNamed(() => import('./StorageRules'), 'StorageRules')
const StorageBudget = lazyNamed(() => import('./StorageBudget'), 'StorageBudget')
const ConnectionsSection = lazyNamed(() => import('./ConnectionsSection'), 'ConnectionsSection')
const OrgGitHub = lazyNamed(() => import('./OrgGitHub'), 'OrgGitHub')
const SiteBucket = lazyNamed(() => import('./SiteBucket'), 'SiteBucket')
const SiteStorageTarget = lazyNamed(() => import('./SiteStorageTarget'), 'SiteStorageTarget')
const OrgStorageTarget = lazyNamed(() => import('./OrgStorageTarget'), 'OrgStorageTarget')
const MailPanel = lazyNamed(() => import('./MailPanel'), 'MailPanel')
const OrgMail = lazyNamed(() => import('./TenantMail'), 'OrgMail')
const OrgCaptcha = lazyNamed(() => import('./TenantCaptcha'), 'OrgCaptcha')
const OrgDaily = lazyNamed(() => import('./TenantDaily'), 'OrgDaily')
const SecurityPanel = lazyNamed(() => import('./AdminSecurityPanel'), 'AdminSecurityPanel')
const ProvidersSection = lazyNamed(() => import('./ProvidersSection'), 'ProvidersSection')
const PlansPanel = lazyNamed(() => import('./PlansPanel'), 'PlansPanel')
const AuditSection = lazyNamed(() => import('./AuditSection'), 'AuditSection')
const OrgDomains = lazyNamed(() => import('./OrgDomains'), 'OrgDomains')
const OrgHosts = lazyNamed(() => import('./OrgHosts'), 'OrgHosts')
const OrgScim = lazyNamed(() => import('./OrgScim'), 'OrgScim')
const WelcomePanel = lazyNamed(() => import('./WelcomePanel'), 'WelcomePanel')
const SiteFeedback = lazyNamed(() => import('./FeedbackPanel'), 'SiteFeedback')
const OrgFeedback = lazyNamed(() => import('./FeedbackPanel'), 'OrgFeedback')
const ReportsPanel = lazyNamed(() => import('./ReportsPanel'), 'ReportsPanel')
const SiteRequests = lazyNamed(() => import('./SiteRequests'), 'SiteRequests')
const ApprovalsPanel = lazyNamed(() => import('./ApprovalsPanel'), 'ApprovalsPanel')
const SiteDomains = lazyNamed(() => import('./SiteDomains'), 'SiteDomains')
const RolesPanel = lazyNamed(() => import('./roles/RolesPanel'), 'RolesPanel')

export interface NavTab {
  key: string
  label: string
  // Only an administrator of the whole server sees it.
  siteOnly?: boolean
  // Only in an organization's console (a tenant's own, or a site administrator in a tenant's scope).
  orgOnly?: boolean
  // Only for someone who holds this key (checked where the person is known: AdminRoute).
  needs?: PermissionKey
  // Only for someone who holds any one of these keys.
  needsAny?: readonly PermissionKey[]
  // A list page: it uses the room the shell gives it (the other pages keep a readable width).
  wide?: boolean
  render: () => ReactNode
  // Reads the page's code ahead, where it is a chunk of its own.
  preload?: () => void
}
// The labels the sidebar puts over its sections. Home has none: it stands first, outside every group.
export type NavGroup = 'people' | 'content' | 'settings' | 'oversight'
export const NAV_GROUPS: readonly { key: NavGroup; label: string }[] = [
  { key: 'people', label: tc.groups.people },
  { key: 'content', label: tc.groups.content },
  { key: 'settings', label: tc.groups.settings },
  { key: 'oversight', label: tc.groups.oversight },
]

// The keys that open the home: the route's own (internal/api/routes.go, GET /api/admin/dashboard): any one of them. Each
// block of it then asks for the key of its own list. No site key is one: the site's blocks are shown in the site's
// console only, whose administrators hold these keys too, so a role of site keys alone would open an empty home.
export const HOME_KEYS: readonly PermissionKey[] = [
  'tenant.settings.read',
  'tenant.users.read',
  'tenant.users.manage',
  'tenant.spaces.read',
  'tenant.storage.read',
  'tenant.usage.read',
  'tenant.tokens.read',
  'tenant.bulk.run',
  'tenant.data.export',
  'tenant.recycle.read',
]

export interface NavSection {
  key: AdminSection
  label: string
  Icon: typeof Users
  // The group the sidebar lists it under; none for the home.
  group?: NavGroup
  // A number that waits to be seen to, at the end of the sidebar's item, and what it counts.
  badge?: { text: string; label: string }
  siteOnly?: boolean
  // Only in an organization's console (the console shows it only where roles are on and the person may read them).
  orgOnly?: boolean
  tabs: NavTab[]
}

// A placeholder comes only once the code has really been waited for.
const later = (node: ReactNode) => (
  <Suspense
    fallback={
      <Late>
        <SectionSkeleton />
      </Late>
    }
  >
    {node}
  </Suspense>
)

// The sidebar's items, each with the pages along its top. What only the server's own administrators may open is marked
// (a tenant's administrator gets the rest, for their tenant).
export const NAV: readonly NavSection[] = [
  {
    key: 'home',
    label: tc.sections.home,
    Icon: LayoutDashboard,
    tabs: [{ key: 'home', label: tc.sections.home, wide: true, render: () => <HomePanel /> }],
  },
  {
    key: 'users',
    label: tc.sections.users,
    group: 'people',
    // One person: the accounts. Groups have the two-person icon.
    Icon: UserRound,
    tabs: [
      { key: 'all', label: tc.tabs.users.all, wide: true, render: () => <UsersList /> },
      { key: 'invites', label: tc.tabs.users.invites, wide: true, render: () => <InvitesPanel /> },
      // A deleted person's item is their account's, which an organization's console never acts on (3.7).
      {
        key: 'deleted',
        label: tc.tabs.users.deleted,
        siteOnly: true,
        wide: true,
        render: () => later(<DeletedPeople />),
        preload: DeletedPeople.preload,
      },
      // Who asked to join the site and waits for its administrators: offered while registration.approval is on.
      {
        key: 'requests',
        label: tc.tabs.users.requests,
        siteOnly: true,
        wide: true,
        render: () => later(<SiteRequests />),
        preload: SiteRequests.preload,
      },
      // Views of a person and exports of their data that wait for a second administrator (5.14): for those who may decide.
      {
        key: 'approvals',
        label: tc.tabs.users.approvals,
        needsAny: ['tenant.users.viewAs', 'tenant.data.export'],
        wide: true,
        render: () => later(<ApprovalsPanel />),
        preload: ApprovalsPanel.preload,
      },
    ],
  },
  {
    key: 'groups',
    label: tc.sections.groups,
    group: 'people',
    Icon: UsersRound,
    tabs: [{ key: 'groups', label: tc.sections.groups, wide: true, render: () => <GroupsPanel /> }],
  },
  {
    key: 'roles',
    label: tc.sections.roles,
    group: 'people',
    Icon: BadgeCheck,
    orgOnly: true,
    tabs: [
      { key: 'roles', label: tc.sections.roles, render: () => later(<RolesPanel />), preload: RolesPanel.preload },
    ],
  },
  {
    key: 'tenants',
    label: tc.sections.tenants,
    group: 'people',
    Icon: Building2,
    siteOnly: true,
    tabs: [
      { key: 'tenants', label: tc.tabs.tenants.tenants, wide: true, render: () => <TenantsPanel /> },
      {
        key: 'plans',
        label: tc.tabs.tenants.plans,
        wide: true,
        render: () => later(<PlansPanel />),
        preload: PlansPanel.preload,
      },
      {
        key: 'domains',
        label: tdom.site.title,
        wide: true,
        render: () => later(<SiteDomains />),
        preload: SiteDomains.preload,
      },
    ],
  },
  {
    key: 'spaces',
    label: tc.sections.spaces,
    group: 'content',
    Icon: LayoutGrid,
    tabs: [
      { key: 'all', label: tc.tabs.spaces.all, wide: true, render: () => <SpacesPanel /> },
      {
        key: 'deleted',
        label: tc.tabs.spaces.deleted,
        wide: true,
        render: () => later(<DeletedSpaces />),
        preload: DeletedSpaces.preload,
      },
    ],
  },
  {
    key: 'storage',
    label: tc.sections.storage,
    group: 'content',
    Icon: Database,
    tabs: [
      {
        key: 'manage',
        label: tc.tabs.storage.manage,
        wide: true,
        render: () => later(<ManagePanel />),
        preload: ManagePanel.preload,
      },
      { key: 'usage', label: tc.tabs.storage.usage, render: () => <UsagePanel /> },
      // A tenant's own usage and waits, in an organization's console; the site's page is the budget.
      {
        key: 'waits',
        label: tc.tabs.storage.usageWaits,
        orgOnly: true,
        render: () => later(<TenantStorageUsage />),
      },
      // The spaces that are not where the organization's new ones go, and their move.
      {
        key: 'moves',
        label: tc.tabs.storage.moves,
        orgOnly: true,
        render: () => later(<TenantStorageMoves />),
      },
      {
        key: 'rules',
        label: tc.tabs.storage.rules,
        siteOnly: true,
        render: () => later(<StorageRules />),
        preload: StorageRules.preload,
      },
      {
        key: 'budget',
        label: tc.tabs.storage.budget,
        siteOnly: true,
        render: () => later(<StorageBudget />),
        preload: StorageBudget.preload,
      },
      // The GitHub organization that is the storage the site provides to every tenant (mode `site`).
      {
        key: 'site',
        label: tc.tabs.storage.siteTarget,
        siteOnly: true,
        render: () => later(<SiteStorageTarget />),
        preload: SiteStorageTarget.preload,
      },
      // The S3-compatible bucket where spaces may keep their attachments.
      {
        key: 'bucket',
        label: tc.tabs.storage.bucket,
        siteOnly: true,
        render: () => later(<SiteBucket />),
        preload: SiteBucket.preload,
      },
      {
        key: 'connections',
        label: tc.tabs.storage.connections,
        siteOnly: true,
        render: () => later(<ConnectionsSection />),
        preload: ConnectionsSection.preload,
      },
      {
        key: 'github',
        label: tc.tabs.storage.github,
        orgOnly: true,
        render: () => later(<OrgGitHub />),
        preload: OrgGitHub.preload,
      },
      {
        key: 'target',
        label: tc.tabs.storage.target,
        orgOnly: true,
        render: () => later(<OrgStorageTarget />),
        preload: OrgStorageTarget.preload,
      },
    ],
  },
  {
    key: 'exports',
    label: tc.sections.exports,
    group: 'content',
    Icon: FileArchive,
    // The exports of the console's scope, to download. The list is for those who may export, as the exports are.
    tabs: [
      {
        key: 'exports',
        label: tc.sections.exports,
        needs: 'tenant.data.export',
        wide: true,
        render: () => later(<ExportsPanel />),
        preload: ExportsPanel.preload,
      },
    ],
  },
  {
    key: 'settings',
    label: tc.sections.settings,
    group: 'settings',
    Icon: Layers,
    tabs: [
      // The settings of the server, in groups: a tab for each (the groups' words are in i18n/tenants, `settings.groupTabs`).
      ...GROUP_IDS.map((group) => ({
        key: group,
        label: tt.settings.groupTabs[group],
        wide: true,
        render: () => <SettingsPanel group={group} />,
      })),
      // The organization's sign-in: its own SSO (3.6 d3) and email domains (d2); a site administrator has them on each
      // tenant's page.
      {
        key: 'signin',
        label: tdom.signinTab,
        orgOnly: true,
        render: () => later(<OrgDomains />),
        preload: OrgDomains.preload,
      },
      // Its own addresses (5.14): the one the site gives it and its own domains. Writing them is writing its settings.
      {
        key: 'hosts',
        label: thost.tab,
        orgOnly: true,
        needs: 'tenant.settings.write',
        render: () => later(<OrgHosts />),
        preload: OrgHosts.preload,
      },
      // Its identity provider's SCIM client (5.10): the switch, the address and the tokens. Writing them is writing its settings.
      {
        key: 'scim',
        label: tscim.tab,
        orgOnly: true,
        needs: 'tenant.settings.write',
        render: () => later(<OrgScim />),
        preload: OrgScim.preload,
      },
      // Its own mail server (3.6) and whether it may borrow the site's.
      { key: 'mail', label: tm.org.tab, orgOnly: true, render: () => later(<OrgMail />), preload: OrgMail.preload },
      // Its own captcha provider (3.6).
      {
        key: 'captcha',
        label: tm.orgCaptcha.tab,
        orgOnly: true,
        render: () => later(<OrgCaptcha />),
        preload: OrgCaptcha.preload,
      },
      // Its own daily text interfaces (3.6) and whether it may borrow the site's.
      {
        key: 'daily',
        label: tm.orgDaily.tab,
        orgOnly: true,
        wide: true,
        render: () => later(<OrgDaily />),
        preload: OrgDaily.preload,
      },
      // The space whose pages a new person is given a copy of (docs/api.md, "Welcome pages"): the site's, and each organization's.
      { key: 'welcome', label: tw.tab, render: () => later(<WelcomePanel />), preload: WelcomePanel.preload },
    ],
  },
  {
    key: 'security',
    label: tc.sections.security,
    group: 'settings',
    Icon: Shield,
    siteOnly: true,
    tabs: [
      {
        key: 'signin',
        label: tc.tabs.security.signin,
        render: () => later(<SecurityPanel />),
        preload: SecurityPanel.preload,
      },
      {
        key: 'providers',
        label: tc.tabs.security.providers,
        render: () => later(<ProvidersSection />),
        preload: ProvidersSection.preload,
      },
      {
        key: 'access',
        label: tc.tabs.security.access,
        render: () => later(<AccessPanel />),
        preload: AccessPanel.preload,
      },
    ],
  },
  {
    key: 'mail',
    label: tc.sections.mail,
    group: 'settings',
    Icon: Mail,
    siteOnly: true,
    tabs: [{ key: 'mail', label: tc.sections.mail, render: () => later(<MailPanel />), preload: MailPanel.preload }],
  },
  {
    key: 'daily',
    label: tc.sections.daily,
    group: 'settings',
    Icon: Quote,
    siteOnly: true,
    // What spaces may do, the languages and the default; and the list of everything the text comes from. The old address
    // of the one page (/admin/daily/daily) lands on the first.
    tabs: [
      {
        key: 'settings',
        label: tc.tabs.daily.settings,
        render: () => later(<DailySettings />),
        preload: DailySettings.preload,
      },
      {
        key: 'sources',
        label: tc.tabs.daily.sources,
        wide: true,
        render: () => later(<DailySources />),
        preload: DailySources.preload,
      },
    ],
  },
  {
    key: 'audit',
    label: tc.sections.audit,
    group: 'oversight',
    Icon: FileText,
    tabs: [
      {
        key: 'audit',
        label: tc.sections.audit,
        wide: true,
        render: () => later(<AuditSection />),
        preload: AuditSection.preload,
      },
    ],
  },
  {
    key: 'reports',
    label: tc.sections.reports,
    group: 'oversight',
    Icon: Flag,
    // What people reported: the organization's in its console, the site's in the site's (each by its own key; the scope
    // of the console says which).
    tabs: [
      {
        key: 'reports',
        label: tc.sections.reports,
        siteOnly: true,
        needs: 'site.reports.manage',
        wide: true,
        render: () => later(<ReportsPanel />),
        preload: ReportsPanel.preload,
      },
      {
        key: 'reports',
        label: tc.sections.reports,
        orgOnly: true,
        needs: 'tenant.reports.manage',
        wide: true,
        render: () => later(<ReportsPanel />),
        preload: ReportsPanel.preload,
      },
    ],
  },
  {
    key: 'feedback',
    label: tc.sections.feedback,
    group: 'oversight',
    Icon: MessageSquareText,
    // What people sent from the app: the organization's in its console, the server's in the site's (each by its own key).
    tabs: [
      {
        key: 'feedback',
        label: tc.sections.feedback,
        siteOnly: true,
        needs: 'site.feedback.read',
        wide: true,
        render: () => later(<SiteFeedback />),
        preload: SiteFeedback.preload,
      },
      {
        key: 'feedback',
        label: tc.sections.feedback,
        orgOnly: true,
        needs: 'tenant.feedback.read',
        wide: true,
        render: () => later(<OrgFeedback />),
        preload: OrgFeedback.preload,
      },
    ],
  },
  {
    key: 'status',
    label: tc.sections.status,
    group: 'oversight',
    Icon: Activity,
    siteOnly: true,
    tabs: [{ key: 'status', label: tc.sections.status, render: () => <StatusPanel /> }],
  },
]

// What an emergency proof opens (docs/api.md, "Emergency accounts"): the organization's members and invitations, its
// settings and its sign-in (providers and domains), and its audit log. Everything else of the console reads spaces,
// people, storage or content, which the proof does not reach; the server refuses it, and it is not offered.
const EMERGENCY_TABS: Record<string, readonly string[]> = {
  users: ['all', 'invites'],
  settings: [...GROUP_IDS, 'signin'],
  audit: ['audit'],
}
export function emergencyNav(sections: NavSection[]): NavSection[] {
  return sections
    .filter((s) => s.key in EMERGENCY_TABS)
    .map((s) => ({ ...s, tabs: s.tabs.filter((t) => EMERGENCY_TABS[s.key]!.includes(t.key)) }))
}

// What this administrator may open. `org`: the console is an organization's (not the site's, nor the default tenant's,
// which is no organization).
export function navFor(site: boolean, org = !site): NavSection[] {
  return NAV.filter((s) => (site || !s.siteOnly) && (org || !s.orgOnly)).map((s) => ({
    ...s,
    tabs: s.tabs.filter((t) => (site || !t.siteOnly) && (org || !t.orgOnly)),
  }))
}
