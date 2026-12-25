import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { ExternalLink, Plus, RefreshCw, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  useAdminConnectionProviders,
  useAdminGitHub,
  useCheckAdminGitHub,
  useCreateGitHubProvider,
  useDeleteAdminGitHub,
  useRetryGitHubManifest,
  useSaveAdminGitHub,
  useStartGitHubManifest,
  type GitHubOf,
} from '@/api/admin'
import { ApiError } from '@/api/client'
import type { AdminGitHub } from '@/api/types'
import { Field, FormMessage, FormNotice } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsSection } from '@/components/settings/SettingsParts'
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
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { BrandIcon } from '@/components/brand/BrandIcon'
import { postManifest } from './githubManifest'
import { ForgeCards } from './ForgeCards'
import { tg } from '@/i18n/github'
import { tsg } from '@/i18n/setup'
import { Guide, GuideSwitch, type GuideStepDef } from '@/components/guide/Guide'
import { CARD_EDGE, SECTION_STACK, SECTION_STACK_Y } from '@/lib/density'

// The connections of "Storage & sync": one card per platform the server can connect to. GitHub is the first;
// the hosts with an OAuth application (GitLab, Gitea) follow it, one card each. A card is the platform's settings. The
// GitHub App's installations are not the site's to hand out: each person and each organization installs it on their
// own GitHub account and manages that themselves (docs/api.md, "Administration", "Connections").
export function ConnectionsSection() {
  return (
    <section aria-labelledby="connections-title" className="flex flex-col gap-4">
      <h2 id="connections-title" className="text-base font-semibold">
        {tg.admin.connectionsTitle}
      </h2>
      <p className="text-sm text-muted-foreground">{tg.admin.connectionsIntro}</p>
      <GitHubProviders />
      <ForgeCards />
    </section>
  )
}

// The GitHub providers of the site (docs/api.md, "Identity additions", "GitHub"): the first, github.com's, which is
// always there, and the ones administrators added; a card each, and the form to add one.
function GitHubProviders() {
  const list = useAdminConnectionProviders()
  const [adding, setAdding] = useState(false)
  const ids = (list.data?.providers ?? []).filter((p) => p.type === 'github').map((p) => p.id)
  // The first one is always there, even before the list is read.
  const shown = ids.includes('github') || list.isPending ? ids : ['github', ...ids]
  if (list.isPending) return <GitHubCard of={{}} />
  return (
    <div className={`flex flex-col ${SECTION_STACK}`} data-testid="github-providers">
      {(shown.length > 0 ? shown : ['github']).map((id) => (
        <GitHubCard key={id} of={id === 'github' ? {} : { id }} />
      ))}
      <Reveal open={adding}>{adding && <AddGitHubProvider onDone={() => setAdding(false)} />}</Reveal>
      <Reveal open={!adding}>
        {!adding && (
          <div>
            <Button type="button" variant="outline" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              {tg.providers.add}
            </Button>
          </div>
        )}
      </Reveal>
    </div>
  )
}

export function GitHubCard({ of }: { of: GitHubOf }) {
  const app = useAdminGitHub(of)
  if (app.isPending) return <SectionSkeleton />
  if (app.isError)
    return (
      <ErrorState
        error={app.error}
        message={t.fmt.labeled(tg.admin.loadFailed, app.error.message)}
        onRetry={() => void app.refetch()}
      />
    )
  return (
    <div className={SECTION_STACK_Y}>
      <Returned id={of.id ?? 'github'} org={!!of.org} />
      <AppSettings app={app.data} of={of} />
    </div>
  )
}

