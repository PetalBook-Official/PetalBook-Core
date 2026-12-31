// Connecting a space to a repository of the person's own: a guide of a few steps, or the plain form for who has the values.
// It lives in a dialog (ChangePlace, ManageRemote), and what was typed is there again when that is opened again.

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { KeyRound, Save } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError, spaceApi } from '@/api/client'
import {
  useConnecting,
  useConnectionOwners,
  useConnectionRepos,
  useConnectRemote,
  useConnections,
  useProvider,
} from '@/api/hooks'
import { jobActive, useKnownConnect } from '@/api/manage'
import type { ConnectionVia, ConnectRemoteInput, Job, Remote, RemoteKey } from '@/api/types'
import { Field, FormMessage } from '@/components/auth/Field'
import { Guide, GuideSwitch, type GuideStepDef } from '@/components/guide/Guide'
import { useRefusal } from '@/components/layout/useSpaceState'
import { PanelSkeleton } from '@/components/skeletons'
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
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Reveal, Rows, Swap } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { Radio } from '@/components/ui/radio'
import { Segmented } from '@/components/ui/segmented'
import { t } from '@/i18n'
import { tg } from '@/i18n/github'
import { tgs } from '@/i18n/gitServices'
import { tm } from '@/i18n/moves'
import { tsg } from '@/i18n/setup'
import { attachmentsStay, type StayingFiles } from '@/lib/attachmentPlace'
import { formatBytes } from '@/lib/bytes'
import { CARD_EDGE } from '@/lib/density'
import { allowsHost, hostOfAddress, keptInFull } from '@/lib/gitHosts'
import { dropKept, keep, useKept } from '@/lib/kept'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { AcceptedServices, WayServices } from './GitServices'
import { PublicKey } from './RemoteParts'
import { StartAgainDialog } from './StartAgainDialog'

// The step of the guide that asks for the key, the token or the account.
const CREDENTIAL_STEP = 2

const looksSsh = (url: string) => /^(ssh:\/\/|[\w.-]+@[\w.-]+:)/.test(url.trim())
const looksHttps = (url: string) => /^https:\/\//i.test(url.trim())
const looksGitHub = (url: string) =>
  /^(https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)[^/\s]+\/[^/\s]+/i.test(url.trim())

// The server's sentences that only say what the title of the box says already. Any other of the same code is shown.
const UNREACHED = /could not (reach the re|be reached)/i

// What the server said to a connect that did not go through, in plain words.
function Problem({ error }: { error: unknown }) {
  if (!error) return null
  const e = error instanceof ApiError ? error : null
  const gh = e && Object.hasOwn(tg.sync.problems, e.code) ? (tg.sync.problems as Record<string, string>)[e.code] : null
  if (e && gh)
    return (
      <div
        role="alert"
        className={`grid gap-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm ${CARD_EDGE}`}
      >
        <p className="font-medium">{gh}</p>
      </div>
    )
  if (e?.code === 'partial_unsupported')
    return (
      <div
        role="alert"
        className={`grid gap-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm ${CARD_EDGE}`}
      >
        <p className="font-medium">{t.remote.partialTitle}</p>
        <p className="break-words">{e.message}</p>
        <p className="text-muted-foreground">{t.remote.partialAdvice}</p>
      </div>
    )
  // Other refusals with the same status (it is being moved, the repository is another space's) have words of their own.
  if (e?.code === 'conflict' && !e.serverMessage?.startsWith('the space was not connected'))
    return (
      <div
        role="alert"
        className={`grid gap-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm ${CARD_EDGE}`}
      >
        <p className="font-medium">{t.remote.conflictTitle}</p>
        <p>{t.remote.conflictBody}</p>
        <p className="text-muted-foreground">{t.remote.conflictAdvice}</p>
      </div>
    )
  if (e?.code === 'unavailable') {
    const said = e.serverMessage ?? e.message
    return (
      <div
        role="alert"
        className={`grid gap-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm ${CARD_EDGE}`}
      >
        <p className="font-medium">{t.remote.unreachableTitle}</p>
        {!UNREACHED.test(said) && <p className="break-words">{said}</p>}
        <p className="text-muted-foreground">{t.remote.unreachableAdvice}</p>
      </div>
    )
  }
  if (e?.code === 'forbidden')
    return (
      <div
        role="alert"
        className={`grid gap-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm ${CARD_EDGE}`}
      >
        <p className="font-medium">{t.remote.forbiddenTitle}</p>
        <p className="break-words">{e.message}</p>
      </div>
    )
  return <FormMessage>{t.fmt.labeled(t.remote.failed, error instanceof Error ? error.message : '')}</FormMessage>
}

