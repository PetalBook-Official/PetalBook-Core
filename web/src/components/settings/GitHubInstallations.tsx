import { useEffect, useId, useRef, useState, type FormEvent, useContext } from 'react'
import { useSearchParams } from 'react-router'
import { CircleAlert, ExternalLink, Lock, Plus, RefreshCw, Unlink } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useConnections, useSession } from '@/api/hooks'
import { useOutside } from '@/components/settings/useSettings'
import { useStorageTarget } from '@/api/storageTarget'
import { useScope } from '@/components/admin/TenantScope'
import {
  PENDING_RETRY_MS,
  githubInstallsApi,
  useDisconnectGitHubInstallation,
  useGitHubInstallationRepos,
  useGitHubInstallations,
  useGitHubInstallationSpaces,
} from '@/api/githubInstalls'
import type { GitHubInstallation, GitHubInstallationsOf, GitHubPendingClaim, Provider } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { SectionSkeleton, BoxRowsSkeleton } from '@/components/skeletons'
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
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Label } from '@/components/ui/label'
import { useFeature } from '@/lib/features'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { tg } from '@/i18n/github'
import { tsg } from '@/i18n/setup'
import { Guide, GuideSwitch, type GuideStepDef } from '@/components/guide/Guide'
import { SettingsNote, SettingsSection } from './SettingsParts'
import { ownTenantOf } from '@/lib/access'
import { CARD_EDGE } from '@/lib/density'
import { Arrive, Reveal, Rows } from '@/components/ui/motion'
import { PageShown } from '@/components/ui/page-shown'
import { ScrollDown } from '@/components/ui/scroll-down'

// The installations of the site's GitHub App that belong to one owner (docs/api.md, "The GitHub provider",
// "Installations"): the person's own, in their settings, and the organization's, in its console. Both offer "Install
// on GitHub", show each installation with its owner, the spaces on it and its repositories, and disconnect it after
// saying which spaces lose GitHub access. The server decides who may: this only shows what it allows.
export function GitHubInstallations({
  of,
  returnTo,
  quiet = false,
  takes,
  own,
  inDialog = false,
}: {
  of: GitHubInstallationsOf
  returnTo: string
  // Only where there is something to list, or somebody is back from GitHub with a claim.
  quiet?: boolean
  // Inside the block of a provider, with no heading of its own: the providers this block stands for. The block says in
  // its "?" what an installation is for.
  takes?: (provider: string) => boolean
  // The block's own provider: an installation of any other is shown with its provider's name.
  own?: string
  // In the connect dialog of a block: only while the page under it shows nothing.
  inDialog?: boolean
}) {
  const c = tg.installs
  const connections = useConnections()
  // The providers an installation can be made at: set up ones with an App, the organization's own for the
  // organization only (a person does not install at it).
  const providers = (connections.data?.providers ?? []).filter(
    (p) =>
      p.capabilities.installations && p.configured && (of === 'org' || p.owner === 'site') && (takes?.(p.id) ?? true),
  )
  const configured = providers.length > 0
  // Back from GitHub with a claim that waits for its event: the list is read again a few times (see List).
  const [params] = useSearchParams()
  const [justBack] = useState(() => params.has('connection_pending'))
  const list = useGitHubInstallations(of, quiet)
  const mine = takes || (() => true)
  const some = !!list.data && [...list.data.items, ...list.data.pending].some((i) => mine(i.provider))
  // What stands on the page does not stand in the dialog over it as well.
  const onPage = justBack || list.isError || some
  if ((quiet && !onPage) || (inDialog && onPage)) return null
  // Nothing until the providers are known; what they say then opens its room.
  const body = (
    <Reveal open={!connections.isPending}>
      {!configured && !takes ? (
        <SettingsNote>{c.notConfigured}</SettingsNote>
      ) : (
        // In a block that stands for no provider with an App, only what is installed already.
        (configured || onPage) && (
          <div className="flex flex-col gap-3">
            {inDialog && <p className="text-xs text-muted-foreground">{c.introMine}</p>}
            {configured && <Install of={of} returnTo={returnTo} providers={providers} quiet={!!takes} />}
            <List of={of} justBack={justBack} providers={providers} takes={takes} own={own} />
          </div>
        )
      )}
    </Reveal>
  )
  if (takes)
    return (
      <div role="group" aria-label={c.titleMine}>
        {body}
      </div>
    )
  return (
    <SettingsSection
      title={of === 'mine' ? c.titleMine : c.titleOrg}
      id={`github-installs-${of}-title`}
      description={of === 'org' ? c.introOrg : undefined}
      help={of === 'mine' ? c.introMine : undefined}
      icon={<BrandIcon type="github" className="size-4" />}
    >
      {of === 'org' && <Returned />}
      {body}
    </SettingsSection>
  )
}