// The form that adds a GitHub provider: where its GitHub is (and, if wanted now, its App as `PUT` takes it).
export function AddGitHubProvider({ org = false, onDone }: { org?: boolean; onDone: () => void }) {
  const create = useCreateGitHubProvider(org)
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('https://')
  const [error, setError] = useState('')
  const pt = tg.providers
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (create.isPending) return
    setError('')
    if (id.trim() === '' || baseUrl.trim() === '') return setError(pt.needFields)
    try {
      await create.mutateAsync({
        id: id.trim(),
        ...(name.trim() ? { name: name.trim() } : {}),
        baseUrl: baseUrl.trim(),
      })
      toast.success(pt.created)
      onDone()
    } catch (err) {
      setError(explainProvider(err))
    }
  }
  return (
    <form
      className={`grid grid-cols-1 gap-4 rounded-lg border p-3 ${CARD_EDGE}`}
      onSubmit={(e) => void submit(e)}
      noValidate
      data-testid="add-github-provider"
    >
      <div className="grid gap-1">
        <h3 className="text-sm font-medium">{pt.addTitle}</h3>
        <p className="text-xs text-muted-foreground">{org ? pt.addHelpOrg : pt.addHelp}</p>
      </div>
      <Field
        label={pt.id}
        help={pt.idHelp}
        value={id}
        onChange={(e) => setId(e.target.value)}
        maxLength={40}
        autoComplete="off"
        spellCheck={false}
        className="w-full min-w-0"
      />
      <Field
        label={pt.name}
        help={pt.nameHelp}
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={80}
        autoComplete="off"
        className="w-full min-w-0"
      />
      <Field
        label={pt.baseUrl}
        help={pt.baseUrlHelp}
        value={baseUrl}
        onChange={(e) => setBaseUrl(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        inputMode="url"
        className="w-full min-w-0"
      />
      <FormNotice>{error}</FormNotice>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? <Spinner /> : <Plus aria-hidden="true" />}
          {create.isPending ? pt.creating : pt.create}
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          {tg.admin.cancel}
        </Button>
      </div>
    </form>
  )
}

// The way a refused provider request failed, in words: the reason first, then the code, then what the server said.
function explainProvider(e: unknown): string {
  if (!(e instanceof ApiError)) return tg.admin.errors.failed
  const body = (e.body ?? {}) as { reason?: unknown }
  const reasons = tg.providers.errors.reasons as Record<string, string>
  const codes = tg.providers.errors.codes as Record<string, string>
  if (typeof body.reason === 'string' && Object.hasOwn(reasons, body.reason)) return reasons[body.reason]
  const code = e.code as string
  if (Object.hasOwn(codes, code)) return codes[code]
  return explain(e)
}

// `?connection_app=created` or `?connection_app_error=<code>` from the App Manifest flow: shown once, then taken out of the address.
function Returned({ id, org }: { id: string; org: boolean }) {
  const [params, setParams] = useSearchParams()
  // Which provider the flow was for: `provider` names it, the first when it does not.
  const mine = (params.get('provider') ?? 'github') === id
  const [made] = useState(() => mine && params.get('connection_app') === 'created')
  const [code] = useState(() => (mine ? (params.get('connection_app_error') ?? '') : ''))
  const [pending] = useState(() => params.get('pending') === '1')
  const [slug] = useState(() => params.get('app') ?? '')
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (mine && (params.has('connection_app') || params.has('connection_app_error')))
      setParams(
        (p) => {
          const next = new URLSearchParams(p)
          next.delete('connection_app')
          next.delete('connection_app_error')
          next.delete('pending')
          next.delete('app')
          next.delete('provider')
          return next
        },
        { replace: true },
      )
    ref.current?.focus()
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (made)
    return (
      <p role="status" className={`rounded-md border px-3 py-2 text-sm ${CARD_EDGE}`}>
        {tg.admin.created}
      </p>
    )
  if (!code) return null
  if (code === 'unavailable') return <MadeButNotSaved id={id} org={org} slug={slug} pending={pending} />
  // Own keys only: a code like `constructor` is not a message.
  const message = Object.hasOwn(tg.admin.returned, code)
    ? tg.admin.returned[code as keyof typeof tg.admin.returned]
    : tg.admin.returned.unknown
  return <FormMessage focusRef={ref}>{t.fmt.labeled(tg.admin.createFailed, message)}</FormMessage>
}

