import { useEffect, useRef, useState, useContext } from 'react'
import { useSearchParams } from 'react-router'
import { useOutside } from '@/components/settings/useSettings'
import { Check, ExternalLink, Link2, RefreshCw, Unlink } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import type { ConnectionLeftover, Provider } from '@/api/types'
import {
  useConnectionOwners,
  useConnections,
  useCreateSpace,
  useDisconnect,
  useDismissLeftover,
  useProvider,
  useSession,
} from '@/api/hooks'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { BrandIcon } from '@/components/brand/BrandIcon'
import { Button } from '@/components/ui/button'
import { absoluteTime, relativeTime } from '@/lib/time'
import { administers } from '@/lib/access'
import { t } from '@/i18n'
import { tg } from '@/i18n/github'
import { tf } from '@/i18n/forge'
import { tsg } from '@/i18n/setup'
import { Guide, GuideSwitch, type GuideStepDef } from '@/components/guide/Guide'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { DeviceConnectButton } from './DeviceConnect'
import { useGitHubInstallations } from '@/api/githubInstalls'
import { GitHubInstallations } from './GitHubInstallations'
import { SettingsNote, SettingsRow, SettingsRows, SettingsSection } from './SettingsParts'
import { CARD_EDGE, SECTION_STACK } from '@/lib/density'
import { Reveal, Rows, useOpening } from '@/components/ui/motion'
import { PageShown } from '@/components/ui/page-shown'

// The words of one platform's row. A platform with installations (an App people install) has its own words; the
// others take their name from the server, so the panel never names a platform by itself.
interface Labels {
  intro: string
  notConnected: string
  connect: string
  connectHelp: string
  // Only where there is an installation page to skip.
  authorizeOnly: string | null
  userAuthOff: string
  userAuthOffAdmin: string
  startFailed: string
  usedByHelp: string
  expiredBody: string
  disconnectTitle: string
  disconnectNone: string
  disconnected: string
  leftoverHelp: string
  failed: string
  errors: Record<string, string>
}

export function labelsFor(p: Provider): Labels {
  if (p.capabilities.installations) {
    const a = tg.account
    return {
      intro: a.intro,
      notConnected: a.notConnected,
      connect: a.connect,
      connectHelp: a.connectHelp,
      authorizeOnly: a.authorizeOnly,
      userAuthOff: a.userAuthOff,
      userAuthOffAdmin: a.userAuthOffAdmin,
      startFailed: a.startFailed,
      usedByHelp: a.usedByHelp,
      expiredBody: a.expiredBody,
      disconnectTitle: a.disconnectTitle,
      disconnectNone: a.disconnectNone,
      disconnected: a.disconnected,
      leftoverHelp: a.leftoverHelp,
      failed: a.failed,
      errors: a.errors,
    }
  }
  const f = tf.account
  const n = p.name
  return {
    intro: f.intro(n),
    notConnected: f.notConnected(n),
    connect: f.connect(n),
    connectHelp: f.connectHelp(n),
    authorizeOnly: null,
    userAuthOff: f.userAuthOff(n),
    userAuthOffAdmin: f.userAuthOffAdmin,
    startFailed: f.startFailed(n),
    usedByHelp: f.usedByHelp,
    expiredBody: f.expiredBody(n),
    disconnectTitle: f.disconnectTitle(n),
    disconnectNone: f.disconnectNone(n),
    disconnected: f.disconnected(n),
    leftoverHelp: f.leftoverHelp(n),
    failed: f.failed(n),
    errors: {
      denied: f.errors.denied(n),
      expired: f.errors.expired(),
      provider_error: f.errors.provider_error(n),
      account_in_use: f.errors.account_in_use(n),
      different_account: f.errors.different_account(n),
      last_method: f.errors.last_method(n),
      unknown: f.errors.unknown(),
    },
  }
}