const orgName = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/

// "Install on GitHub": to the App's installation page; GitHub sends the browser back here. An organization names its
// GitHub organization first: only an installation there is connected to it.
function Install({
  of,
  returnTo,
  providers,
  quiet,
}: {
  of: GitHubInstallationsOf
  returnTo: string
  providers: Provider[]
  // Beside an account's own button, the lesser of the two.
  quiet: boolean
}) {
  const c = tg.installs
  const on = useFeature('features.githubConnect')
  const [account, setAccount] = useState('')
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState('')
  const field = useId()
  const outside = useOutside('connections')
  // The first provider unless the person says another (it is the only one on most servers).
  const provider = providers.some((p) => p.id === chosen) ? chosen : (providers[0]?.id ?? 'github')
  const start = useMutation({
    mutationFn: () =>
      githubInstallsApi.start(
        of,
        returnTo,
        of === 'org' ? account.trim() : undefined,
        provider === 'github' ? undefined : provider,
      ),
    onSuccess: ({ url }) => outside.leave(url),
    onError: (e) => setError(e instanceof ApiError ? e.message : c.startFailed),
  })
  // Not known yet: neither the form nor the note, so that the form is not shown and then taken away.
  if (on === 'unknown') return null
  if (on === 'off') return <SettingsNote>{c.off}</SettingsNote>
  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    setError('')
    if (of === 'org' && !orgName.test(account.trim())) {
      setError(c.accountInvalid)
      return
    }
    start.mutate()
  }
  const providerPick = providers.length > 1 && (
    <div className="grid grid-cols-1 gap-1.5">
      <Label htmlFor={`${field}-provider`}>{c.provider}</Label>
      <NativeSelect
        id={`${field}-provider`}
        value={provider}
        onChange={(e) => setChosen(e.target.value)}
        className="max-w-sm"
      >
        {providers.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
            {p.host ? ` (${p.host})` : ''}
          </option>
        ))}
      </NativeSelect>
    </div>
  )
  const accountField = (
    <div className="grid grid-cols-1 gap-1.5">
      <Label htmlFor={field}>{c.account}</Label>
      <Input
        id={field}
        value={account}
        onChange={(e) => setAccount(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        aria-describedby={`${field}-help`}
        className="max-w-sm"
      />
      <p id={`${field}-help`} className="text-xs text-muted-foreground">
        {c.accountHelp}
      </p>
    </div>
  )
  const form = (
    <form className="flex flex-col gap-2" onSubmit={submit} noValidate>
      {providerPick}
      {of === 'org' && accountField}
      <div>
        <Button type="submit" variant={quiet ? 'outline' : 'default'} busy={start.isPending && c.installing}>
          <Plus aria-hidden="true" />
          {c.install}
        </Button>
      </div>
      <Reveal open={!!error}>
        <FormMessage>{error}</FormMessage>
      </Reveal>
    </form>
  )
  // An organization's GitHub account has to agree through its owner: that is told, step by step. A person's own
  // account is one button.
  if (of !== 'org') return form
  const g = tsg.org
  const steps: GuideStepDef[] = [
    {
      id: 'owner',
      title: g.owner.title,
      outside: true,
      body: <p>{g.owner.body}</p>,
      links: [{ label: g.owner.open, href: 'https://github.com/settings/organizations' }],
    },
    {
      id: 'name',
      title: g.name.title,
      outside: false,
      body: <p>{g.name.body}</p>,
      children: (
        <>
          {providerPick}
          {accountField}
        </>
      ),
      ready: orgName.test(account.trim()),
      hint: g.name.needed,
    },
    {
      id: 'go',
      title: g.go.title,
      outside: false,
      body: (
        <>
          <p>{g.go.body}</p>
          <Reveal open={!!error}>
            <FormMessage>{error}</FormMessage>
          </Reveal>
        </>
      ),
    },
  ]
  return (
    <GuideSwitch
      initial="guide"
      guide={
        <Guide
          title={g.title}
          intro={g.intro}
          steps={steps}
          finish={{ label: c.install, onClick: () => submit(), pending: start.isPending }}
        />
      }
      form={form}
    />
  )
}

// `?connection_error=` on the organization's console, from an installation that was not connected: shown once, then
// taken out of the address. (The person's own come back to their settings, which say it there.) `?connection_pending=`
// says the claim waits for GitHub: the list below shows it as connecting, so it is only taken out.
function Returned() {
  const [params, setParams] = useSearchParams()
  const [code] = useState(() => params.get('connection_error') ?? '')
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (params.has('connection_error') || params.has('connection_pending'))
      setParams(
        (p) => {
          const next = new URLSearchParams(p)
          next.delete('connection_error')
          next.delete('connection_pending')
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
  const r = tg.installs.returned as Record<string, string>
  return (
    <Reveal open>
      <FormMessage focusRef={ref}>{Object.hasOwn(r, code) ? r[code] : r.unknown}</FormMessage>
    </Reveal>
  )
}

function List({
  of,
  justBack,
  providers,
  takes = () => true,
  own,
}: {
  of: GitHubInstallationsOf
  justBack: boolean
  providers: Provider[]
  takes?: (provider: string) => boolean
  own?: string
}) {
  const c = tg.installs
  const known = useConnections().data?.providers
  const list = useGitHubInstallations(of)
  const waiting = list.data?.pending.some((p) => p.error === '') === true
  const { refetch } = list
  // GitHub's event mostly comes within seconds of the browser: read again at 1, 2 and 4 seconds, while a claim
  // still waits, then stop. No polling after that: the window's focus and "Refresh" read it again.
  const retried = useRef(false)
  useEffect(() => {
    if (!justBack || !waiting || retried.current) return
    retried.current = true
    const timers = PENDING_RETRY_MS.map((ms) => setTimeout(() => void refetch(), ms))
    return () => timers.forEach(clearTimeout)
  }, [justBack, waiting, refetch])
  if (list.isPending) return <BoxRowsSkeleton />
  if (list.isError)
    return (
      <ErrorState
        error={list.error}
        message={t.fmt.labeled(c.loadFailed, list.error.message)}
        onRetry={() => void list.refetch()}
      />
    )
  const items = list.data.items.filter((i) => takes(i.provider))
  const pending = list.data.pending.filter(
    (p) => takes(p.provider) && !list.data.items.some((i) => i.id === p.id && i.provider === p.provider),
  )
  // Which provider an installation is of is said where it is not the block's own, or, under no block, where there is
  // a choice of them.
  const nameOf = (id: string) =>
    (own === undefined ? providers.length > 1 : id !== own) ? (known?.find((p) => p.id === id)?.name ?? id) : ''
  const none = items.length === 0 && pending.length === 0
  return (
    <>
      {none && <p className="pb-fade text-sm text-muted-foreground">{c.none}</p>}
      <Rows className="grid grid-cols-1 gap-3 empty:hidden">
        {pending.map((p) => (
          <PendingRow
            key={`pending-${p.provider}-${p.id}`}
            claim={p}
            providerName={nameOf(p.provider)}
            refreshing={list.isFetching}
            onRefresh={() => void list.refetch()}
          />
        ))}
        {items.map((i) => (
          <Row key={`${i.provider}-${i.id}`} of={of} item={i} providerName={nameOf(i.provider)} />
        ))}
      </Rows>
    </>
  )
}

// A claim that waits for GitHub's signed event to say who installed the installation ("connecting"; the list is read
// again until it is connected or the claim expires), or that failed when the event came.
function PendingRow({
  claim: p,
  providerName,
  refreshing,
  onRefresh,
}: {
  providerName: string
  claim: GitHubPendingClaim
  refreshing: boolean
  onRefresh: () => void
}) {
  const c = tg.installs
  const r = c.returned as Record<string, string>
  const failed = p.error !== ''
  return (
    <li className={`min-w-0 rounded-md border border-dashed p-3 ${CARD_EDGE}`} data-pending={p.id}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 font-medium break-all">{p.account}</span>
        {providerName && <Badge variant="outline">{providerName}</Badge>}
        <Badge variant={failed ? 'destructive' : 'outline'}>{failed ? c.pendingFailed : c.pending}</Badge>
        {!failed && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={refreshing}
            aria-label={c.refreshFor(p.account)}
            onClick={onRefresh}
          >
            <RefreshCw aria-hidden="true" className={refreshing ? 'animate-spin' : ''} />
            {c.refresh}
          </Button>
        )}
      </div>
      {failed ? (
        <p className="mt-1 flex items-start gap-1.5 text-xs break-words text-destructive">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {Object.hasOwn(r, p.error) ? r[p.error] : r.unknown}
        </p>
      ) : (
        <p className="mt-1 flex items-start gap-1.5 text-xs break-words text-muted-foreground" role="status">
          <Spinner className="mt-0.5 size-3.5 shrink-0" />
          {c.pendingHelp(absoluteTime(p.expires))}
        </p>
      )}
    </li>
  )
}

function Row({
  of,
  item: i,
  providerName,
}: {
  of: GitHubInstallationsOf
  item: GitHubInstallation
  providerName: string
}) {
  const c = tg.installs
  const [repos, setRepos] = useState(false)
  const [confirm, setConfirm] = useState(false)
  return (
    <li className={`min-w-0 rounded-md border p-3 ${CARD_EDGE}`} data-installation={i.id}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 font-medium break-all">{i.account}</span>
        <Badge variant="secondary">{i.owner.kind === 'person' ? c.ownerPerson : c.ownerOrg}</Badge>
        {providerName && <Badge variant="outline">{providerName}</Badge>}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {c.connectedAt(absoluteTime(i.connected))} · {c.spaces(i.spaces)}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" aria-expanded={repos} onClick={() => setRepos((v) => !v)}>
          {repos ? c.hideRepos : c.repos}
        </Button>
        <Button variant="ghost" size="sm" render={<a href={i.manageUrl} target="_blank" rel="noreferrer noopener" />}>
          {c.manage}
          <ExternalLink aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-destructive"
          aria-label={c.disconnectFor(i.account)}
          onClick={() => setConfirm(true)}
        >
          <Unlink aria-hidden="true" />
          {c.disconnect}
        </Button>
      </div>
      <Reveal open={repos}>{repos && <Repos of={of} id={i.id} provider={i.provider} />}</Reveal>
      {confirm && <Disconnect of={of} item={i} onClose={() => setConfirm(false)} />}
    </li>
  )
}

function Repos({ of, id, provider }: { of: GitHubInstallationsOf; id: number; provider: string }) {
  const c = tg.installs
  const q = useGitHubInstallationRepos(of, id, provider, true)
  if (q.isPending) return <SectionSkeleton />
  if (q.isError)
    return (
      <ErrorState
        error={q.error}
        message={t.fmt.labeled(c.reposFailed, q.error.message)}
        onRetry={() => void q.refetch()}
      />
    )
  const items = q.data.pages.flatMap((p) => p.items)
  if (items.length === 0) return <p className="mt-2 text-sm text-muted-foreground">{c.noRepos}</p>
  return (
    <div className="mt-2 grid grid-cols-1 gap-2">
      <Rows className="grid grid-cols-1 gap-1 text-sm">
        {items.map((r) => (
          <li key={r.id} className="flex min-w-0 items-center gap-1.5">
            <a
              className="min-w-0 break-all underline-offset-4 hover:underline"
              href={r.htmlUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              {r.fullName}
            </a>
            {r.private && (
              <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground">
                <Lock className="size-3" aria-hidden="true" />
                {c.private}
              </span>
            )}
          </li>
        ))}
      </Rows>
      {q.hasNextPage && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            busy={q.isFetchingNextPage && c.moreRepos}
            onClick={() => void q.fetchNextPage()}
          >
            {c.moreRepos}
          </Button>
        </div>
      )}
    </div>
  )
}

// The question before disconnecting: which spaces lose GitHub access (asked of the server when it opens).
function Disconnect({
  of,
  item: i,
  onClose,
}: {
  of: GitHubInstallationsOf
  item: GitHubInstallation
  onClose: () => void
}) {
  const c = tg.installs
  const spaces = useGitHubInstallationSpaces(of, i.id, i.provider, true)
  const disconnect = useDisconnectGitHubInstallation(of)
  // The organization's storage target made through it: the warning says what stops working (docs/api.md, "The
  // tenant's storage target").
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)?.id ?? ''
  const targets = useStorageTarget(scope ?? own, of === 'org')
  const asTarget = [targets.data?.target, ...(targets.data?.old ?? [])].find((x) => x?.installation === i.id)
  const go = async () => {
    try {
      await disconnect.mutateAsync({ id: i.id, provider: i.provider })
      onClose()
      toast.success(c.disconnected(i.account))
    } catch (e) {
      onClose()
      toast.error(t.fmt.labeled(c.disconnectFailed, e instanceof Error ? e.message : ''))
    }
  }
  const shown = spaces.data?.items ?? []
  const more = (spaces.data?.total ?? 0) - shown.length
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{c.disconnectTitle(i.account)}</AlertDialogTitle>
          <AlertDialogDescription>{c.disconnectBody}</AlertDialogDescription>
        </AlertDialogHeader>
        {asTarget && (
          <p className="text-sm text-destructive" data-slot="target-warning">
            {c.disconnectTarget(asTarget.spaces)}
          </p>
        )}
        <div className="grid grid-cols-1 gap-2 text-sm" aria-live="polite">
          <Arrive waiting={spaces.isPending && <p className="text-muted-foreground">{c.loadingSpaces}</p>}>
            {spaces.isError ? (
              <p className="text-destructive">{c.spacesFailed}</p>
            ) : spaces.data?.total === 0 ? (
              <p className="text-muted-foreground">{c.disconnectNone}</p>
            ) : (
              <>
                <p>{c.disconnectSpaces(spaces.data?.total ?? 0)}</p>
                <ScrollDown as="ul" className="max-h-48 list-disc ps-5" data-testid="affected-spaces">
                  {shown.map((s) => (
                    <li key={s.id} className="break-all">
                      {s.name}
                    </li>
                  ))}
                </ScrollDown>
                {more > 0 && <p className="text-muted-foreground">{c.disconnectMore(more)}</p>}
                <p className="text-xs text-muted-foreground">{c.disconnectGrace}</p>
              </>
            )}
          </Arrive>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>{c.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            busy={disconnect.isPending && c.disconnectConfirm}
            disabled={spaces.isPending || spaces.isError}
            onClick={(e) => {
              e.preventDefault()
              void go()
            }}
          >
            {c.disconnectConfirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
