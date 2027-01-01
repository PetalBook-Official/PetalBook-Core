import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { ExternalLink, ListOrdered, Plus, RefreshCw, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  useAdminGitHub,
  useCheckAdminGitHub,
  useDeleteAdminGitHub,
  useRetryGitHubManifest,
  useSaveAdminGitHub,
  useStartGitHubManifest,
  type GitHubOf,
} from '@/api/admin'
import { ApiError } from '@/api/client'
import type { AdminGitHub } from '@/api/types'
import { Field, FormMessage, FormNotice } from '@/components/auth/Field'
import { BrandIcon } from '@/components/brand/BrandIcon'
import { ErrorState } from '@/components/common'
import { Guide, GuideSwitch, type GuideStepDef } from '@/components/guide/Guide'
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
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { Reveal } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { t } from '@/i18n'
import { tg } from '@/i18n/github'
import { tgd } from '@/i18n/guide'
import { tsg } from '@/i18n/setup'
import { CARD_EDGE } from '@/lib/density'
import { absoluteTime } from '@/lib/time'
import { Address, Fact, LineMenu, platformState, ReplaceRow, Warning } from './connectionParts'
import { postManifest } from './githubManifest'
import { SettingLine } from './SettingsPanel'

// One GitHub provider as one line: its name and whether it is set up; under it, its App. The line holds what is typed,
// so that it is kept while another line is open.
export function GitHubLine({ of }: { of: GitHubOf }) {
  const app = useAdminGitHub(of)
  if (app.isPending) return <LineSkeleton />
  if (app.isError)
    return (
      <li className="px-3 py-1">
        <ErrorState
          error={app.error}
          message={t.fmt.labeled(tg.admin.loadFailed, app.error.message)}
          onRetry={() => void app.refetch()}
        />
      </li>
    )
  return <AppLine app={app.data} of={of} />
}

export function LineSkeleton() {
  return (
    <li className="flex min-h-11 items-center gap-3 px-3" aria-busy="true">
      <Skeleton className="size-5 rounded-full" />
      <Skeleton className="h-4 w-28" />
      <Skeleton className="ml-auto h-4 w-14" />
    </li>
  )
}

function explain(e: unknown): string {
  if (!(e instanceof ApiError)) return tg.admin.errors.failed
  const code = e.code as string
  const known = tg.admin.errors.codes as Record<string, string>
  return Object.hasOwn(known, code) ? known[code] : e.message || tg.admin.errors.failed
}

// What is typed and not saved. A member that is there is a field that is open.
interface Draft {
  appId?: string
  key?: string
  clientId?: string
  secret?: string
  hook?: string
}