// What was typed into the form outlives it: it is there again when the connection fails or the dialog was closed. The
// token is not among it: the page holds that (TypedToken) until it is sent or the page goes.
export const connectForm = (space: string) => `connect:${space}:`

export interface TypedToken {
  form: string
  token: string
}

export function ConnectForm({
  space,
  existing,
  tokenFor = null,
  typed,
  onTyped,
  onRefused,
  onDone,
  foot,
  onPlain,
  lead,
}: {
  space: string
  existing: Remote | null
  // The connection that failed asks for its token again: the form is open at it, filled in with what that one was for.
  tokenFor?: Job | null
  typed: TypedToken | null
  onTyped: (typed: TypedToken | null) => void
  // The server refused what was sent, and the form says why.
  onRefused: () => void
  onDone: () => void
  // The foot of the dialog around it, where the button of the plain form stays in view; null until that is there.
  foot?: HTMLElement | null
  // Whether the plain form is what shows, so the dialog has a foot for it.
  onPlain?: (plain: boolean) => void
  // The way back out of a new connection: it shares the row that leads between the guide and the plain form.
  lead?: ReactNode
}) {
  const known = useKnownConnect(space)
  const connect = useConnectRemote(space)
  // Also one asked for before the form was closed and opened again.
  const connecting = useConnecting(space)
  const tokenNeeded = tokenFor !== null
  const form0 = connectForm(space) + (tokenFor ? `token:${tokenFor.id}:` : existing ? 'edit:' : 'new:')
  const [url, setUrl] = useKept(`${form0}url`, tokenFor?.address ?? existing?.url ?? '')
  const [branch, setBranch] = useKept(`${form0}branch`, tokenFor?.branch ?? existing?.branch ?? '')
  const [kind, setKind] = useKept<'ssh' | 'token' | 'github'>(
    `${form0}kind`,
    tokenNeeded
      ? 'token'
      : existing?.credential.type === 'connection'
        ? 'github'
        : (existing?.credential.type ?? 'ssh'),
  )
  const github = useProvider('github')
  // What the site accepts and what the server remembers of the hosts: the answer the providers come in.
  const connections = useConnections().data
  const hosts = connections?.remoteHosts
  const providers = connections?.providers ?? []
  const githubOffered =
    (!!github.data?.app && allowsHost(hosts, 'github.com')) || existing?.credential.type === 'connection'
  // A host the site does not take is said at the field while it is typed.
  const refusal = (address: string) => {
    const at = hostOfAddress(address)
    return at && !allowsHost(hosts, at) ? tgs.refused(at) : undefined
  }
  const [via, setVia] = useKept<ConnectionVia>(
    `${form0}via`,
    existing?.credential.type === 'connection' &&
      (existing.credential.via === 'app' || existing.credential.via === 'user')
      ? existing.credential.via
      : 'app',
  )
  // Until the person picks one, the address decides.
  const [chose, setChose] = useKept(`${form0}chose`, existing !== null || tokenNeeded)
  const [username, setUsername] = useKept(
    `${form0}username`,
    existing?.credential.type === 'token' ? existing.credential.username : '',
  )
  const [token, setTokenText] = useState(typed?.form === form0 ? typed.token : '')
  const setToken = (next: string) => {
    setTokenText(next)
    onTyped(next ? { form: form0, token: next } : null)
  }
  const place = useKept(`${form0}step`, 0)
  const way = useKept<'guide' | 'form'>(`${form0}way`, tokenNeeded ? 'form' : 'guide')
  const [key, setKey] = useKept<RemoteKey | null>(
    `${form0}key`,
    existing?.credential.type === 'ssh'
      ? { publicKey: existing.credential.publicKey, fingerprint: existing.credential.fingerprint }
      : null,
  )
  const [keyBusy, setKeyBusy] = useState(false)
  const [keyError, setKeyError, told] = useRefusal()
  const [rotateOpen, setRotateOpen] = useState(false)
  const [error, setError] = useState<unknown>(null)
  // The server said the old repository is gone: what was sent then, and what was in the form. It is offered only while
  // the form still holds the same.
  const [again, setAgain] = useState<{ input: ConnectRemoteInput; typed: string } | null>(null)
  const [asking, setAsking] = useState(false)
  // The server has asked for the person's word: what they send from now on has it.
  const [stay, setStay] = useState<StayingFiles | null>(null)
  const [fieldError, setFieldError] = useState<{ url?: string; token?: string; key?: string }>({})

  const plain = existing !== null || way[0] === 'form'
  useEffect(() => {
    onPlain?.(plain)
    return () => onPlain?.(false)
  }, [plain, onPlain])
  const formId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  // The button stays in view and what went wrong may not: it is brought there, once it has opened.
  useEffect(() => {
    if (!error && !stay && !Object.values(fieldError).some(Boolean)) return
    const at = window.setTimeout(() => {
      const said = formRef.current?.querySelector(
        '[aria-invalid="true"], [role="alert"], [data-slot="attachments-stay"]',
      )
      said?.scrollIntoView?.({ block: 'nearest' })
    }, 250)
    return () => window.clearTimeout(at)
  }, [error, stay, fieldError])

  const hadToken = existing?.credential.type === 'token' && !tokenNeeded
  const pickByAddress = (next: string) => {
    setUrl(next)
    if (!chose) {
      if (looksSsh(next)) setKind('ssh')
      else if (looksHttps(next)) setKind('token')
    }
  }

  const makeKey = async (rotate: boolean) => {
    setKeyBusy(true)
    setKeyError('')
    try {
      setKey(await spaceApi(space).remoteKey(rotate))
      setFieldError((f) => ({ ...f, key: undefined }))
    } catch (e) {
      setKeyError(t.fmt.labeled(t.remote.keyFailed, e instanceof Error ? e.message : ''))
    }
    setKeyBusy(false)
    setRotateOpen(false)
  }

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (connecting) return
    setError(null)
    const errs: typeof fieldError = {}
    // owner/name is enough for GitHub.
    const address =
      kind === 'github' && /^[\w.-]+\/[\w.-]+$/.test(url.trim())
        ? `https://github.com/${url.trim().replace(/\.git$/, '')}.git`
        : url.trim()
    if (address === '') errs.url = t.remote.urlRequired
    else if (kind === 'ssh' && !looksSsh(address)) errs.url = t.remote.mismatchSsh
    else if (kind === 'token' && !looksHttps(address)) errs.url = t.remote.mismatchToken
    else if (kind === 'github' && !looksGitHub(address)) errs.url = tg.sync.mismatchGitHub
    else if (refusal(address)) errs.url = refusal(address)
    if (kind === 'ssh' && !key) errs.key = t.remote.keyNeeded
    if (kind === 'token' && token === '' && !hadToken) errs.token = t.remote.tokenRequired
    setFieldError(errs)
    if (Object.keys(errs).length > 0) return
    const input: ConnectRemoteInput = {
      url: address,
      ...(stay ? { attachments: 'stay' as const } : {}),
      ...(branch.trim() ? { branch: branch.trim() } : {}),
      credential:
        kind === 'ssh'
          ? { type: 'ssh' }
          : kind === 'github'
            ? { type: 'connection', provider: 'github', via }
            : { type: 'token', ...(username.trim() ? { username: username.trim() } : {}), ...(token ? { token } : {}) },
    }
    await run(input)
  }

  const typedNow = JSON.stringify([url, branch, kind, via, username, token])

  const run = async (input: ConnectRemoteInput) => {
    setError(null)
    setAgain(null)
    const made = () => {
      dropKept(connectForm(space))
      toast.success(existing ? t.remote.updated : t.remote.connected)
    }
    // What was typed for a connection that asked for its token again is there in the plain form if this one fails too.
    const passOn = () => {
      if (!tokenFor) return
      const plain = connectForm(space) + (existing ? 'edit:' : 'new:')
      for (const [field, value] of Object.entries({ url, branch, kind, chose, username, way: 'form' }))
        keep(plain + field, value)
      dropKept(form0)
    }
    const before = known()
    try {
      const r = await connect.mutateAsync(input)
      setToken('')
      // Should it fail, the guide goes on at what it signs in with: the token has to be typed again.
      if ('job' in r && place[0] > CREDENTIAL_STEP) place[1](CREDENTIAL_STEP)
      // One that takes longer goes on as a job, and the page shows that in place of the form.
      if ('job' in r) passOn()
      else made()
      onDone()
    } catch (err) {
      const now = known()
      // The answer was lost, and the connection was begun: it is told as what it came to, made or failed.
      if (err instanceof ApiError && err.lost && before !== undefined && now && now.id !== before?.id) {
        if (now.state === 'done') made()
        else passOn()
        if (!jobActive(now)) return onDone()
      }
      if (told(err)) return
      // Nothing was made: it is a question, not a failure.
      const asked = attachmentsStay(err)
      if (asked) return setStay(asked)
      onRefused()
      setError(err)
      if (
        err instanceof ApiError &&
        err.code === 'history_incomplete' &&
        (err.body as { startAgain?: unknown } | undefined)?.startAgain === true
      )
        setAgain({ input, typed: typedNow })
    } finally {
      // The mutation holds the request, token included: let go of it at once.
      connect.reset()
    }
  }

  const staying = (
    <Reveal open={!!stay}>
      {stay && (
        <div data-slot="attachments-stay">
          <FormMessage tone="info">{tm.stay.connect(stay.files, formatBytes(stay.bytes))}</FormMessage>
        </div>
      )}
    </Reveal>
  )
  const startOver = (
    <>
      <Reveal open={again?.typed === typedNow}>
        {again?.typed === typedNow && (
          <div>
            <Button type="button" variant="outline" disabled={connecting} onClick={() => setAsking(true)}>
              {t.remote.startAgain}
            </Button>
          </div>
        )}
      </Reveal>
      <StartAgainDialog
        open={asking}
        onOpenChange={setAsking}
        onConfirm={() => {
          if (again) void run({ ...again.input, startAgain: true })
        }}
      />
    </>
  )
  const refused = refusal(url)
  const typedHost = hostOfAddress(url)
  // What the space is connected to already may be changed on its host; only a new connection is refused.
  const connectedThere = existing !== null && typedHost === hostOfAddress(existing.url)
  const inFull = !refused && !connectedThere && keptInFull(typedHost, hosts, providers)
  const accepted = <AcceptedServices hosts={hosts} providers={providers} />
  const urlField = (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Field
        label={t.remote.url}
        help={t.remote.urlHelp}
        value={url}
        onChange={(e) => pickByAddress(e.target.value)}
        placeholder={t.remote.urlPlaceholder}
        error={refused ?? fieldError.url}
        autoComplete="off"
        spellCheck={false}
        inputMode="url"
      />
      {accepted}
      <Reveal open={inFull}>
        <p role="status" className="text-xs text-warning">
          {tgs.full(typedHost)}
        </p>
      </Reveal>
    </div>
  )
  const branchField = (
    <Field
      label={t.remote.branch}
      help={t.remote.branchHelp}
      value={branch}
      onChange={(e) => setBranch(e.target.value)}
      placeholder="main"
      autoComplete="off"
      spellCheck={false}
    />
  )
  const credentialPicker = (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">{t.remote.credential}</legend>
      <Segmented
        label={t.remote.credential}
        value={kind}
        options={[
          { value: 'ssh', label: t.remote.ssh },
          { value: 'token', label: t.remote.token },
          ...(githubOffered ? [{ value: 'github', label: tgs.github }] : []),
        ]}
        onChange={(k) => {
          setKind(k as typeof kind)
          setChose(true)
        }}
      />
      <WayServices way={kind} hosts={hosts} />
    </fieldset>
  )
  const rotateDialog = (
    <>
      <AlertDialog open={rotateOpen} onOpenChange={setRotateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.remote.rotateTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.remote.rotateDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.remote.disconnectCancel}</AlertDialogCancel>
            <AlertDialogAction disabled={keyBusy} onClick={() => void makeKey(true)}>
              {t.remote.rotateConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
  const credentialBody = (
    <>
      {rotateDialog}
      <Swap on={kind}>
        {kind === 'ssh' ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground">{t.remote.sshHelp}</p>
            <Swap on={key ? 'key' : 'none'} className="space-y-2">
              {key ? (
                <>
                  <PublicKey publicKey={key.publicKey} fingerprint={key.fingerprint} title={t.remote.ssh} />
                  {/* A new key replaces the old one, which only a space not yet connected allows. */}
                  {!existing && (
                    <div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setRotateOpen(true)}
                        disabled={keyBusy}
                      >
                        <KeyRound aria-hidden="true" />
                        {t.remote.rotateKey}
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void makeKey(false)}
                    busy={keyBusy && t.remote.makingKey}
                  >
                    <KeyRound />
                    {t.remote.makeKey}
                  </Button>
                </div>
              )}
            </Swap>
            <Reveal open={!!fieldError.key}>
              <p className="text-xs text-destructive">{fieldError.key}</p>
            </Reveal>
            <Reveal open={!!keyError}>
              <p role="alert" className="text-xs text-destructive">
                {keyError}
              </p>
            </Reveal>
          </div>
        ) : kind === 'github' ? (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-muted-foreground">{tg.sync.help}</p>
            <div role="radiogroup" aria-label={tg.sync.viaLabel} className="grid grid-cols-1 gap-2">
              {(['app', 'user'] as const).map((v) => (
                <label
                  key={v}
                  className={`${CHECK_LABEL} cursor-pointer gap-x-2 rounded-lg border px-3 py-2 text-sm keys:has-[:focus-visible]:ring-3 keys:has-[:focus-visible]:ring-ring/50 ${via === v ? 'border-brand bg-brand/5' : ''} ${CARD_EDGE}`}
                >
                  <Radio name={`via-${space}`} className={CHECK_LINE} checked={via === v} onChange={() => setVia(v)} />
                  <span className="min-w-0">
                    <span className="block font-medium">{v === 'app' ? tg.sync.viaApp : tg.sync.viaUser}</span>
                    <span className="block text-xs text-muted-foreground">
                      {v === 'app' ? tg.sync.viaAppHelp : tg.sync.viaUserHelp}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <Reveal open={via === 'user' && github.data?.connection?.state !== 'ok'}>
              <p className="text-xs text-warning">{tg.sync.needConnection}</p>
            </Reveal>
            <RepoPicker onPick={(fullName) => setUrl(fullName)} />
          </div>
        ) : (
          <div className="grid gap-4">
            <Field
              label={t.remote.username}
              help={t.remote.usernameHelp}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="x-access-token"
              autoComplete="off"
              spellCheck={false}
            />
            <Field
              label={t.remote.tokenField}
              help={hadToken ? t.remote.tokenKeep : t.remote.tokenHelp}
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              // A saved token is never shown, so the box starts empty: leaving it so keeps it.
              placeholder={hadToken ? '••••••••' : ''}
              error={fieldError.token}
              autoComplete="new-password"
            />
          </div>
        )}
      </Swap>
    </>
  )
  // Words only in a foot, as everywhere.
  const send = (
    <Button type="submit" form={formId} busy={connecting && t.remote.connecting}>
      {foot === undefined && <Save aria-hidden="true" />}
      {stay ? tm.stay.connectConfirm : existing ? t.remote.saveChanges : t.remote.connect}
    </Button>
  )
  const form = (
    <form ref={formRef} id={formId} className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
      {urlField}
      {branchField}
      {credentialPicker}
      {credentialBody}
      {staying}
      <Reveal open={!!error}>
        <Problem error={error} />
      </Reveal>
      {startOver}
      {foot === undefined ? <div className="flex items-center gap-3">{send}</div> : foot && createPortal(send, foot)}
    </form>
  )
  // An existing connection is edited in the plain form; a new one starts with the guide.
  if (existing) return form
  const g = tsg.remote
  const addressOk =
    !refused && url.trim() !== '' && (kind === 'github' || (kind === 'ssh' ? looksSsh(url) : looksHttps(url)))
  const steps: GuideStepDef[] = [
    {
      id: 'repo',
      title: g.repo.title,
      outside: true,
      body: <p>{g.repo.body}</p>,
      children: accepted,
      links: allowsHost(hosts, 'github.com') ? [{ label: g.repo.github, href: 'https://github.com/new' }] : [],
    },
    {
      id: 'way',
      title: g.way.title,
      outside: false,
      body: <p>{g.way.body}</p>,
      children: credentialPicker,
      // Accepting what is shown is a choice: the address no longer changes it.
      onNext: () => setChose(true),
    },
    kind === 'ssh'
      ? {
          id: 'credential',
          title: g.key.title,
          outside: true,
          body: <p>{g.key.body}</p>,
          copy: key ? [{ label: g.key.copy, value: key.publicKey }] : [],
          children: credentialBody,
          ready: key !== null,
          hint: g.key.make,
        }
      : kind === 'token'
        ? {
            id: 'credential',
            title: g.token.title,
            outside: true,
            body: <p>{g.token.body}</p>,
            children: credentialBody,
            ready: token !== '',
            hint: g.token.needed,
          }
        : {
            id: 'credential',
            title: g.github.title,
            outside: false,
            body: <p>{g.github.body}</p>,
            children: (
              <>
                {credentialBody}
                {urlField}
              </>
            ),
            ready: !refused && url.trim() !== '',
            hint: refused ?? g.github.needed,
          },
    ...(kind === 'github'
      ? []
      : [
          {
            id: 'address',
            title: g.address.title,
            outside: false,
            body: <p>{g.address.body}</p>,
            children: (
              <>
                {urlField}
                {branchField}
              </>
            ),
            ready: addressOk,
            hint: refused ?? g.address.needed,
          },
        ]),
    {
      id: 'connect',
      title: g.connect.title,
      outside: false,
      body: (
        <>
          <p>{g.connect.body}</p>
          <Reveal open={Object.values(fieldError).some(Boolean)}>
            <div className="space-y-2">
              {Object.values(fieldError)
                .filter((m): m is string => !!m)
                .map((m) => (
                  <FormMessage key={m}>{m}</FormMessage>
                ))}
            </div>
          </Reveal>
          {staying}
          <Reveal open={!!error}>
            <Problem error={error} />
          </Reveal>
          {startOver}
        </>
      ),
    },
  ]
  return (
    <GuideSwitch
      initial={way[0]}
      way={way}
      lead={lead}
      guide={
        <Guide
          bare
          title={g.title}
          place={place}
          steps={steps}
          finish={{
            label: stay ? tm.stay.connectConfirm : g.connect.action,
            onClick: () => void submit(),
            pending: connecting,
          }}
        />
      }
      form={form}
    />
  )
}

// --- choosing a repository from what GitHub lists -----------------------------------------

// An account to look in, then its repositories a page (one call to GitHub) at a
// time, filtered by what has been loaded: GitHub cannot filter by name. Choosing
// one fills in the address; typing owner/name there works as well.
function RepoPicker({ onPick }: { onPick: (fullName: string) => void }) {
  const [open, setOpen] = useState(false)
  const owners = useConnectionOwners('github', open)
  const list = owners.data?.pages.flatMap((p) => p.items) ?? []
  const [login, setLogin] = useState('')
  const chosen = list.find((o) => o.login === login) ?? list[0]
  const which = chosen
    ? chosen.installationId !== null
      ? { installation: chosen.installationId }
      : { mine: true as const }
    : null
  const repos = useConnectionRepos('github', open ? which : null)
  const [filter, setFilter] = useState('')
  const items = (repos.data?.pages.flatMap((p) => p.items) ?? []).filter((r) =>
    r.fullName.toLowerCase().includes(filter.trim().toLowerCase()),
  )
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button type="button" variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? tg.sync.hidePicker : tg.sync.showPicker}
        </Button>
      </div>
      <Reveal open={open}>
        {open && (
          <div className={`grid min-w-0 grid-cols-1 gap-2 rounded-lg border p-3 ${CARD_EDGE}`}>
            {owners.isPending ? (
              <PanelSkeleton />
            ) : list.length === 0 ? (
              <p className="text-sm text-muted-foreground">{tg.sync.noOwners}</p>
            ) : (
              <>
                <NativeSelect
                  aria-label={tg.sync.pickOwner}
                  value={chosen?.login ?? ''}
                  onChange={(e) => setLogin(e.target.value)}
                >
                  {list.map((o) => (
                    <option key={o.login} value={o.login}>
                      {o.login}
                    </option>
                  ))}
                </NativeSelect>
                {owners.hasNextPage && (
                  <div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={owners.isFetchingNextPage}
                      onClick={() => void owners.fetchNextPage()}
                    >
                      {tg.newSpace.moreOwners}
                    </Button>
                  </div>
                )}
                <Input
                  aria-label={tg.sync.filter}
                  placeholder={tg.sync.filter}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  className="w-full min-w-0"
                  autoComplete="off"
                />
                {repos.isPending ? (
                  <PanelSkeleton />
                ) : repos.isError ? (
                  <p role="alert" className="text-sm text-destructive break-words">
                    {t.fmt.labeled(tg.sync.reposFailed, repos.error.message)}
                  </p>
                ) : items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{tg.sync.noRepos}</p>
                ) : (
                  <Rows className="max-h-56 overflow-y-auto rounded-md border">
                    {items.map((r) => (
                      <li key={r.id}>
                        <button
                          type="button"
                          className="flex w-full min-w-0 flex-wrap items-center gap-x-2 px-3 py-1.5 text-left text-sm break-all hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
                          onClick={() => onPick(r.fullName)}
                        >
                          {r.fullName}
                          <span className="text-xs text-muted-foreground">
                            {r.private ? tg.sync.private : tg.sync.public}
                          </span>
                          {!r.canPush && <span className="text-xs text-warning">{tg.sync.readOnly}</span>}
                        </button>
                      </li>
                    ))}
                  </Rows>
                )}
                {repos.hasNextPage && (
                  <div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      busy={repos.isFetchingNextPage && tg.sync.moreRepos}
                      onClick={() => void repos.fetchNextPage()}
                    >
                      {tg.sync.moreRepos}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </Reveal>
    </div>
  )
}