// The account's connected accounts (accounts mode): one row per platform the server connects to. Connect an
// account, see how it stands, and disconnect, with a warning of how many spaces sync through it.
export function ConnectionsPanel() {
  const session = useSession()
  const info = useConnections(session.data?.mode === 'accounts' && !!session.data.user)
  const outside = useOutside('connections')
  if (info.isPending || !session.data) return <SectionSkeleton />
  if (info.isError)
    return (
      <ErrorState
        error={info.error}
        message={t.fmt.labeled(t.settings.loadFailed, info.error.message)}
        onRetry={() => void info.refetch()}
      />
    )
  const admin = administers(session.data.user)
  // Only the platforms a person can connect an account to, and that the server has set up.
  const rows = info.data.providers.filter((p) => p.capabilities.connectAccount && p.configured)
  // The providers one installs an App of the site at. Each installation stands in its provider's block; one of a
  // provider that has no block here, in the first such block, else in the first block.
  const installers = rows.filter((p) => p.capabilities.installations && p.owner === 'site').map((p) => p.id)
  const rest = installers[0] ?? rows[0]?.id
  return (
    <div className={`flex flex-col ${SECTION_STACK}`}>
      <Failure providers={info.data.providers} />
      {rows.length === 0 ? (
        <>
          <SettingsNote>
            {tg.account.notConfigured}
            {admin ? ` ${tg.account.notConfiguredAdmin}` : ''}
          </SettingsNote>
          {/* No block to stand in: what is installed already is still within reach. */}
          <GitHubInstallations of="mine" returnTo={outside.back} quiet />
        </>
      ) : (
        rows.map((p) => (
          <ProviderRow
            key={p.id}
            provider={p}
            admin={admin}
            installer={installers.includes(p.id)}
            takes={
              installers.includes(p.id) || p.id === rest
                ? (id) =>
                    installers.includes(p.id)
                      ? id === p.id || (p.id === rest && !installers.includes(id))
                      : !installers.includes(id)
                : undefined
            }
          />
        ))
      )}
    </div>
  )
}

// One platform: its reminders of places that did not finish syncing, then the account.
function ProviderRow({
  provider,
  admin,
  installer,
  takes,
}: {
  provider: Provider
  admin: boolean
  // Whether an App of the site is installed at this provider.
  installer: boolean
  // The installations that stand in this block; none where nothing is installed for this provider.
  takes?: (provider: string) => boolean
}) {
  const { app, userAuthorization, connection, leftovers } = provider
  const labels = labelsFor(provider)
  // Connected and not take each other's place.
  const account = useOpening<HTMLDivElement>(connection === null ? 'none' : 'connected')
  const outside = useOutside('connections')
  // Not connected, the name and one button: what connecting takes is in the dialog it opens.
  const [asking, setAsking] = useState(false)
  const starts = connection === null && userAuthorization
  // Connected meanwhile: the dialog is done with, also for after a later disconnect.
  if (asking && !starts) setAsking(false)
  const installs = useGitHubInstallations('mine', !!takes).data
  const installed = !!takes && [...(installs?.items ?? []), ...(installs?.pending ?? [])].some((i) => takes(i.provider))
  const appLink = app && (
    <p className="text-xs text-muted-foreground">
      <a
        className="inline-flex items-center gap-1 underline underline-offset-4"
        href={app.installUrl}
        target="_blank"
        rel="noreferrer noopener"
      >
        {tg.account.install(app.name)}
        <ExternalLink className="size-3 shrink-0" />
      </a>
    </p>
  )
  return (
    <div className="flex flex-col gap-6" data-provider={provider.id}>
      <Reveal open={leftovers.length > 0}>
        <Leftovers provider={provider.id} items={leftovers} help={labels.leftoverHelp} />
      </Reveal>
      <SettingsSection
        title={provider.name}
        id={`connection-${provider.id}-title`}
        icon={<BrandIcon type={provider.type} className="size-4" />}
        help={
          !starts || installed ? (
            <div className="grid gap-2">
              {!starts && <p>{labels.intro}</p>}
              {(installer || installed) && <p>{tg.installs.introMine}</p>}
            </div>
          ) : undefined
        }
        actions={
          starts && (
            <Button type="button" variant="outline" data-connect onClick={() => setAsking(true)}>
              {labels.connect}
            </Button>
          )
        }
      >
        {!starts && (
          <div ref={account}>
            {connection === null ? (
              <Connect
                provider={provider.id}
                enabled={false}
                admin={admin}
                label={labels.connect}
                labels={labels}
                install={provider.capabilities.installations}
              />
            ) : (
              <Connected provider={provider.id} labels={labels} installs={provider.capabilities.installations} />
            )}
          </div>
        )}
        {!starts && appLink}
        {takes && (
          <GitHubInstallations of="mine" returnTo={outside.back} takes={takes} own={provider.id} quiet={starts} />
        )}
      </SettingsSection>
      {starts && (
        <ResponsiveDialog open={asking} onOpenChange={setAsking} title={labels.connect} description={labels.intro}>
          <div className="flex min-w-0 flex-col gap-4 py-1" data-connecting={provider.id}>
            <GuideSwitch
              initial="guide"
              guide={<ConnectGuide p={provider} labels={labels} />}
              form={
                <Connect
                  provider={provider.id}
                  enabled
                  admin={admin}
                  label={labels.connect}
                  labels={labels}
                  install={provider.capabilities.installations}
                />
              }
            />
            {appLink}
            {takes && (
              <GitHubInstallations of="mine" returnTo={outside.back} takes={takes} own={provider.id} inDialog />
            )}
          </div>
        </ResponsiveDialog>
      )}
    </div>
  )
}