function AppLine({ app, of }: { app: AdminGitHub; of: GitHubOf }) {
  const save = useSaveAdminGitHub(of)
  const remove = useDeleteAdminGitHub(of)
  const id = of.id ?? 'github'
  const first = id === 'github'
  const configured = app.configured
  const returned = useReturned(of)
  const create = useCreateApp(of)
  const [draft, setDraft] = useState<Draft>({})
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [replacing, setReplacing] = useState(false)
  // The guide or the plain view, once one was asked for; and the step the guide is at.
  const [way, setWay] = useState<'guide' | 'form'>()
  const place = useState(0)
  const guided = (way ?? (configured ? 'form' : 'guide')) === 'guide'

  const saved = app.configured ? { appId: app.appId, clientId: app.clientId } : { appId: '', clientId: '' }
  const appId = draft.appId ?? saved.appId
  const clientId = draft.clientId ?? saved.clientId
  const key = draft.key ?? ''
  const secret = draft.secret ?? ''
  const hookSecret = draft.hook ?? ''
  const changed =
    appId.trim() !== saved.appId || clientId.trim() !== saved.clientId || !!(key.trim() || secret || hookSecret)
  const put = (patch: Draft) => setDraft((d) => ({ ...d, ...patch }))
  const drop = (name: keyof Draft) =>
    setDraft((d) => {
      const next = { ...d }
      delete next[name]
      return next
    })

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (save.isPending || (configured && !changed)) return
    setError('')
    if (appId.trim() === '' || (!configured && key.trim() === '')) return setError(tg.admin.needIds)
    if (
      clientId.trim() !== '' &&
      secret === '' &&
      !(app.configured && app.clientSecret.set && app.clientId === clientId.trim())
    ) {
      // The secret's field is asked for.
      put({ secret: '' })
      return setError(tg.admin.needSecret)
    }
    try {
      await save.mutateAsync({
        appId: appId.trim(),
        ...(key.trim() ? { privateKey: key.trim() } : {}),
        // An empty client id removes the client id and secret; leaving the field as it was changes nothing.
        clientId: clientId.trim(),
        ...(secret ? { clientSecret: secret } : {}),
        ...(hookSecret ? { webhookSecret: hookSecret } : {}),
      })
      setDraft({})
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
      setDraft({})
      setWay(undefined)
      toast.success(tg.admin.deleted)
    } catch (err) {
      setConfirmDelete(false)
      toast.error(explain(err))
    }
  }

  const problem =
    app.configured &&
    (app.missing.length > 0 ||
      app.gaps.length > 0 ||
      app.pushEvents === false ||
      app.anyAccount === false ||
      !app.callbackUrl ||
      app.webhookUrl === '')
  // What the line says when closed: a refused save or a failed return is not behind a calm word.
  const troubled = problem || !!error || !!create.error || returned.failed

  const appIdField = (
    <Field
      label={tg.admin.appId}
      help={tg.admin.appIdHelp}
      value={appId}
      onChange={(e) => put({ appId: e.target.value })}
      autoComplete="off"
      spellCheck={false}
      className="w-full min-w-0"
    />
  )
  const keyId = `github-private-key${first ? '' : `-${id}`}`
  const keyField = (
    <div className="grid grid-cols-1 gap-1.5">
      <Label htmlFor={keyId}>{tg.admin.privateKey}</Label>
      <Textarea
        id={keyId}
        data-secret=""
        rows={4}
        value={key}
        onChange={(e) => put({ key: e.target.value })}
        placeholder={configured ? tg.admin.keepKey : '-----BEGIN RSA PRIVATE KEY-----'}
        className="w-full min-w-0 font-mono text-xs break-all"
        autoComplete="off"
        spellCheck={false}
      />
      <p className="text-xs text-muted-foreground">{configured ? tg.admin.privateKeyKept : tg.admin.privateKeyHelp}</p>
    </div>
  )
  const clientIdField = (
    <Field
      label={tg.admin.clientId}
      help={tg.admin.clientIdHelp}
      value={clientId}
      onChange={(e) => put({ clientId: e.target.value })}
      autoComplete="off"
      spellCheck={false}
      className="w-full min-w-0"
    />
  )
  const secretSet = app.configured && app.clientSecret.set
  const hookSet = app.configured && app.webhookSecret.set
  const secretField = (
    <Field
      label={tg.admin.clientSecret}
      help={secretSet ? tg.admin.secretKept : tg.admin.secretHelp}
      type="password"
      value={secret}
      onChange={(e) => put({ secret: e.target.value })}
      placeholder={secretSet ? '••••••••' : ''}
      autoComplete="new-password"
      className="w-full min-w-0"
    />
  )
  const hookField = (
    <Field
      label={tg.admin.webhookSecret}
      help={hookSet ? tg.admin.webhookSecretKept : tg.admin.webhookSecretHelp}
      type="password"
      value={hookSecret}
      onChange={(e) => put({ hook: e.target.value })}
      placeholder={hookSet ? '••••••••' : ''}
      autoComplete="new-password"
      className="w-full min-w-0"
    />
  )
  const g = tsg.github
  const addresses = (
    <div className="grid grid-cols-1 gap-2">
      {app.webhookUrl !== undefined && (
        <Address
          label={g.manual.webhook}
          help={tg.admin.webhookHelp}
          value={app.webhookUrl}
          none={tg.admin.noPublicUrl}
        />
      )}
      <Address
        label={g.manual.callback}
        help={tg.admin.callbackHelp}
        value={app.callbackUrl}
        none={tg.admin.noPublicUrl}
      />
      {app.signinCallbackUrl && (
        <Address
          label={g.manual.signin}
          help={tg.admin.signinCallbackHelp}
          value={app.signinCallbackUrl}
          none={tg.admin.noPublicUrl}
        />
      )}
    </div>
  )
  const keyFields = (
    <>
      {appIdField}
      {keyField}
      {clientIdField}
      {secretField}
      {hookField}
      {addresses}
    </>
  )
  const saveButton = (
    <>
      <FormNotice>{error}</FormNotice>
      <Reveal open={changed || save.isPending}>
        {(changed || save.isPending) && (
          <div>
            <Button type="submit" busy={save.isPending && tg.admin.checking}>
              <Save aria-hidden="true" />
              {tg.admin.save}
            </Button>
          </div>
        )}
      </Reveal>
    </>
  )

  const createApp = <CreateApp app={app} create={create} />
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
  const guide = (
    <Guide
      title={g.title}
      intro={g.intro}
      steps={steps}
      place={place}
      onAdvanced={() => setWay('form')}
      finish={{ label: g.fill.action, onClick: () => void submit(), pending: save.isPending }}
    />
  )
  const help = (
    <HelpPopover>
      <p>{first ? tg.admin.intro : tg.providers.cardIntro(app.baseUrl ?? '')}</p>
    </HelpPopover>
  )
  const removeWord = first ? tg.admin.delete : tg.providers.remove
  const removeItem = {
    label: removeWord,
    icon: <Trash2 aria-hidden="true" />,
    destructive: true,
    onSelect: () => setConfirmDelete(true),
  }

  return (
    <SettingLine
      rowId={`github:${id}`}
      settingKey={`github:${id}`}
      titleId={`github-app-title-${app.id ?? 'github'}`}
      icon={<BrandIcon type="github" className="size-5" />}
      name={first ? tg.admin.title : tg.providers.cardTitle(app.label)}
      {...platformState(configured, troubled)}
      changed={changed || create.typed}
      undoDisabled={save.isPending}
      onUndo={() => {
        setDraft({})
        setError('')
        create.clear()
      }}
      message={null}
      openNow={returned.any || !!error || !!create.error}
      foot={
        <>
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
                  busy={remove.isPending && tg.admin.deleteConfirm}
                  disabled={app.configured && app.spaces > 0}
                  onClick={() => void doDelete()}
                >
                  {tg.admin.deleteConfirm}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Dialog open={replacing} onOpenChange={setReplacing}>
            <DialogContent sheet>
              <DialogHeader>
                <DialogTitle>{tg.admin.createTitle}</DialogTitle>
              </DialogHeader>
              <DialogBody>
                <CreateApp app={app} create={create} bare />
              </DialogBody>
            </DialogContent>
          </Dialog>
        </>
      }
    >
      <div className="@container grid min-w-0 grid-cols-1 gap-3" data-provider={id}>
        <Returned returned={returned} />
        {app.configured ? (
          <>
            {app.missing.length > 0 && <Warning>{tg.admin.missing(app.missing)}</Warning>}
            {app.gaps.length > 0 && (
              <Warning>{tg.admin.gaps(app.gaps.map((x) => `${x.account} (${x.missing.join(', ')})`))}</Warning>
            )}
            {app.pushEvents === false && (
              <Warning role="status" slot="push-events-note">
                {tg.admin.pushOff}
              </Warning>
            )}
            {app.anyAccount === false && <Warning>{tg.admin.anyAccountNo}</Warning>}
            {(!app.callbackUrl || app.webhookUrl === '') && <Warning>{tg.admin.noPublicUrl}</Warning>}
            <form className="grid grid-cols-1 gap-3" onSubmit={(e) => void submit(e)} noValidate>
              <div className="grid grid-cols-1">
                <Fact
                  label={tg.admin.appName}
                  action={
                    <div className="flex items-center">
                      {help}
                      <LineMenu
                        items={[
                          {
                            label: tg.admin.replaceApp,
                            icon: <Plus aria-hidden="true" />,
                            onSelect: () => setReplacing(true),
                          },
                          {
                            label: tgd.useGuide,
                            icon: <ListOrdered aria-hidden="true" />,
                            onSelect: () => setWay('guide'),
                          },
                          removeItem,
                        ]}
                      />
                    </div>
                  }
                >
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">{app.name}</span>
                    <Badge variant="secondary" className="h-auto max-w-full shrink whitespace-normal">
                      {app.slug}
                    </Badge>
                  </span>
                  <a
                    className="inline-flex min-h-7 touch-hit-y items-center gap-1 text-xs underline underline-offset-4"
                    href={app.htmlUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    {tg.admin.openApp}
                    <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
                  </a>
                </Fact>
                {!guided && (
                  <>
                    <ReplaceRow
                      label={tg.admin.appId}
                      value={app.appId || tg.admin.unset}
                      empty={!app.appId}
                      editing={draft.appId !== undefined}
                      onReplace={() => put({ appId: app.appId })}
                      onCancel={() => drop('appId')}
                    >
                      {appIdField}
                    </ReplaceRow>
                    <ReplaceRow
                      label={tg.admin.clientId}
                      value={app.clientId || tg.admin.unset}
                      empty={!app.clientId}
                      editing={draft.clientId !== undefined}
                      onReplace={() => put({ clientId: app.clientId })}
                      onCancel={() => drop('clientId')}
                    >
                      {clientIdField}
                    </ReplaceRow>
                  </>
                )}
                <Fact label={tg.admin.fingerprint}>
                  <span className="font-mono text-xs break-all">{app.privateKey.fingerprint || tg.admin.unset}</span>
                </Fact>
                <Fact label={tg.admin.permissions}>
                  {Object.entries(app.permissions)
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(', ') || tg.admin.unset}
                </Fact>
                <Fact label={tg.admin.usage}>{tg.admin.usageValue(app.spaces, app.authorizations)}</Fact>
                <Recheck checked={app.checked} of={of} />
              </div>
              {!guided && (
                <>
                  <div className="grid grid-cols-1">
                    <ReplaceRow
                      label={tg.admin.privateKey}
                      value={app.privateKey.set ? tg.admin.secretSaved : tg.admin.unset}
                      empty={!app.privateKey.set}
                      editing={draft.key !== undefined}
                      onReplace={() => put({ key: '' })}
                      onCancel={() => drop('key')}
                    >
                      {keyField}
                    </ReplaceRow>
                    <ReplaceRow
                      label={tg.admin.clientSecret}
                      value={app.clientSecret.set ? tg.admin.secretSaved : tg.admin.unset}
                      empty={!app.clientSecret.set}
                      editing={draft.secret !== undefined}
                      onReplace={() => put({ secret: '' })}
                      onCancel={() => drop('secret')}
                    >
                      {secretField}
                    </ReplaceRow>
                    <ReplaceRow
                      label={tg.admin.webhookSecret}
                      value={app.webhookSecret.set ? tg.admin.secretSaved : tg.admin.unset}
                      empty={!app.webhookSecret.set}
                      editing={draft.hook !== undefined}
                      onReplace={() => put({ hook: '' })}
                      onCancel={() => drop('hook')}
                    >
                      {hookField}
                    </ReplaceRow>
                  </div>
                  {saveButton}
                  {addresses}
                </>
              )}
            </form>
            {guided && guide}
            {app.anyAccount === null && (
              <p className="text-xs break-words text-muted-foreground">{tg.admin.anyAccountUnknown}</p>
            )}
            {!app.userAuthorization && <p className="text-xs text-muted-foreground">{tg.admin.userAuthOff}</p>}
          </>
        ) : (
          <>
            <div className="-mb-2 flex justify-end">
              {help}
              {!first && <LineMenu items={[removeItem]} />}
            </div>
            <GuideSwitch
              initial="guide"
              way={[guided ? 'guide' : 'form', setWay]}
              guide={guide}
              form={
                <div className="grid grid-cols-1 gap-3">
                  {createApp}
                  <form className="grid grid-cols-1 gap-4" onSubmit={(e) => void submit(e)} noValidate>
                    {keyFields}
                    {saveButton}
                  </form>
                </div>
              }
            />
          </>
        )}
      </div>
    </SettingLine>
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
    <Fact
      label={tg.admin.checkedAt}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          busy={check.isPending && tg.admin.rechecking}
          onClick={() => void run()}
        >
          <RefreshCw aria-hidden="true" />
          {tg.admin.recheck}
        </Button>
      }
    >
      {absoluteTime(checked)}
    </Fact>
  )
}

