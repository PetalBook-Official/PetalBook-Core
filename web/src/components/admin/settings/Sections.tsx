import { useEffect, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { useSiteSettings, useTenant, useTenantSettings } from '@/api/admin'
import { useSession } from '@/api/hooks'
import type { TenantSetting } from '@/api/types'
import { ErrorState } from '@/components/common'
import { SettingsNote } from '@/components/settings/SettingsParts'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { SectionSkeleton, SettingsTableSkeleton } from '@/components/skeletons'
import { tt } from '@/i18n/tenants'
import { chunk } from '@/lib/chunk'
import { useLeavesOutHeld } from '@/lib/siteLimit'
import { ownTenantOf } from '@/lib/access'
import type { AdminSection } from '@/lib/urls'
import { AdminTabs } from '../AdminTabs'
import { SecretsSection } from '../SecretsSection'
import { useAcrossSite } from '../TenantScope'
import { nothingToChoose, SiteRow, siteForced, TenantRow, tenantForced, type RowExtra } from '../SettingsPanel'
import { TenantLogo } from '../TenantLogo'
import { Arranged, useAskedSetting, type FoldForm } from './Arranged'
import { DailyDefaultLine, dailyDefaultWords, dailyLanguagesRow } from './dailyRows'
import { SettingsDraft, useRowEdit } from './draft'
import { ruleId } from './LayerRule'
import {
  ORG_FORM,
  orgPlace,
  SITE_FORM,
  SITE_OWN,
  sitePlace,
  type FoldId,
  type Group,
  type SettingPlace,
} from './places'
import { siteRows, tenantRows } from './rows'
import { SigninNotices, useSigninRows } from './signinRows'
import { useTenancyRow } from './tenancyRow'
import { thirdPartyNothing, thirdPartyRow } from './thirdPartyRows'

const ts = tt.settings

const skeleton = <SettingsTableSkeleton groups={[5]} />

const StorageRulesForm = chunk<object>(() => import('../StorageRules').then((m) => ({ default: m.StorageRulesForm })))

// The forms that stand among the site's lines, by section.
const SITE_FORMS: Partial<Record<AdminSection, Partial<Record<FoldId, FoldForm>>>> = {
  storage: {
    repos: {
      keys: Object.keys(SITE_FORM),
      ids: [
        'storage:remotes',
        'storage:hosts',
        'storage:local',
        ...Object.values(SITE_FORM),
        ...['storage.remotes.scope', 'storage.assets.separate', 'storage.assets.scope'].map(ruleId),
      ],
      rowOf: (key) => SITE_FORM[key],
      node: (
        <div className="px-3 py-2" data-slot="storage-rules-form">
          <StorageRulesForm waiting={<SectionSkeleton sections={3} />} />
        </div>
      ),
    },
  },
}

// A line's own control and words, added to what the sign-in policy says of every line of its section.
const merged = (signin: RowExtra | undefined, own: RowExtra | undefined) =>
  signin && own ? { ...signin, ...own } : (own ?? signin)

// What says nothing while lockout is off.
const LOCKOUT_PARTS: ReadonlySet<string> = new Set(['signin.lockout.minutes', 'signin.lockout.scope'])
const offIn = (extra: RowExtra | undefined, shut: boolean): RowExtra | undefined => (shut ? { ...extra, shut } : extra)

// The site's settings of one section. A key the server lists and no place names is on the system status's tab, so that a
// newer server's setting is never out of reach.
export function SiteLines({ section }: { section: AdminSection }) {
  const q = useSiteSettings()
  const asked = useAskedSetting()
  const signin = useSigninRows(q.data?.settings ?? [], section === 'security')
  const tenancy = useTenancyRow(section === 'tenants')
  // While lockout is off its length and scope are not there, and what was typed in them goes.
  const lockout = useRowEdit<{ value?: unknown }>('site:signin.lockout.enabled')
  const minutes = useRowEdit<object>('site:signin.lockout.minutes')
  const scope = useRowEdit<object>('site:signin.lockout.scope')
  const stored = q.data?.settings.find((s) => s.key === 'signin.lockout.enabled')?.site.value
  const lockOff = (lockout.edit.value ?? stored) === false
  const typed = Object.keys(minutes.edit).length + Object.keys(scope.edit).length > 0
  useEffect(() => {
    if (!lockOff || !typed) return
    minutes.clear()
    scope.clear()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockOff, typed])
  if (q.isPending) return skeleton
  if (q.isError) return <ErrorState error={q.error} message={ts.loadFailed} onRetry={() => void q.refetch()} />
  const items = siteRows(q.data.settings).filter((s) => {
    if (s.key in SITE_FORM || Object.hasOwn(SITE_OWN, s.key)) return false
    // (The one a search or a link asks for is there whether the lockout is on or not: grayed.)
    if (lockOff && s.key !== asked && LOCKOUT_PARTS.has(s.key)) return false
    const place = sitePlace(s.key)
    return place ? place.section === section && place.tab === 'settings' && !!place.group : section === 'status'
  })
  const forced = siteForced(q.data.settings)
  const lines = (
    <Arranged
      items={items}
      groupOf={(key) => sitePlace(key)?.group}
      rowId={(s) => `site:${s.key}`}
      forms={SITE_FORMS[section]}
      asked={asked}
      openRow={asked ? `site:${asked}` : undefined}
      row={(s) =>
        s.key === 'daily.default' ? (
          <DailyDefaultLine key={s.key} s={s} />
        ) : (
          <SiteRow
            quiet
            key={`${s.key}:${JSON.stringify(s.site)}`}
            s={s}
            forced={forced}
            extra={offIn(
              merged(signin(s), thirdPartyRow(s.key) ?? tenancy(s.key) ?? dailyLanguagesRow(s.key)),
              lockOff && LOCKOUT_PARTS.has(s.key),
            )}
          />
        )
      }
    />
  )
  if (section !== 'security') return lines
  return (
    <>
      <SigninNotices />
      {lines}
    </>
  )
}

export function SiteSettingsTab({ section }: { section: AdminSection }) {
  return (
    <SettingsDraft key={section} className="grid min-w-0 grid-cols-1 gap-4">
      <SiteLines section={section} />
    </SettingsDraft>
  )
}

// The lines of one organization's settings: those `where` puts on this page, without what the organization is left
// nothing to choose for (for one who is not told what the site holds).
export function OrgLines({
  tenant,
  name,
  isSite,
  where,
  beside = false,
  keep,
}: {
  tenant: string
  name: string
  isSite: boolean
  where: (key: string) => Group | undefined | false
  // The page holds more than these lines: without any it says nothing.
  beside?: boolean
  // A key that has its line whether or not there is anything to choose.
  keep?: string
}) {
  const q = useTenantSettings(tenant)
  const leavesOut = useLeavesOutHeld()
  const asked = useAskedSetting()
  if (q.isPending) return skeleton
  if (q.isError) return <ErrorState error={q.error} message={ts.loadFailed} onRetry={() => void q.refetch()} />
  const items = tenantRows(q.data.settings).filter(
    (s: TenantSetting) =>
      where(s.key) !== false &&
      !(leavesOut && s.key !== keep && (nothingToChoose(s) || thirdPartyNothing(s, q.data.settings))),
  )
  if (items.length === 0) return leavesOut && !beside ? <SettingsNote>{ts.nothingHere}</SettingsNote> : null
  const forced = tenantForced(q.data.settings)
  const lines = (
    <Arranged
      items={items}
      groupOf={(key) => where(key) || undefined}
      rowId={(s) => `tenant:${tenant}:${s.key}`}
      asked={asked}
      openRow={asked ? `tenant:${tenant}:${asked}` : undefined}
      row={(s) => (
        <TenantRow
          key={`${tenant}:${s.key}:${JSON.stringify([s.site, s.tenant])}`}
          tenant={tenant}
          org={name}
          s={s}
          isSite={isSite}
          forced={forced}
          extra={
            s.key === 'daily.default'
              ? { words: dailyDefaultWords }
              : thirdPartyRow(s.key, { organization: s, leaveOut: leavesOut })
          }
        />
      )}
    />
  )
  if (!isSite) return lines
  // What the site's switch of a line does, and what a line that is not set means, once.
  return (
    <div className="grid min-w-0 gap-1">
      <div className="flex justify-end" data-slot="organization-help">
        <HelpPopover>
          <div className="grid gap-2">
            <p>{ts.tenantHelp}</p>
            <p>{ts.siteLockHelp}</p>
          </div>
        </HelpPopover>
      </div>
      {lines}
    </div>
  )
}

// The name of an organization, the person's own or another.
export function useOrgName(tenant: string): string {
  const own = ownTenantOf(useSession().data?.user)
  const other = useTenant(own?.id === tenant ? null : tenant)
  return (own?.id === tenant ? own.name : other.data?.name) ?? ''
}

// The ordinary line of one key among the parts of a page that is about it (who joins by a domain, borrowing the site's
// mail and daily text, SCIM): the value, following the level above, the rule for the level below, and the site's note,
// lock and, on the site's page of the organization, its force.
export function OrgLine({
  tenant,
  settingKey,
  after,
  leaveOut = false,
}: {
  tenant: string
  settingKey: string
  // The id of the page's entry that is saved before this is switched off.
  after?: string
  // Not there for one who is not told what the site holds, where there is nothing to choose.
  leaveOut?: boolean
}) {
  const q = useTenantSettings(tenant)
  const isSite = useAcrossSite()
  const name = useOrgName(tenant)
  const leavesOut = useLeavesOutHeld()
  const asked = useAskedSetting()
  const s = q.data && tenantRows(q.data.settings).find((x) => x.key === settingKey)
  if (!q.data || !s || (leaveOut && leavesOut && nothingToChoose(s))) return null
  const forced = tenantForced(q.data.settings)
  return (
    <Arranged
      items={[s]}
      groupOf={() => 'first'}
      rowId={() => `tenant:${tenant}:${settingKey}`}
      asked={asked}
      openRow={asked ? `tenant:${tenant}:${asked}` : undefined}
      row={(x) => (
        <TenantRow
          key={`${tenant}:${x.key}:${JSON.stringify([x.site, x.tenant])}`}
          tenant={tenant}
          org={name}
          s={x}
          isSite={isSite}
          forced={forced}
          extra={after ? { after: () => after } : undefined}
        />
      )}
    />
  )
}

// Which keys of an organization a page of its console shows, and under which group.
export const onOrgPage =
  (section: AdminSection, tab: string, { emergency = false } = {}) =>
  (key: string): Group | undefined | false => {
    if (!emergency && ORG_FORM.has(key)) return false
    const place: SettingPlace | undefined = orgPlace(key, { emergency })
    // A key no place names is with the system status's at the site; an organization has no such page: with its general.
    if (!place) return section === 'settings' && tab === 'general' ? undefined : false
    return place.section === section && place.tab === tab ? (place.group ?? 'first') : false
  }

// The parts of the strip on an organization's page seen by the site.
const PARTS = [
  'general',
  'users',
  'spaces',
  'storage',
  'exports',
  'security',
  'audit',
  'reports',
  'feedback',
  'secrets',
] as const
type Part = (typeof PARTS)[number]

// Edited on the organization page's own tabs: mail, daily text, sign-in.
const ELSEWHERE = new Set([
  'mail.useSite',
  'todos.email',
  'daily.own',
  'daily.api',
  'daily.default',
  'daily.useSiteApis',
  'domains.joinRole',
])

function partOf(key: string): Part {
  if (key === 'features.scim') return 'security'
  const section = orgPlace(key)?.section
  return PARTS.find((p) => p === section) ?? 'general'
}

const onPart =
  (part: Part) =>
  (key: string): Group | undefined | false => {
    if (ELSEWHERE.has(key) || partOf(key) !== part) return false
    return key === 'features.scim' ? 'first' : (orgPlace(key)?.group ?? 'first')
  }

// An organization's settings on its page at the site (`/admin/tenants/<id>/settings`): the same places as in its
// console, as a strip in the page, the one on show in the address (`group`). With changes, leaving asks first.
export function TenantSettings({ tenant, name, intro }: { tenant: string; name: string; intro?: ReactNode }) {
  const [search] = useSearchParams()
  const q = useTenantSettings(tenant)
  const leavesOut = useLeavesOutHeld()
  const held = new Set(
    (q.data ? tenantRows(q.data.settings) : [])
      .filter(
        (s) => !ELSEWHERE.has(s.key) && !(leavesOut && (nothingToChoose(s) || thirdPartyNothing(s, q.data!.settings))),
      )
      .map((s) => partOf(s.key)),
  )
  const parts = PARTS.filter((p) => p === 'general' || p === 'secrets' || held.has(p))
  const asked = search.get('group')
  const part = PARTS.find((p) => p === asked) ?? 'general'
  const to = (id: string) => {
    const next = new URLSearchParams(search)
    next.set('group', id)
    next.delete('setting')
    return `?${next.toString()}`
  }
  return (
    // Another part is another draft: the leave check (draft.tsx) asks first, and what was changed is given up.
    <SettingsDraft key={part} className="grid gap-6">
      {intro}
      <AdminTabs
        label={ts.groupsLabel}
        active={part}
        replace
        tabs={parts.map((id) => ({ key: id, label: ts.parts[id], to: to(id) }))}
      />
      {part === 'general' && <TenantLogo tenant={tenant} name={name} />}
      {part === 'secrets' ? (
        <SecretsSection tenant={tenant} name={name} />
      ) : (
        <OrgLines tenant={tenant} name={name} isSite where={onPart(part)} />
      )}
    </SettingsDraft>
  )
}