// `?connection_error=` from a connection that failed at the platform: shown once, then taken out of the address.
function Failure({ providers }: { providers: Provider[] }) {
  const [params, setParams] = useSearchParams()
  const [code] = useState(() => params.get('connection_error') ?? '')
  const [id] = useState(() => params.get('provider') ?? '')
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (params.has('connection_error'))
      setParams(
        (p) => {
          const next = new URLSearchParams(p)
          next.delete('connection_error')
          next.delete('provider')
          return next
        },
        { replace: true },
      )
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Unseen until the page is there (ui/page-gate), where nothing takes the focus.
  const shown = useContext(PageShown)
  useEffect(() => {
    if (shown && code) ref.current?.focus()
  }, [shown, code])
  if (!code) return null
  // The words of the platform the attempt was for (GitHub's when the address does not say).
  const named = providers.find((p) => p.id === id)
  const labels = named
    ? labelsFor(named)
    : labelsFor(providers.find((p) => p.capabilities.installations) ?? providers[0])
  // Own keys only: a code like `constructor` is not a message.
  const message = Object.hasOwn(labels.errors, code) ? labels.errors[code] : labels.errors.unknown
  return (
    <Reveal open>
      <FormMessage focusRef={ref}>{t.fmt.labeled(labels.failed, message)}</FormMessage>
    </Reveal>
  )
}

// Starts connecting on a platform: the address it sends the browser to, and where to come back to.
function useStartConnect(provider: string, labels: Labels) {
  const outside = useOutside('connections')
  // Which of the two ways was taken: its button shows the wait.
  const [via, setVia] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const go = async (viaInstall: boolean) => {
    setVia(viaInstall)
    setBusy(true)
    setError('')
    try {
      // Back here, on this section.
      const { url } = await api.connectionStart(provider, outside.back, viaInstall)
      outside.leave(url)
    } catch (e) {
      setBusy(false)
      setError(e instanceof ApiError ? e.message : labels.startFailed)
    }
  }
  return { busy, via, error, go }
}

// The first connection, step by step: what to have ready on the platform, what it will ask, then the button. The
// plain buttons are "Advanced".
function ConnectGuide({ p, labels }: { p: Provider; labels: Labels }) {
  const { busy, error, go } = useStartConnect(p.id, labels)
  const g = tsg.connect
  const install = p.capabilities.installations
  const home = p.host ? `https://${p.host}` : install ? 'https://github.com' : ''
  const steps: GuideStepDef[] = [
    {
      id: 'ready',
      title: g.ready.title(p.name),
      outside: true,
      body: <p>{g.ready.body(p.name)}</p>,
      links: home ? [{ label: g.ready.open(p.name), href: home }] : [],
    },
    ...(install
      ? [
          {
            id: 'app',
            title: g.app.title,
            outside: true,
            body: <p>{g.app.body}</p>,
            links: p.app ? [{ label: g.app.install(p.app.name), href: p.app.installUrl }] : [],
          },
        ]
      : []),
    {
      id: 'allow',
      title: g.allow.title(p.name),
      outside: false,
      body: (
        <>
          <p>{g.allow.body(p.name)}</p>
          <p>{g.back.body}</p>
          <Reveal open={!!error}>
            <FormMessage>{error}</FormMessage>
          </Reveal>
        </>
      ),
    },
  ]
  return (
    <Guide
      title={g.title(p.name)}
      intro={g.intro}
      bare
      steps={steps}
      finish={{ label: labels.connect, onClick: () => void go(install), pending: busy }}
    />
  )
}