// GitHub made the App but the server could not ask GitHub about it: the App exists there, and what GitHub gave
// is kept sealed for ten minutes for one more try. Without it the administrator finishes by hand.
function MadeButNotSaved({ id, org, slug, pending }: { id: string; org: boolean; slug: string; pending: boolean }) {
  const retry = useRetryGitHubManifest({ id, org })
  const [state, setState] = useState<'waiting' | 'saved' | 'gone' | 'error'>('waiting')
  const [error, setError] = useState('')
  const go = async () => {
    setError('')
    try {
      await retry.mutateAsync()
      setState('saved')
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setState('gone')
      else setError(explain(e))
    }
  }
  if (state === 'saved')
    return (
      <p role="status" className={`rounded-md border px-3 py-2 text-sm ${CARD_EDGE}`}>
        {tg.admin.pendingSaved}
      </p>
    )
  return (
    <div
      role="alert"
      className={`grid grid-cols-1 gap-2 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm ${CARD_EDGE}`}
    >
      <p className="font-medium">{tg.admin.returned.unavailable}</p>
      {slug && <p>{tg.admin.createdOnGitHub(slug)}</p>}
      <p className="text-muted-foreground">
        {state === 'gone' ? tg.admin.pendingGone : pending ? tg.admin.pendingBody : tg.admin.pendingLost}
      </p>
      {pending && state !== 'gone' && (
        <div>
          <Button type="button" size="sm" onClick={() => void go()} disabled={retry.isPending}>
            {retry.isPending ? <Spinner /> : <RefreshCw aria-hidden="true" />}
            {retry.isPending ? tg.admin.pendingRetrying : tg.admin.pendingRetry}
          </Button>
        </div>
      )}
      <FormNotice>{error}</FormNotice>
    </div>
  )
}

function explain(e: unknown): string {
  if (!(e instanceof ApiError)) return tg.admin.errors.failed
  const code = e.code as string
  const known = tg.admin.errors.codes as Record<string, string>
  return Object.hasOwn(known, code) ? known[code] : e.message || tg.admin.errors.failed
}