// One click makes the App on GitHub (the App Manifest flow): the browser posts the manifest to GitHub, GitHub
// asks the person to confirm and sends the browser back, and the server saves the App it was handed.
function useCreateApp(of: GitHubOf) {
  const start = useStartGitHubManifest(of)
  const [org, setOrg] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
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
  const clear = () => {
    setOrg('')
    setName('')
    setError('')
  }
  return { org, setOrg, name, setName, error, go, clear, pending: start.isPending, typed: !!(org || name) }
}

// `bare`: in a dialog that has its heading already.
function CreateApp({
  app,
  create,
  bare = false,
}: {
  app: AdminGitHub
  create: ReturnType<typeof useCreateApp>
  bare?: boolean
}) {
  const inUse = app.configured && (app.spaces > 0 || app.authorizations > 0)
  return (
    <div className={`grid grid-cols-1 gap-3 @container ${bare ? '' : `rounded-lg border p-3 ${CARD_EDGE}`}`}>
      {bare ? (
        <p className="text-sm text-muted-foreground">{tg.admin.createHelp}</p>
      ) : (
        <div className="flex items-center gap-1">
          <h3 className="min-w-0 text-sm font-medium">{tg.admin.createTitle}</h3>
          <HelpPopover>
            <p>{tg.admin.createHelp}</p>
          </HelpPopover>
        </div>
      )}
      <div className="grid items-start grid-cols-1 gap-3 @xl:grid-cols-2">
        <Field
          label={tg.admin.createOrg}
          help={tg.admin.createOrgHelp}
          value={create.org}
          onChange={(e) => create.setOrg(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          className="w-full min-w-0"
        />
        <Field
          label={tg.admin.createName}
          help={tg.admin.createNameHelp}
          value={create.name}
          onChange={(e) => create.setName(e.target.value)}
          maxLength={34}
          autoComplete="off"
          className="w-full min-w-0"
        />
      </div>
      {inUse && <p className="text-xs text-muted-foreground">{tg.admin.createInUse}</p>}
      <FormNotice>{create.error}</FormNotice>
      <div className="flex flex-wrap items-center gap-2">
        {/* It may reach 4 px into the padding around it: in Chinese it is 3 px wider than its place on a 320 px phone. */}
        <Button
          type="button"
          className="max-w-[calc(100%+4px)]"
          busy={create.pending && tg.admin.createStarting}
          disabled={inUse}
          onClick={() => void create.go()}
        >
          <Plus aria-hidden="true" />
          {tg.admin.createButton}
        </Button>
        {!bare && <span className="text-xs text-muted-foreground">{tg.admin.createManual}</span>}
      </div>
    </div>
  )
}

// `?connection_app=created` or `?connection_app_error=<code>` from the App Manifest flow: read once, then taken out of
// the address. `provider` names the provider the flow was for, the first when it does not.
function useReturned(of: GitHubOf) {
  const id = of.id ?? 'github'
  const [params, setParams] = useSearchParams()
  const mine = (params.get('provider') ?? 'github') === id
  const [made] = useState(() => mine && params.get('connection_app') === 'created')
  const [code] = useState(() => (mine ? (params.get('connection_app_error') ?? '') : ''))
  const [pending] = useState(() => params.get('pending') === '1')
  const [slug] = useState(() => params.get('app') ?? '')
  // The focus goes to the message once, on arrival, not each time the line is opened.
  const focusedRef = useRef(false)
  // GitHub made the App but the server could not ask GitHub about it: one more try of what it kept.
  const retry = useRetryGitHubManifest({ id, org: !!of.org })
  const [state, setState] = useState<'waiting' | 'saved' | 'gone'>('waiting')
  const [error, setError] = useState('')
  const again = async () => {
    setError('')
    try {
      await retry.mutateAsync()
      setState('saved')
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setState('gone')
      else setError(explain(e))
    }
  }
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
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return {
    made,
    code,
    pending,
    slug,
    focusedRef,
    state,
    error,
    again,
    retrying: retry.isPending,
    any: made || !!code,
    failed: !!code && state !== 'saved',
  }
}

// What the flow ended with. GitHub's App that could not be saved exists there, and what GitHub gave is kept sealed for
// ten minutes; without it the administrator finishes by hand.
function Returned({ returned }: { returned: ReturnType<typeof useReturned> }) {
  const { made, code, pending, slug, any, state, focusedRef } = returned
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (!ref.current || focusedRef.current) return
    focusedRef.current = true
    ref.current.focus()
  })
  if (!any) return null
  if (made || state === 'saved')
    return (
      <p role="status" className={`rounded-md border px-3 py-2 text-sm ${CARD_EDGE}`}>
        {made ? tg.admin.created : tg.admin.pendingSaved}
      </p>
    )
  if (code !== 'unavailable') {
    // Own keys only: a code like `constructor` is not a message.
    const message = Object.hasOwn(tg.admin.returned, code)
      ? tg.admin.returned[code as keyof typeof tg.admin.returned]
      : tg.admin.returned.unknown
    return <FormMessage focusRef={ref}>{t.fmt.labeled(tg.admin.createFailed, message)}</FormMessage>
  }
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
          <Button
            type="button"
            size="sm"
            onClick={() => void returned.again()}
            busy={returned.retrying && tg.admin.pendingRetrying}
          >
            <RefreshCw aria-hidden="true" />
            {tg.admin.pendingRetry}
          </Button>
        </div>
      )}
      <FormNotice>{returned.error}</FormNotice>
    </div>
  )
}