// Connect goes to the App's installation page, which authorizes the person in the same flow (so installing on
// their own account and connecting it are one step); `install` false goes to the authorization page alone, for a
// person who has the App installed already.
function Connect({
  provider,
  enabled,
  admin,
  label,
  labels,
  install,
}: {
  provider: string
  enabled: boolean
  admin: boolean
  label: string
  labels: Labels
  // The platform has an installation page that authorizes in the same step.
  install: boolean
}) {
  const { busy, via, error, go } = useStartConnect(provider, labels)
  if (!enabled)
    return (
      <SettingsNote>
        {labels.userAuthOff}
        {admin ? ` ${labels.userAuthOffAdmin}` : ''}
      </SettingsNote>
    )
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">{labels.notConnected}</p>
      <p className="text-xs text-muted-foreground">{labels.connectHelp}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={() => void go(install)} busy={busy && via === install && label} disabled={busy}>
          {label}
        </Button>
        {labels.authorizeOnly && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void go(false)}
            busy={busy && !via && labels.authorizeOnly}
            disabled={busy}
          >
            <Check aria-hidden="true" />
            {labels.authorizeOnly}
          </Button>
        )}
        {install && <DeviceConnectButton provider={provider} disabled={busy} />}
      </div>
      <Reveal open={!!error}>
        <FormMessage>{error}</FormMessage>
      </Reveal>
    </div>
  )
}

