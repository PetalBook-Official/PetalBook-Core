import type { ComponentType, ReactNode } from 'react'
import { chunk } from '@/lib/chunk'
import {
  Activity,
  BadgeCheck,
  BellRing,
  Building2,
  ChartColumn,
  Database,
  FileArchive,
  FileText,
  Flag,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Link2,
  Mail,
  Megaphone,
  MessageSquareText,
  Quote,
  Shield,
  UserRound,
  Users,
  UsersRound,
} from 'lucide-react'
import { SectionSkeleton } from '@/components/skeletons'
import type { PermissionKey } from '@/api/types'
import { tc } from '@/i18n/console'
import { tfl } from '@/i18n/filter'
import { tdom } from '@/i18n/domains'
import { thost } from '@/i18n/hosts'
import { tscim } from '@/i18n/scim'
import { tm } from '@/i18n/mail'
import { OrgGeneral, OrgPage, SiteForm, OrgSecrets, SettingsTab } from './settings/tabs'
import type { AdminSection } from '@/lib/urls'
import { GroupsPanel } from './GroupsPanel'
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
// the providers and the audit log; the storage ones the rules and the connections. Each is read ahead as its tab is
// reached (`ahead`, lib/chunk).
function named<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return chunk<object>(() => load().then((m) => ({ default: (m as typeof m | undefined)?.[name] as ComponentType })))
}
const DailySettings = named(() => import('./daily/DailySettings'), 'DailySettings')
const DailySources = named(() => import('./daily/DailySources'), 'DailySources')
const ManagePanel = named(() => import('./manage/ManagePanel'), 'ManagePanel')
const DeletedPeople = named(() => import('./manage/RecyclePanel'), 'DeletedPeople')
const ExportsPanel = named(() => import('./manage/ExportsPanel'), 'ExportsPanel')
const DeletedSpaces = named(() => import('./manage/RecyclePanel'), 'DeletedSpaces')
const UsageOverviewPanel = named(() => import('./UsageOverviewPanel'), 'UsageOverviewPanel')
const TrafficPanel = named(() => import('./TrafficPanel'), 'TrafficPanel')
const AccessPanel = named(() => import('./AccessPanel'), 'AccessPanel')
const StorageRules = named(() => import('./StorageRules'), 'StorageRules')
const StoragePending = named(() => import('./StoragePending'), 'StoragePending')
const StorageBudget = named(() => import('./StorageBudget'), 'StorageBudget')
const ConnectionsSection = named(() => import('./ConnectionsSection'), 'ConnectionsSection')
const OrgGitHub = named(() => import('./OrgGitHub'), 'OrgGitHub')
const SiteBucket = named(() => import('./SiteBucket'), 'SiteBucket')
const SiteStorageTarget = named(() => import('./SiteStorageTarget'), 'SiteStorageTarget')
const OrgStorageTarget = named(() => import('./OrgStorageTarget'), 'OrgStorageTarget')
const MailPanel = named(() => import('./MailPanel'), 'MailPanel')
const PushPanel = named(() => import('./PushPanel'), 'PushPanel')
const OrgMail = named(() => import('./TenantMail'), 'OrgMail')
const OrgCaptcha = named(() => import('./TenantCaptcha'), 'OrgCaptcha')
const OrgDaily = named(() => import('./TenantDaily'), 'OrgDaily')
const SecurityPanel = named(() => import('./AdminSecurityPanel'), 'AdminSecurityPanel')
const ProvidersSection = named(() => import('./ProvidersSection'), 'ProvidersSection')
const PlansPanel = named(() => import('./PlansPanel'), 'PlansPanel')
const AuditSection = named(() => import('./AuditSection'), 'AuditSection')
const IpPlacesPanel = named(() => import('./IpPlacesPanel'), 'IpPlacesPanel')
const SecretsSection = named(() => import('./SecretsSection'), 'SecretsSection')
const OrgDomains = named(() => import('./OrgDomains'), 'OrgDomains')
const OrgHosts = named(() => import('./OrgHosts'), 'OrgHosts')
const OrgScim = named(() => import('./OrgScim'), 'OrgScim')
const WelcomePanel = named(() => import('./WelcomePanel'), 'WelcomePanel')
const SiteFeedback = named(() => import('./FeedbackPanel'), 'SiteFeedback')
const JobsPanel = named(() => import('./JobsPanel'), 'JobsPanel')
const OrgFeedback = named(() => import('./FeedbackPanel'), 'OrgFeedback')
const AnnouncementsPanel = named(() => import('./announcements/AnnouncementsPanel'), 'AnnouncementsPanel')
const ReportsPanel = named(() => import('./ReportsPanel'), 'ReportsPanel')
const LinksPanel = named(() => import('./links/LinksPanel'), 'LinksPanel')
const WordsPanel = named(() => import('./WordsPanel'), 'WordsPanel')
const SiteRequests = named(() => import('./SiteRequests'), 'SiteRequests')
const ApprovalsPanel = named(() => import('./ApprovalsPanel'), 'ApprovalsPanel')
const SiteDomains = named(() => import('./SiteDomains'), 'SiteDomains')
const RolesPanel = named(() => import('./roles/RolesPanel'), 'RolesPanel')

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
// The labels the sidebar puts over its sections. The home and the statistics have none: they stand first, outside every group.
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
  // The group the sidebar lists it under; none for the home and the statistics.
  group?: NavGroup
  // A number that waits to be seen to, at the end of the sidebar's item, and what it counts.
  badge?: { text: string; label: string }
  siteOnly?: boolean
  // Only in an organization's console (the console shows it only where roles are on and the person may read them).
  orgOnly?: boolean
  tabs: NavTab[]
}