function AppSettings({ app, of }: { app: AdminGitHub; of: GitHubOf }) {
  const save = useSaveAdminGitHub(of)
  const remove = useDeleteAdminGitHub(of)
  const first = (of.id ?? 'github') === 'github'
  const configured = app.configured
  const [appId, setAppId] = useState(app.configured ? app.appId : '')
  const [key, setKey] = useState('')
  const [clientId, setClientId] = useState(app.configured ? app.clientId : '')
  const [secret, setSecret] = useState('')
  const [hookSecret, setHookSecret] = useState('')
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (save.isPending) return
    setError('')
    if (appId.trim() === '' || (!configured && key.trim() === '')) return setError(tg.admin.needIds)
    if (
      clientId.trim() !== '' &&
      secret === '' &&
      !(app.configured && app.clientSecret.set && app.clientId === clientId.trim())
    )
      return setError(tg.admin.needSecret)
    try {
      await save.mutateAsync({
        appId: appId.trim(),
        ...(key.trim() ? { privateKey: key.trim() } : {}),
        // An empty client id removes the client id and secret; leaving the field as it was changes nothing.
        clientId: clientId.trim(),
        ...(secret ? { clientSecret: secret } : {}),
        ...(hookSecret ? { webhookSecret: hookSecret } : {}),
      })
      setKey('')
      setSecret('')
      setHookSecret('')
      toast.success(tg.admin.saved)
    } catch (err) {
      setError(explain(err))
    } finally {
      // The mutation holds the request, key and secret included: let go of it.
      save.reset()
    }
  }
  const doDelete = async () => {
    try {
      await remove.mutateAsync()
      setConfirmDelete(false)
      setAppId('')
      setClientId('')
      toast.success(tg.admin.deleted)
    } catch (err) {
      setConfirmDelete(false)
      toast.error(explain(err))
    }
  }

  const keyFields = (
    <>
      <Field
        label={tg.admin.appId}
        help={tg.admin.appIdHelp}
        value={appId}
        onChange={(e) => setAppId(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        className="w-full min-w-0"
      />
      <div className="grid grid-cols-1 gap-1.5">
        <Label htmlFor="github-private-key">{tg.admin.privateKey}</Label>
        <Textarea
          id="github-private-key"
          data-secret=""
          rows={4}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={configured ? tg.admin.keepKey : '-----BEGIN RSA PRIVATE KEY-----'}
          className="w-full min-w-0 font-mono text-xs break-all"
          autoComplete="off"
          spellCheck={false}
        />
        <p className="text-xs text-muted-foreground">
          {configured ? tg.admin.privateKeyKept : tg.admin.privateKeyHelp}
        </p>
      </div>
      <Field
        label={tg.admin.clientId}
        help={tg.admin.clientIdHelp}
        value={clientId}
        onChange={(e) => setClientId(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        className="w-full min-w-0"
      />
      <Field
        label={tg.admin.clientSecret}
        help={app.configured && app.clientSecret.set ? tg.admin.secretKept : tg.admin.secretHelp}
        type="password"
        value={secret}
        onChange={(e) => setSecret(e.target.value)}
        placeholder={app.configured && app.clientSecret.set ? '••••••••' : ''}
        autoComplete="new-password"
        className="w-full min-w-0"
      />
      <Field
        label={tg.admin.webhookSecret}
        help={app.configured && app.webhookSecret.set ? tg.admin.webhookSecretKept : tg.admin.webhookSecretHelp}
        type="password"
        value={hookSecret}
        onChange={(e) => setHookSecret(e.target.value)}
        placeholder={app.configured && app.webhookSecret.set ? '••••••••' : ''}
        autoComplete="new-password"
        className="w-full min-w-0"
      />
      <div className="grid grid-cols-1 gap-1 text-xs text-muted-foreground">
        {app.webhookUrl !== undefined && (
          <>
            <p>{tg.admin.webhookHelp}</p>
            <code className="font-mono break-all select-all">{app.webhookUrl || tg.admin.noPublicUrl}</code>
          </>
        )}
        <p>{tg.admin.callbackHelp}</p>
        <code className="font-mono break-all select-all">{app.callbackUrl || tg.admin.noPublicUrl}</code>
        {app.signinCallbackUrl && (
          <>
            <p>{tg.admin.signinCallbackHelp}</p>
            <code className="font-mono break-all select-all">{app.signinCallbackUrl}</code>
          </>
        )}
      </div>
    </>
  )
  const createApp = <CreateApp app={app} of={of} />
  const form = (
    <form className="grid grid-cols-1 gap-4" onSubmit={(e) => void submit(e)} noValidate>
      {keyFields}
      <FormNotice>{error}</FormNotice>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? <Spinner /> : <Save aria-hidden="true" />}
          {save.isPending ? tg.admin.checking : tg.admin.save}
        </Button>
        {configured && (
          <Button type="button" variant="outline" onClick={() => setConfirmDelete(true)}>
            <Trash2 aria-hidden="true" />
            {first ? tg.admin.delete : tg.providers.remove}
          </Button>
        )}
        {!configured && !first && (
          <Button type="button" variant="outline" onClick={() => setConfirmDelete(true)}>
            <Trash2 aria-hidden="true" />
            {tg.providers.remove}
          </Button>
        )}
      </div>
    </form>
  )

  const g = tsg.github
  const steps: GuideStepDef[] = [
    { id: 'auto', title: g.auto.title, outside: false, body: <p>{g.auto.body}</p>, children: createApp },
    {
      id: 'manual',
      title: g.manual.title,
      outside: true,
      body: <p>{g.manual.body}</p>,
      links: [{ label: g.manual.open, href: 'https://github.com/settings/apps/new' }],
      copy: [
        ...(app.callbackUrl ? [{ label: g.manual.callback, value: app.callbackUrl }] : []),
        ...(app.webhookUrl ? [{ label: g.manual.webhook, value: app.webhookUrl }] : []),
        ...(app.signinCallbackUrl ? [{ label: g.manual.signin, value: app.signinCallbackUrl }] : []),
      ],
      ...(app.callbackUrl ? {} : { children: <p className="text-xs text-muted-foreground">{g.manual.noPublic}</p> }),
    },
    { id: 'keys', title: g.keys.title, outside: true, body: <p>{g.keys.body}</p> },
    {
      id: 'fill',
      title: g.fill.title,
      outside: false,
      body: (
        <>
          <p>{g.fill.body}</p>
          <FormNotice>{error}</FormNotice>
        </>
      ),
      children: keyFields,
      ready: appId.trim() !== '' && (configured || key.trim() !== ''),
      hint: g.fill.needed,
    },
  ]

  return (
    <SettingsSection
      title={first ? tg.admin.title : tg.providers.cardTitle(app.label)}
      id={`github-app-title-${app.id ?? 'github'}`}
      description={first ? tg.admin.intro : tg.providers.cardIntro(app.baseUrl ?? '')}
      icon={<BrandIcon type="github" className="size-5" />}
    >
      {app.configured && (
        <div className={`grid grid-cols-1 gap-2 rounded-lg border p-3 text-sm ${CARD_EDGE}`}>
          <p className="flex flex-wrap items-center gap-2 font-medium break-all">
            {app.name}
            <Badge variant="secondary">{app.slug}</Badge>
            <a
              className="inline-flex items-center gap-1 text-xs font-normal underline underline-offset-4"
              href={app.htmlUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              {tg.admin.openApp}
              <ExternalLink className="size-3 shrink-0" />
            </a>
          </p>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs @xl:grid-cols-[auto_minmax(0,1fr)]">
            <dt className="text-muted-foreground">{tg.admin.fingerprint}</dt>
            <dd className="font-mono break-all">{app.privateKey.fingerprint}</dd>
            <dt className="text-muted-foreground">{tg.admin.permissions}</dt>
            <dd className="break-words">
              {Object.entries(app.permissions)
                .map(([k, v]) => `${k}: ${v}`)
                .join(', ')}
            </dd>
            <dt className="text-muted-foreground">{tg.admin.usage}</dt>
            <dd>{tg.admin.usageValue(app.spaces, app.authorizations)}</dd>
          </dl>
          {app.missing.length > 0 && (
            <p
              role="alert"
              className={`rounded-md border border-warning/50 bg-warning/5 px-3 py-2 text-xs break-words ${CARD_EDGE}`}
            >
              {tg.admin.missing(app.missing)}
            </p>
          )}
          {app.pushEvents === false && (
            <p
              role="status"
              data-slot="push-events-note"
              className={`rounded-md border border-warning/50 bg-warning/5 px-3 py-2 text-xs break-words ${CARD_EDGE}`}
            >
              {tg.admin.pushOff}
            </p>
          )}
          {app.gaps.length > 0 && (
            <p
              role="alert"
              className={`rounded-md border border-warning/50 bg-warning/5 px-3 py-2 text-xs break-words ${CARD_EDGE}`}
            >
              {tg.admin.gaps(app.gaps.map((g) => `${g.account} (${g.missing.join(', ')})`))}
            </p>
          )}
          {app.anyAccount === false && (
            <p
              role="alert"
              className={`rounded-md border border-warning/50 bg-warning/5 px-3 py-2 text-xs break-words ${CARD_EDGE}`}
            >
              {tg.admin.anyAccountNo}
            </p>
          )}
          {app.anyAccount === null && (
            <p className="text-xs text-muted-foreground break-words">{tg.admin.anyAccountUnknown}</p>
          )}
          {!app.userAuthorization && <p className="text-xs text-muted-foreground">{tg.admin.userAuthOff}</p>}
          <Recheck checked={app.checked} of={of} />
        </div>
      )}

      <GuideSwitch
        initial={configured ? 'form' : 'guide'}
        guide={
          <Guide
            title={tsg.github.title}
            intro={tsg.github.intro}
            steps={steps}
            finish={{ label: tsg.github.fill.action, onClick: () => void submit(), pending: save.isPending }}
          />
        }
        form={
          <>
            {createApp}
            {form}
          </>
        }
      />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{first ? tg.admin.deleteTitle : tg.providers.removeTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {app.configured && app.spaces > 0
                ? tg.admin.deleteBlocked(app.spaces)
                : tg.admin.deleteDescription(app.configured ? app.authorizations : 0)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tg.admin.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={remove.isPending || (app.configured && app.spaces > 0)}
              onClick={() => void doDelete()}
            >
              {tg.admin.deleteConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}

// Reads the App and its installations from GitHub again: the permissions shown are those of the day it was saved
// (or last checked), and an administrator who changed them on GitHub asks for today's.
function Recheck({ checked, of }: { checked: string; of: GitHubOf }) {
  const check = useCheckAdminGitHub(of)
  const run = async () => {
    try {
      await check.mutateAsync()
      toast.success(tg.admin.rechecked)
    } catch (err) {
      toast.error(explain(err))
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" disabled={check.isPending} onClick={() => void run()}>
        {check.isPending ? <Spinner /> : <RefreshCw aria-hidden="true" />}
        {check.isPending ? tg.admin.rechecking : tg.admin.recheck}
      </Button>
      <span className="text-xs text-muted-foreground">{t.fmt.labeled(tg.admin.checkedAt, absoluteTime(checked))}</span>
    </div>
  )
}

// One click makes the App on GitHub (the App Manifest flow): the browser posts the manifest to GitHub, GitHub
// asks the person to confirm and sends the browser back, and the server saves the App it was handed.
function CreateApp({ app, of }: { app: AdminGitHub; of: GitHubOf }) {
  const start = useStartGitHubManifest(of)
  const [org, setOrg] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const inUse = app.configured && (app.spaces > 0 || app.authorizations > 0)
  const go = async () => {
    setError('')
    try {
      const m = await start.mutateAsync({
        ...(org.trim() ? { organization: org.trim() } : {}),
        ...(name.trim() ? { name: name.trim() } : {}),
      })
      postManifest(m)
    } catch (err) {
      setError(explain(err))
    }
  }
  return (
    <div className={`grid grid-cols-1 gap-3 rounded-lg border p-3 ${CARD_EDGE}`}>
      <div className="grid gap-1">
        <h3 className="text-sm font-medium">{tg.admin.createTitle}</h3>
        <p className="text-xs text-muted-foreground">{tg.admin.createHelp}</p>
      </div>
      <div className="grid items-start grid-cols-1 gap-3 @xl:grid-cols-2">
        <Field
          label={tg.admin.createOrg}
          help={tg.admin.createOrgHelp}
          value={org}
          onChange={(e) => setOrg(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          className="w-full min-w-0"
        />
        <Field
          label={tg.admin.createName}
          help={tg.admin.createNameHelp}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={34}
          autoComplete="off"
          className="w-full min-w-0"
        />
      </div>
      {inUse && <p className="text-xs text-muted-foreground">{tg.admin.createInUse}</p>}
      <FormNotice>{error}</FormNotice>
      <div className="flex flex-wrap items-center gap-2">
        {/* It may reach 4 px into the padding around it: in Chinese it is 3 px wider than its place on a 320 px phone. */}
        <Button
          type="button"
          className="max-w-[calc(100%+4px)]"
          disabled={start.isPending || inUse}
          onClick={() => void go()}
        >
          {start.isPending ? <Spinner /> : <Plus aria-hidden="true" />}
          {start.isPending ? tg.admin.createStarting : tg.admin.createButton}
        </Button>
        <span className="text-xs text-muted-foreground">{tg.admin.createManual}</span>
      </div>
    </div>
  )
}
