import { useId, useState } from 'react'
import { Link } from 'react-router'
import { ExternalLink } from 'lucide-react'
import { useAdminSpaces, usePutSetting, useWelcome } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import type { WelcomeState, WelcomeStatus } from '@/api/types'
import { ErrorState } from '@/components/common'
import { PanelSkeleton } from '@/components/skeletons'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { apiErrorText } from '@/i18n/apiErrors'
import { tw } from '@/i18n/welcome'
import { ownTenantOf } from '@/lib/access'
import { formatBytes } from '@/lib/bytes'
import { HOME_TENANT } from '@/lib/currentTenant'
import { spaceUrls } from '@/lib/urls'
import { useAcrossSite, useScope } from './TenantScope'
import { BlockError, BlockPart, Changed } from './settings/Changed'
import { SettingsDraft, useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'

// The welcome pages (docs/api.md, "Welcome pages"), in the site's console and in an organization's: the space whose pages
// a new person is given a copy of, how it measures against the caps, whether the site locks it, and a link to look at it.
// The value is the setting `welcome.space` of the layer the console is in; the site's console may lock it for everyone. The
// page saves it with its bar.

const KEY = 'welcome.space'
// The value of the picker that follows the site's template (an organization's own layer holds nothing).
const FOLLOW = '__follow__'
const PART = 'welcome:space'

// The one page of both consoles (the nav loads a page without props).
export function WelcomePanel() {
  const isSite = useAcrossSite()
  const scope = useScope()
  const me = useSession().data?.user
  const tenant = isSite ? undefined : (scope ?? ownTenantOf(me)?.id)
  if (!isSite && !tenant) return null
  return <Welcome tenant={tenant} />
}

function Welcome({ tenant }: { tenant: string | undefined }) {
  const q = useWelcome(tenant)
  return (
    <div className="grid min-w-0 max-w-3xl gap-6" data-slot="welcome-panel">
      <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
        {tenant ? tw.helpOrg : tw.helpSite}
      </p>
      {q.isPending ? (
        <PanelSkeleton />
      ) : q.isError ? (
        <ErrorState message={tw.loadFailed} onRetry={() => void q.refetch()} />
      ) : (
        // Keyed by what was saved, so the form starts again from it.
        <SettingsDraft key={tenant ?? ''} className="grid gap-6">
          <Form key={`${q.data.own}|${q.data.locked}|${q.data.effective.space}`} tenant={tenant} status={q.data} />
        </SettingsDraft>
      )}
    </div>
  )
}

function Form({ tenant, status }: { tenant: string | undefined; status: WelcomeStatus }) {
  const ids = { pick: useId(), lock: useId(), search: useId(), hint: useId() }
  const [search, setSearch] = useState('')
  // What the layer holds: a space id, "" for none, and for an organization that holds nothing (follows the site) FOLLOW.
  // The server says which (`follows`): "" alone cannot tell none from following.
  const start = tenant && status.follows ? FOLLOW : status.own
  const ownLocked = !tenant && status.locked
  const form = useFormValues<{ value: string; lock: boolean }>({ value: start, lock: ownLocked })
  const { value, lock } = form.values
  const put = usePutSetting()
  const store = useSettingsDraft()?.store
  const spaces = useAdminSpaces(search)
  // The spaces a layer may name: the site's scope for the site's own value; that and the organization's own for an
  // organization's (the server judges the rest, the caller's access to the space included).
  const listed = (spaces.data?.pages.flatMap((p) => p.items) ?? []).filter(
    (s) => !s.personal && ((s.tenant ?? HOME_TENANT) === HOME_TENANT || (!!tenant && s.tenant === tenant)),
  )
  const current = status.template
  const blocked = !!tenant && status.locked
  const { saving } = useDraftBlock(
    form.changed.length > 0 && !blocked ? [PART] : [],
    () => {
      const body: { tenant?: string; key: string; value?: unknown; lower?: { mode: 'allow' | 'lock' } } = {
        tenant,
        key: KEY,
      }
      body.value = value === FOLLOW ? null : value
      if (!tenant) body.lower = { mode: lock ? 'lock' : 'allow' }
      return async () => {
        store?.setMessage(PART, null)
        try {
          await put.mutateAsync(body)
          return true
        } catch (e) {
          store?.setMessage(PART, {
            tone: 'error',
            text: (e instanceof ApiError ? apiErrorText(e.code, {}, e.message) : undefined) ?? tw.failed,
          })
          return false
        }
      }
    },
    form.reset,
  )
  return (
    <SettingsSection title={tw.title} id="welcome-heading">
      <BlockPart id={PART}>
        <div className="grid gap-4" data-slot="welcome-form">
          {blocked && (
            <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm" data-slot="welcome-locked">
              {tw.lock.lockedBySite}
            </p>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor={ids.search}>{tw.searchLabel}</Label>
            <Input
              id={ids.search}
              type="search"
              value={search}
              placeholder={tw.search}
              className="min-h-11 lg:min-h-8"
              disabled={blocked || saving}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Changed on={form.changed.includes('value')} className="grid gap-1.5">
            <Label htmlFor={ids.pick}>{tw.pickLabel}</Label>
            <NativeSelect
              id={ids.pick}
              aria-describedby={ids.hint}
              value={value}
              disabled={blocked || saving}
              className="min-h-11 lg:min-h-8"
              onChange={(e) => form.set({ value: e.target.value })}
            >
              {tenant && <option value={FOLLOW}>{tw.status.inherited}</option>}
              <option value="">{tw.none}</option>
              {/* The space in use stays in the list even when the search leaves it out. */}
              {current && value === current.id && !listed.some((s) => s.id === current.id) && (
                <option value={current.id}>{current.name || current.id}</option>
              )}
              {listed.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
            <p id={ids.hint} className="text-xs text-muted-foreground">
              {tw.personalHint} {!tenant && tw.siteHint}
            </p>
            {spaces.isSuccess && listed.length === 0 && (
              <p className="text-xs text-muted-foreground" data-slot="welcome-no-match">
                {tw.noMatch}
              </p>
            )}
          </Changed>
          {!tenant && (
            <Changed on={form.changed.includes('lock')}>
              <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1" htmlFor={ids.lock}>
                <Switch
                  disabled={saving}
                  id={ids.lock}
                  checked={lock}
                  onCheckedChange={(on) => form.set({ lock: on })}
                  aria-describedby={`${ids.lock}-help`}
                  className="mt-0.5"
                />
                <span className="grid gap-0.5">
                  <span className="text-sm leading-snug font-medium">{tw.lock.label}</span>
                  <span id={`${ids.lock}-help`} className="text-xs text-muted-foreground">
                    {tw.lock.help}
                  </span>
                </span>
              </label>
            </Changed>
          )}
          <BlockError id={PART} />
        </div>
      </BlockPart>
      <Template status={status} tenant={tenant} />
    </SettingsSection>
  )
}

function Template({ status, tenant }: { status: WelcomeStatus; tenant: string | undefined }) {
  const t = status.template
  const source = status.effective.source
  return (
    <div className="mt-4 grid gap-2 rounded-lg border p-4 text-sm" data-slot="welcome-status">
      <h4 className="font-medium">{tw.status.heading}</h4>
      {!t ? (
        <p className="text-muted-foreground" data-slot="welcome-unset">
          {tenant && !status.follows && status.effective.source !== 'site' ? tw.status.noneOwn : tw.status.unset}
        </p>
      ) : (
        <>
          <p>
            <span className="font-medium">{t.name || t.id}</span>
            {t.tenant && !tenant ? tw.inOrg(t.tenant.name) : ''}{' '}
            <span className="text-muted-foreground" data-slot="welcome-state" data-state={t.state}>
              — {t.state === 'ok' ? tw.status.ok : tw.status[t.state]}
            </span>
          </p>
          {measured(t.state) && (
            <p className="text-muted-foreground" data-slot="welcome-size">
              {tw.status.pages(t.pages, status.caps.pages)} ·{' '}
              {tw.status.size(formatBytes(t.bytes), formatBytes(status.caps.bytes))}
            </p>
          )}
          {tenant && (
            <p className="text-xs text-muted-foreground" data-slot="welcome-source">
              {source === 'site' ? tw.status.site : tw.status.own}
            </p>
          )}
          {t.state !== 'missing' && t.state !== 'not_allowed' && t.id !== '' && (
            <Link
              to={spaceUrls(t.id).home()}
              className="inline-flex min-h-11 items-center gap-1 text-primary underline-offset-4 hover:underline lg:min-h-8"
              data-slot="welcome-preview"
              title={tw.previewHint}
            >
              {tw.preview}
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Link>
          )}
        </>
      )}
      <p className="text-xs text-muted-foreground">{tw.status.capsNote}</p>
    </div>
  )
}

// The states in which the counts were measured now (an evicted or archived template is not restored to be counted).
const measured = (state: WelcomeState) => state === 'ok' || state === 'too_large'