const later = (Page: ComponentType<{ waiting?: ReactNode }>) => <Page waiting={<SectionSkeleton />} />

// The last tab of a section: its settings. At the site it is there for who manages the site's settings; in an
// organization for who may read the organization's, where there is a line to show (AdminRoute).
const settingsTab = (section: AdminSection, orgNeed = true): NavTab[] => [
  {
    key: 'settings',
    label: tc.sections.settings,
    siteOnly: true,
    needs: 'site.settings.manage',
    render: () => <SettingsTab key={section} section={section} />,
  },
  ...(orgNeed
    ? [
        {
          key: 'settings',
          label: tc.sections.settings,
          orgOnly: true,
          needs: 'tenant.settings.read' as const,
          render: () => <SettingsTab key={section} section={section} />,
        },
      ]
    : []),
]

const WELCOME: NavTab = {
  key: 'welcome',
  label: tc.tabs.users.welcome,
  render: () => later(WelcomePanel),
  preload: WelcomePanel.ahead,
}

// The sidebar's items, each with the pages along its top. What only the server's own administrators may open is marked
// (a tenant's administrator gets the rest, for their tenant).
export const NAV: readonly NavSection[] = [
  {
    key: 'home',
    label: tc.sections.home,
    Icon: LayoutDashboard,
    tabs: [{ key: 'home', label: tc.sections.home, wide: true, render: () => <HomePanel /> }],
  },
  // The numbers read over time, whatever they are about, in one place under the home and in no group either.
  {
    key: 'statistics',
    label: tc.sections.statistics,
    Icon: ChartColumn,
    tabs: [
      // Who uses the site, in numbers: the whole server's, so never in an organization's console.
      {
        key: 'usage',
        label: tc.tabs.statistics.usage,
        siteOnly: true,
        needs: 'site.status.read',
        wide: true,
        render: () => later(UsageOverviewPanel),
        preload: UsageOverviewPanel.ahead,
      },
      // What the public sites send, and their takedown.
      {
        key: 'traffic',
        label: tc.tabs.statistics.traffic,
        needs: 'tenant.spaces.read',
        wide: true,
        render: () => later(TrafficPanel),
        preload: TrafficPanel.ahead,
      },
      ...settingsTab('statistics', false),
    ],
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
        render: () => later(DeletedPeople),
        preload: DeletedPeople.ahead,
      },
      // Who asked to join the site and waits for its administrators: offered while registration.approval is on.
      {
        key: 'requests',
        label: tc.tabs.users.requests,
        siteOnly: true,
        wide: true,
        render: () => later(SiteRequests),
        preload: SiteRequests.ahead,
      },
      // Views of a person and exports of their data that wait for a second administrator (5.14): for those who may decide.
      {
        key: 'approvals',
        label: tc.tabs.users.approvals,
        needsAny: ['tenant.users.viewAs', 'tenant.data.export'],
        wide: true,
        render: () => later(ApprovalsPanel),
        preload: ApprovalsPanel.ahead,
      },
      WELCOME,
      ...settingsTab('users'),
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
    tabs: [{ key: 'roles', label: tc.sections.roles, render: () => later(RolesPanel), preload: RolesPanel.ahead }],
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
        render: () => later(PlansPanel),
        preload: PlansPanel.ahead,
      },
      {
        key: 'domains',
        label: tdom.site.title,
        wide: true,
        render: () => later(SiteDomains),
        preload: SiteDomains.ahead,
      },
      ...settingsTab('tenants', false),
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
        render: () => later(DeletedSpaces),
        preload: DeletedSpaces.ahead,
      },
      ...settingsTab('spaces'),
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
        render: () => later(ManagePanel),
        preload: ManagePanel.ahead,
      },
      { key: 'usage', label: tc.tabs.storage.usage, render: () => <UsagePanel /> },
      // A tenant's own usage and waits, in an organization's console; the site's page is the budget.
      {
        key: 'waits',
        label: tc.tabs.storage.usageWaits,
        orgOnly: true,
        render: () => <TenantStorageUsage />,
      },
      // The spaces that are not where the organization's new ones go, and their move.
      {
        key: 'moves',
        label: tc.tabs.storage.moves,
        orgOnly: true,
        render: () => <TenantStorageMoves />,
      },
      {
        key: 'rules',
        label: tc.tabs.storage.rules,
        siteOnly: true,
        render: () => later(StorageRules),
        preload: StorageRules.ahead,
      },
      {
        key: 'pending',
        label: tc.tabs.storage.pending,
        siteOnly: true,
        render: () => later(StoragePending),
        preload: StoragePending.ahead,
      },
      {
        key: 'budget',
        label: tc.tabs.storage.budget,
        siteOnly: true,
        render: () => later(StorageBudget),
        preload: StorageBudget.ahead,
      },
      // The GitHub organization that is the storage the site provides to every tenant (mode `site`).
      {
        key: 'site',
        label: tc.tabs.storage.siteTarget,
        siteOnly: true,
        render: () => later(SiteStorageTarget),
        preload: SiteStorageTarget.ahead,
      },
      // The S3-compatible bucket where spaces may keep their attachments.
      {
        key: 'bucket',
        label: tc.tabs.storage.bucket,
        siteOnly: true,
        render: () => later(SiteBucket),
        preload: SiteBucket.ahead,
      },
      {
        key: 'connections',
        label: tc.tabs.storage.connections,
        siteOnly: true,
        render: () => later(ConnectionsSection),
        preload: ConnectionsSection.ahead,
      },
      {
        key: 'github',
        label: tc.tabs.storage.github,
        orgOnly: true,
        render: () => later(OrgGitHub),
        preload: OrgGitHub.ahead,
      },
      {
        key: 'target',
        label: tc.tabs.storage.target,
        orgOnly: true,
        render: () => later(OrgStorageTarget),
        preload: OrgStorageTarget.ahead,
      },
      ...settingsTab('storage'),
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
        render: () => later(ExportsPanel),
        preload: ExportsPanel.ahead,
      },
      ...settingsTab('exports'),
    ],
  },
  {
    key: 'settings',
    label: tc.sections.settings,
    group: 'settings',
    Icon: Layers,
    // What an organization keeps that has no page of its own; the site's settings stand with what they are about.
    orgOnly: true,
    tabs: [
      { key: 'general', label: tc.tabs.settings.general, needs: 'tenant.settings.read', render: () => <OrgGeneral /> },
      // Its own addresses (5.14): the one the site gives it and its own domains. Writing them is writing its settings.
      {
        key: 'hosts',
        label: thost.tab,
        needs: 'tenant.settings.write',
        render: () => later(OrgHosts),
        preload: OrgHosts.ahead,
      },
      // Its own mail server (3.6) and whether it may borrow the site's.
      {
        key: 'mail',
        label: tm.org.tab,
        render: () => (
          <OrgPage section="settings" tab="mail">
            {later(OrgMail)}
          </OrgPage>
        ),
        preload: OrgMail.ahead,
      },
      // Its own daily text interfaces (3.6) and whether it may borrow the site's.
      {
        key: 'daily',
        label: tm.orgDaily.tab,
        wide: true,
        render: () => (
          <OrgPage section="settings" tab="daily">
            {later(OrgDaily)}
          </OrgPage>
        ),
        preload: OrgDaily.ahead,
      },
      {
        key: 'secrets',
        label: tc.tabs.status.secrets,
        needs: 'tenant.settings.read',
        render: () => <OrgSecrets />,
        preload: SecretsSection.ahead,
      },
    ],
  },
  {
    key: 'security',
    label: tc.sections.security,
    group: 'settings',
    Icon: Shield,
    tabs: [
      {
        key: 'providers',
        siteOnly: true,
        label: tc.tabs.security.providers,
        render: () => later(ProvidersSection),
        preload: ProvidersSection.ahead,
      },
      // The organization's own sign-in: single sign-on (3.6 d3) and email domains (d2); a site administrator has them on
      // each organization's page.
      {
        key: 'sso',
        orgOnly: true,
        label: tc.tabs.security.sso,
        render: () => later(OrgDomains),
        preload: OrgDomains.ahead,
      },
      // Its identity provider's SCIM client (5.10): the switch, the address and the tokens.
      {
        key: 'scim',
        orgOnly: true,
        needs: 'tenant.settings.write',
        label: tscim.tab,
        render: () => later(OrgScim),
        preload: OrgScim.ahead,
      },
      // Its own captcha provider (3.6).
      {
        key: 'captcha',
        orgOnly: true,
        label: tm.orgCaptcha.tab,
        render: () => later(OrgCaptcha),
        preload: OrgCaptcha.ahead,
      },
      {
        key: 'access',
        needs: 'tenant.tokens.read',
        label: tc.tabs.security.access,
        render: () => later(AccessPanel),
        preload: AccessPanel.ahead,
      },
      // The service that asks the captcha, and its keys; what asks for one is a setting.
      {
        key: 'captcha',
        siteOnly: true,
        label: tc.tabs.security.captcha,
        render: () => later(SecurityPanel),
        preload: SecurityPanel.ahead,
      },
      ...settingsTab('security'),
    ],
  },
  {
    key: 'mail',
    label: tc.sections.mail,
    group: 'settings',
    Icon: Mail,
    siteOnly: true,
    tabs: [
      { key: 'mail', label: tc.sections.mail, render: () => later(MailPanel), preload: MailPanel.ahead },
      ...settingsTab('mail', false),
    ],
  },
  // The services that carry notices to closed apps and browsers.
  {
    key: 'push',
    label: tc.sections.push,
    group: 'settings',
    Icon: BellRing,
    siteOnly: true,
    tabs: [
      {
        key: 'push',
        label: tc.sections.push,
        needs: 'site.settings.manage',
        render: () => later(PushPanel),
        preload: PushPanel.ahead,
      },
    ],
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
        render: () => <SiteForm section="daily">{later(DailySettings)}</SiteForm>,
        preload: DailySettings.ahead,
      },
      {
        key: 'sources',
        label: tc.tabs.daily.sources,
        wide: true,
        render: () => later(DailySources),
        preload: DailySources.ahead,
      },
    ],
  },
  // The links of the site (docs/api.md, "Links"): one list for the whole server, which organizations have no part in.
  {
    key: 'links',
    label: tc.sections.links,
    group: 'settings',
    Icon: Link2,
    siteOnly: true,
    tabs: [
      {
        key: 'links',
        label: tc.sections.links,
        needs: 'site.settings.manage',
        wide: true,
        render: () => later(LinksPanel),
        preload: LinksPanel.ahead,
      },
      ...settingsTab('links', false),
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
        label: tc.tabs.audit.log,
        wide: true,
        render: () => later(AuditSection),
        preload: AuditSection.ahead,
      },
      // Where the places of the addresses in the log come from, and the details online: the server's own.
      {
        key: 'places',
        label: tc.tabs.audit.places,
        siteOnly: true,
        needs: 'site.settings.manage',
        render: () => later(IpPlacesPanel),
        preload: IpPlacesPanel.ahead,
      },
      ...settingsTab('audit'),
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
        render: () => later(ReportsPanel),
        preload: ReportsPanel.ahead,
      },
      {
        key: 'reports',
        label: tc.sections.reports,
        orgOnly: true,
        needs: 'tenant.reports.manage',
        wide: true,
        render: () => later(ReportsPanel),
        preload: ReportsPanel.ahead,
      },
      // The words of the word filter, the site's or the organization's (docs/api.md, "The filter").
      {
        key: 'words',
        label: tfl.words.tab,
        needs: 'tenant.settings.read',
        render: () => later(WordsPanel),
        preload: WordsPanel.ahead,
      },
      ...settingsTab('reports'),
    ],
  },
  {
    key: 'announcements',
    label: tc.sections.announcements,
    group: 'oversight',
    Icon: Megaphone,
    siteOnly: true,
    tabs: [
      {
        key: 'announcements',
        label: tc.sections.announcements,
        needs: 'site.announcements.manage',
        wide: true,
        render: () => later(AnnouncementsPanel),
        preload: AnnouncementsPanel.ahead,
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
        render: () => later(SiteFeedback),
        preload: SiteFeedback.ahead,
      },
      {
        key: 'feedback',
        label: tc.sections.feedback,
        orgOnly: true,
        needs: 'tenant.feedback.read',
        wide: true,
        render: () => later(OrgFeedback),
        preload: OrgFeedback.ahead,
      },
      ...settingsTab('feedback'),
    ],
  },
  {
    key: 'status',
    label: tc.sections.status,
    group: 'oversight',
    Icon: Activity,
    siteOnly: true,
    tabs: [
      { key: 'status', label: tc.tabs.status.status, wide: true, render: () => <StatusPanel /> },
      {
        key: 'jobs',
        label: tc.tabs.status.jobs,
        wide: true,
        render: () => later(JobsPanel),
        preload: JobsPanel.ahead,
      },
      {
        key: 'secrets',
        label: tc.tabs.status.secrets,
        needs: 'site.settings.manage',
        render: () => later(SecretsSection),
        preload: SecretsSection.ahead,
      },
      ...settingsTab('status', false),
    ],
  },
]