function Connected({ provider, labels, installs }: { provider: string; labels: Labels; installs: boolean }) {
  const info = useProvider(provider)
  const disconnect = useDisconnect()
  const [confirm, setConfirm] = useState(false)
  const a = info.data?.connection
  if (!a) return null
  const expired = a.state === 'expired'
  const doDisconnect = async () => {
    try {
      await disconnect.mutateAsync(provider)
      setConfirm(false)
      toast.success(labels.disconnected)
    } catch (e) {
      setConfirm(false)
      toast.error(t.fmt.labeled(tg.account.disconnectFailed, e instanceof Error ? e.message : ''))
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <SettingsRows>
        <SettingsRow key="account" inline title={tg.account.account}>
          <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-medium break-all">
            {a.login}
            <Badge variant={expired ? 'destructive' : 'secondary'}>
              {expired ? tg.account.stateExpired : tg.account.stateOk}
            </Badge>
          </span>
        </SettingsRow>
        <SettingsRow key="connected" inline title={tg.account.connectedAt}>
          <span className="text-sm" title={absoluteTime(a.connected)}>
            {relativeTime(a.connected)}
          </span>
        </SettingsRow>
        {a.refreshExpires && !expired && (
          <SettingsRow key="renews" inline title={tg.account.renews} more={tg.account.renewsHelp}>
            <span className="text-sm" title={absoluteTime(a.refreshExpires)}>
              {absoluteTime(a.refreshExpires)}
            </span>
          </SettingsRow>
        )}
        <SettingsRow key="used" inline title={tg.account.usedBy} more={labels.usedByHelp}>
          <span className="text-sm tabular-nums">{tg.account.spaces(a.spaces)}</span>
        </SettingsRow>
      </SettingsRows>
      {!expired && installs && <NeedsInstall provider={provider} login={a.login} />}
      <Reveal open={!expired && !!a.admin}>
        <div
          role="alert"
          data-testid="connection-admin-warning"
          className={`grid grid-cols-1 gap-1 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm ${CARD_EDGE}`}
        >
          <p className="font-medium">{tf.account.adminTitle}</p>
          <p className="text-muted-foreground">{tf.account.adminBody(info.data?.name ?? '')}</p>
        </div>
      </Reveal>
      <Reveal open={expired}>
        <div
          role="alert"
          className={`grid grid-cols-1 gap-1 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm ${CARD_EDGE}`}
        >
          <p className="font-medium">{tg.account.expiredTitle}</p>
          <p className="text-muted-foreground">{labels.expiredBody}</p>
        </div>
      </Reveal>
      <div className="flex flex-wrap gap-2">
        {expired && (
          <Connect
            provider={provider}
            enabled
            admin={false}
            label={tg.account.reconnect}
            labels={labels}
            install={installs}
          />
        )}
        <Button type="button" variant="outline" onClick={() => setConfirm(true)}>
          <Unlink aria-hidden="true" />
          {tg.account.disconnect}
        </Button>
      </div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{labels.disconnectTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {a.spaces > 0 ? tg.account.disconnectWarn(a.spaces) : labels.disconnectNone}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tg.account.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              busy={disconnect.isPending && tg.account.disconnectConfirm}
              onClick={() => void doDisconnect()}
            >
              {tg.account.disconnectConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// The person's own account, when the App is not installed there: GitHub lets nothing be made in it until it is.
// One installation page connects and installs in the same step.
function NeedsInstall({ provider, login }: { provider: string; login: string }) {
  const owners = useConnectionOwners(provider)
  const outside = useOutside('connections')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const own = owners.data?.pages[0]?.items.find((o) => o.type === 'User' && o.needsInstall)
  const go = async () => {
    setBusy(true)
    setError('')
    try {
      const { url } = await api.connectionStart(provider, outside.back, true)
      outside.leave(url)
    } catch (e) {
      setBusy(false)
      setError(e instanceof ApiError ? e.message : tg.account.startFailed)
    }
  }
  // Known only after GitHub was asked: it opens its own room.
  return (
    <Reveal open={!!own}>
      {own && (
        <div
          role="status"
          className={`flex flex-col gap-2 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm ${CARD_EDGE}`}
        >
          <p className="font-medium break-words">{tg.account.needsInstallTitle(login)}</p>
          <p className="text-muted-foreground">{tg.account.needsInstallBody}</p>
          <div>
            <Button type="button" size="sm" onClick={() => void go()} busy={busy && tg.account.installOnMine}>
              <Link2 aria-hidden="true" />
              {tg.account.installOnMine}
            </Button>
          </div>
          <Reveal open={!!error}>
            <FormMessage>{error}</FormMessage>
          </Reveal>
        </div>
      )}
    </Reveal>
  )
}

// Places on the platform a failed attempt to make a space left empty. Nothing there was deleted;
// the person syncs a space to one and tries again, or says they deleted it.
function Leftovers({ provider, items, help }: { provider: string; items: ConnectionLeftover[]; help: string }) {
  return (
    <SettingsSection title={tg.account.leftoverTitle} id={`connection-${provider}-leftovers-title`} description={help}>
      <Rows className="divide-y divide-border/60 rounded-lg border">
        {items.map((l) => (
          <Leftover key={l.repoId} provider={provider} item={l} />
        ))}
      </Rows>
    </SettingsSection>
  )
}

function Leftover({ provider, item: l }: { provider: string; item: ConnectionLeftover }) {
  const create = useCreateSpace()
  const dismiss = useDismissLeftover()
  const [error, setError] = useState('')
  const [owner, name] = l.fullName.split('/')
  const retry = async () => {
    setError('')
    try {
      const space = await create.mutateAsync({ name: l.spaceName, sync: { provider, owner, name, create: false } })
      toast.success(tg.account.leftoverRetried(space.name, l.fullName))
    } catch (e) {
      setError(t.fmt.labeled(tg.account.leftoverFailed, e instanceof ApiError ? e.message : tg.account.errors.unknown))
    }
  }
  const forget = async () => {
    setError('')
    try {
      await dismiss.mutateAsync({ provider, repoId: l.repoId })
    } catch (e) {
      setError(
        t.fmt.labeled(tg.account.leftoverDismissFailed, e instanceof ApiError ? e.message : tg.account.errors.unknown),
      )
    }
  }
  const busy = create.isPending || dismiss.isPending
  return (
    <li className={`grid grid-cols-1 gap-2 px-3 py-3 @xl:grid-cols-[minmax(0,1fr)_auto] @xl:items-center ${CARD_EDGE}`}>
      <div className="min-w-0">
        <p className="text-sm font-medium break-all">
          {/^https?:\/\//.test(l.htmlUrl) ? (
            <a
              className="inline-flex items-center gap-1 underline underline-offset-4"
              href={l.htmlUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              {l.fullName}
              <ExternalLink className="size-3 shrink-0" />
            </a>
          ) : (
            l.fullName
          )}
        </p>
        <p className="text-xs text-muted-foreground break-words">
          {tg.account.leftoverFor(l.spaceName, relativeTime(l.created))}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          busy={create.isPending && tg.account.leftoverRetry}
          disabled={busy}
          onClick={() => void retry()}
        >
          <RefreshCw aria-hidden="true" />
          {tg.account.leftoverRetry}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          busy={dismiss.isPending && tg.account.leftoverDismiss}
          disabled={busy}
          onClick={() => void forget()}
        >
          {tg.account.leftoverDismiss}
        </Button>
      </div>
      <Reveal open={!!error} className="@xl:col-span-2">
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      </Reveal>
    </li>
  )
}