// What an emergency proof opens (docs/api.md, "Emergency accounts"): the organization's members and invitations, its
// rows of settings, its sign-in (providers and domains), its secrets, and its audit log. Everything else of the console
// reads spaces, people, storage or content, which the proof does not reach; the server refuses it, and it is not offered.
// The settings tabs and "general" ask only for the organization's settings (and its logo and secrets).
const EMERGENCY_TABS: Partial<Record<AdminSection, readonly string[]>> = {
  users: ['all', 'invites', 'settings'],
  spaces: ['settings'],
  storage: ['settings'],
  exports: ['settings'],
  reports: ['settings'],
  feedback: ['settings'],
  security: ['sso', 'settings'],
  audit: ['audit', 'settings'],
  settings: ['general', 'secrets'],
}
export function emergencyNav(sections: NavSection[]): NavSection[] {
  return sections
    .filter((s) => s.key in EMERGENCY_TABS)
    .map((s) => ({ ...s, tabs: s.tabs.filter((t) => EMERGENCY_TABS[s.key]!.includes(t.key)) }))
}

// What this administrator may open. `org`: the console is an organization's (not the site's, nor the default
// organization's, which is none). The default organization's console (`inDefault`) has the section of settings, as the
// one page that says whose settings it follows (AdminRoute).
export function navFor(site: boolean, org = !site, inDefault = false): NavSection[] {
  return NAV.filter((s) => (site || !s.siteOnly) && (org || !s.orgOnly || (inDefault && s.key === 'settings'))).map(
    (s) => ({
      ...s,
      tabs: s.tabs.filter((t) => (site || !t.siteOnly) && (org || !t.orgOnly)),
    }),
  )
}
