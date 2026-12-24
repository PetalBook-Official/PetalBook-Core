// Settings, Sync, of the engine that keeps several spaces on this computer (`serve --data`): the space syncs with a
// Git repository of the person's own (docs/api.md, "Your own repository"). Unlike a server's remote, the space works
// by itself and syncing merges both sides, so this panel connects, syncs by hand, shows what the last sync did (with
// the conflict copies it made) and disconnects. The parts that are the same as the server's (the public key, the
// state, the notice) are those of SyncPanel.

import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, CloudOff, KeyRound, RefreshCw, Save, Unlink } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError, spaceApi } from '@/api/client'
import { useActiveSpace, useConnectRemote, useDisconnectRemote, useRemote, useSyncRemote } from '@/api/hooks'
import type { ConnectRemoteInput, Remote, RemoteKey, SyncResult } from '@/api/types'
import { FormMessage, Field } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { PanelSkeleton, SectionSkeleton } from '@/components/skeletons'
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
import { absoluteTime, relativeTime } from '@/lib/time'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { tsg } from '@/i18n/setup'
import { Guide, GuideSwitch, type GuideStepDef } from '@/components/guide/Guide'
import { SettingsNote, SettingsSection } from './SettingsParts'
import { Notice, PublicKey, StateBadge } from './SyncPanel'
import { CARD_EDGE, SECTION_STACK_Y } from '@/lib/density'
import { Radio } from '@/components/ui/radio'
import { useRefusal } from '@/components/layout/useSpaceState'
import { Reveal, Swap, useOpening } from '@/components/ui/motion'

const looksSsh = (url: string) => /^(ssh:\/\/|[\w.-]+@[\w.-]+:)/.test(url.trim())
const looksHttps = (url: string) => /^https:\/\//i.test(url.trim())

// What a button is for a finger: tall on a touch screen.

export function LocalSyncPanel({ space }: { space: string }) {
  const { spaces, resolving } = useActiveSpace()
  if (resolving) return <SectionSkeleton />
  if (!spaces.some((s) => s.id === space)) return <SettingsNote>{t.editor.spaceMissing}</SettingsNote>
  return (
    <div className={`min-w-0 ${SECTION_STACK_Y}`} data-slot="local-sync">
      <RemoteSection space={space} />
    </div>
  )
}

function RemoteSection({ space }: { space: string }) {
  const remote = useRemote(space)
  return (
    <SettingsSection title={t.localSync.title} id="local-sync-title">
      {remote.isPending ? (
        <PanelSkeleton />
      ) : remote.isError ? (
        <ErrorState
          error={remote.error}
          message={t.fmt.labeled(t.remote.loadFailed, remote.error.message)}
          onRetry={() => void remote.refetch()}
        />
      ) : (
        <RemoteBody space={space} remote={remote.data} />
      )}
    </SettingsSection>
  )
}

function RemoteBody({ space, remote }: { space: string; remote: Remote | null }) {
  const body = useOpening<HTMLDivElement>(remote ? 'following' : 'none')
  return (
    <div ref={body} className="flex min-w-0 flex-col gap-3">
      {remote === null ? (
        <>
          <p className="text-sm text-muted-foreground">{t.localSync.intro}</p>
          <ConnectForm space={space} existing={null} />
        </>
      ) : (
        <Following space={space} remote={remote} />
      )}
    </div>
  )
}

// --- connected -----------------------------------------------------------------------------

function Following({ space, remote }: { space: string; remote: Remote }) {
  const sync = useSyncRemote(space)
  const disconnect = useDisconnectRemote(space)
  const [editing, setEditing] = useState(false)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)

  const syncNow = async () => {
    try {
      const r = await sync.mutateAsync()
      if (r.result && r.result.state !== 'equal') toast.success(t.localSync.synced)
      else toast.success(t.localSync.syncedNothing)
    } catch (e) {
      toast.error(t.fmt.labeled(t.localSync.syncFailed, e instanceof Error ? e.message : ''))
    }
  }
  const doDisconnect = async () => {
    try {
      await disconnect.mutateAsync()
      setConfirmDisconnect(false)
      toast.success(t.localSync.disconnected)
    } catch (e) {
      setConfirmDisconnect(false)
      toast.error(t.fmt.labeled(t.localSync.disconnectFailed, e instanceof Error ? e.message : ''))
    }
  }
  const c = remote.credential

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <StateBadge state={remote.state} />
        <span className="text-sm text-muted-foreground" role="status">
          {remote.lastSync
            ? t.fmt.labeled(
                t.localSync.lastSync,
                t.fmt.note(relativeTime(remote.lastSync), absoluteTime(remote.lastSync)),
              )
            : t.localSync.never}
        </span>
      </div>

      <Reveal open={remote.state === 'offline'}>
        <Notice icon={CloudOff} title={t.localSync.offlineTitle} body={t.localSync.offlineBody} error={remote.error} />
      </Reveal>
      <Reveal open={remote.state === 'error'}>
        <Notice
          icon={AlertTriangle}
          title={t.localSync.errorTitle}
          body={
            Object.hasOwn(t.localSync.codes, remote.errorCode)
              ? t.localSync.codes[remote.errorCode]
              : t.localSync.errorBody
          }
          error={remote.error}
          tone="error"
        />
      </Reveal>

      <Reveal open={!!remote.result}>{remote.result && <Result space={space} result={remote.result} />}</Reveal>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{t.localSync.address}</dt>
        <dd className="font-mono text-xs break-all">{remote.url}</dd>
        <dt className="text-muted-foreground">{t.localSync.branch}</dt>
        <dd className="break-words">{remote.branch}</dd>
        <dt className="text-muted-foreground">{t.localSync.credentialLabel}</dt>
        <dd className="break-words">
          {c.type === 'ssh' ? t.localSync.ssh : c.type === 'token' ? t.localSync.tokenOf(c.username) : ''}
        </dd>
        {remote.hostKey && (
          <>
            <dt className="text-muted-foreground">{t.localSync.hostKey}</dt>
            <dd className="min-w-0">
              <code className="font-mono text-xs break-all">{remote.hostKey}</code>
              <p className="mt-0.5 text-xs text-muted-foreground">{t.localSync.hostKeyHelp}</p>
            </dd>
          </>
        )}
      </dl>

      {c.type === 'ssh' && (
        <PublicKey publicKey={c.publicKey} fingerprint={c.fingerprint} title={t.localSync.sshKeyOf} />
      )}

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void syncNow()} disabled={sync.isPending}>
          {sync.isPending ? <Spinner /> : <RefreshCw />}
          {sync.isPending ? t.localSync.syncing : t.localSync.syncNow}
        </Button>
        <Button variant="outline" onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
          {editing ? t.localSync.cancelEdit : t.localSync.editConnection}
        </Button>
        <Button variant="outline" onClick={() => setConfirmDisconnect(true)}>
          <Unlink aria-hidden="true" />
          {t.localSync.disconnect}
        </Button>
      </div>

      <Reveal open={editing}>
        {editing && (
          <div className={`min-w-0 rounded-lg border bg-muted/20 p-4 ${CARD_EDGE}`}>
            <ConnectForm space={space} existing={remote} onDone={() => setEditing(false)} />
          </div>
        )}
      </Reveal>

      <AlertDialog open={confirmDisconnect} onOpenChange={setConfirmDisconnect}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.localSync.disconnectTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.localSync.disconnectDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.localSync.disconnectCancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={disconnect.isPending}
              onClick={() => void doDisconnect()}
            >
              {t.localSync.disconnectConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// What the last sync that moved something did, and, when both sides had changed a page, where both versions are.
function Result({ space, result }: { space: string; result: SyncResult }) {
  const urls = spaceUrls(space)
  // One entry per page: a page can conflict in several parts and still has one copy.
  const pages = new Map<string, { path: string; copyId?: string; copyPath?: string }>()
  for (const c of result.conflicts) {
    const kept = pages.get(c.id)
    pages.set(c.id, { path: c.path, copyId: c.copyId ?? kept?.copyId, copyPath: c.copyPath ?? kept?.copyPath })
  }
  const moved = result.pushed > 0 || result.pulled > 0
  return (
    <div className="grid min-w-0 gap-2 text-sm" data-slot="sync-result">
      {moved && (
        <p className="text-muted-foreground">
          <span className="font-medium text-foreground">{t.localSync.resultTitle}</span>
          {t.fmt.colon}
          {t.localSync.result(result.pushed, result.pulled)}{' '}
          <span title={absoluteTime(result.at)}>{relativeTime(result.at)}</span>
        </p>
      )}
      {result.conflictPages > 0 && (
        <div
          role="status"
          data-slot="conflicts"
          className={`grid min-w-0 gap-2 rounded-lg border border-warning/50 bg-warning/5 p-3 ${CARD_EDGE}`}
        >
          <p className="flex items-start gap-1.5 font-medium">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {t.localSync.conflictsNotice(result.conflictPages)}
          </p>
          <p className="text-xs text-muted-foreground">{t.localSync.conflictsHelp}</p>
          <ul className="grid min-w-0 gap-2">
            {[...pages.entries()].map(([id, p]) => (
              <li key={id} className="grid min-w-0 gap-0.5 text-xs">
                <Link
                  to={urls.page(id)}
                  className="inline-flex min-h-6 items-center break-all underline underline-offset-4 touch-hit-y"
                >
                  {t.localSync.keptHere}
                  {t.fmt.colon}
                  {p.path}
                </Link>
                {p.copyId && (
                  <Link
                    to={urls.page(p.copyId)}
                    className="inline-flex min-h-6 items-center break-all underline underline-offset-4 touch-hit-y"
                  >
                    {t.localSync.otherVersion}
                    {t.fmt.colon}
                    {p.copyPath}
                  </Link>
                )}
              </li>
            ))}
            {result.files.map((f) => (
              <li key={f.path} className="min-w-0 text-xs break-all">
                {t.localSync.fileCopy(f.path, f.copyPath)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

// --- connecting ---------------------------------------------------------------------------

// What the engine said to a connect that did not go through: its text for the code, and that nothing was changed.
function Problem({ error }: { error: unknown }) {
  if (!error) return null
  const message = error instanceof Error ? error.message : ''
  // An answer that says why the first sync could not finish: the space is as it was.
  const kept = error instanceof ApiError && [409, 502, 503].includes(error.status)
  return (
    <div
      role="alert"
      className={`grid min-w-0 gap-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm ${CARD_EDGE}`}
    >
      <p className="font-medium">{t.localSync.failed}</p>
      <p className="break-words">{message}</p>
      {kept && <p className="text-muted-foreground">{t.localSync.nothingChanged}</p>}
    </div>
  )
}

function ConnectForm({ space, existing, onDone }: { space: string; existing: Remote | null; onDone?: () => void }) {
  const connect = useConnectRemote(space)
  const [url, setUrl] = useState(existing?.url ?? '')
  const [branch, setBranch] = useState(existing?.branch ?? '')
  const [kind, setKind] = useState<'ssh' | 'token'>(existing?.credential.type === 'token' ? 'token' : 'ssh')
  // Until the person picks one, the address decides.
  const [chose, setChose] = useState(existing !== null)
  const [username, setUsername] = useState(existing?.credential.type === 'token' ? existing.credential.username : '')
  const [token, setToken] = useState('')
  const [key, setKey] = useState<RemoteKey | null>(
    existing?.credential.type === 'ssh'
      ? { publicKey: existing.credential.publicKey, fingerprint: existing.credential.fingerprint }
      : null,
  )
  const [keyBusy, setKeyBusy] = useState(false)
  const [keyError, setKeyError, told] = useRefusal()
  const [rotateOpen, setRotateOpen] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [fieldError, setFieldError] = useState<{ url?: string; token?: string; key?: string }>({})
  const hadToken = existing?.credential.type === 'token'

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
      setKeyError(t.fmt.labeled(t.localSync.keyFailed, e instanceof Error ? e.message : ''))
    }
    setKeyBusy(false)
    setRotateOpen(false)
  }

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (connect.isPending) return
    setError(null)
    const errs: typeof fieldError = {}
    const address = url.trim()
    if (address === '') errs.url = t.localSync.urlRequired
    else if (kind === 'ssh' && !looksSsh(address)) errs.url = t.localSync.mismatchSsh
    else if (kind === 'token' && !looksHttps(address)) errs.url = t.localSync.mismatchToken
    if (kind === 'ssh' && !key) errs.key = t.localSync.keyNeeded
    if (kind === 'token' && token === '' && !hadToken) errs.token = t.localSync.tokenRequired
    setFieldError(errs)
    if (Object.keys(errs).length > 0) return
    const input: ConnectRemoteInput = {
      url: address,
      ...(branch.trim() ? { branch: branch.trim() } : {}),
      credential:
        kind === 'ssh'
          ? { type: 'ssh' }
          : { type: 'token', ...(username.trim() ? { username: username.trim() } : {}), ...(token ? { token } : {}) },
    }
    try {
      await connect.mutateAsync(input)
      setToken('')
      toast.success(existing ? t.localSync.updated : t.localSync.connected)
      onDone?.()
    } catch (err) {
      if (told(err)) return
      setError(err)
    } finally {
      // The mutation holds the request, token included: let go of it at once.
      connect.reset()
    }
  }

  const urlField = (
    <Field
      label={t.localSync.url}
      help={t.localSync.urlHelp}
      value={url}
      onChange={(e) => pickByAddress(e.target.value)}
      placeholder={t.localSync.urlPlaceholder}
      error={fieldError.url}
      autoComplete="off"
      spellCheck={false}
      inputMode="url"
    />
  )
  const branchField = (
    <Field
      label={t.localSync.branch}
      help={t.localSync.branchHelp}
      value={branch}
      onChange={(e) => setBranch(e.target.value)}
      placeholder="main"
      autoComplete="off"
      spellCheck={false}
    />
  )
  const credentialPicker = (
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-1 text-sm font-medium">{t.localSync.credential}</legend>
      <div role="radiogroup" aria-label={t.localSync.credential} className="flex flex-wrap gap-2">
        {(['ssh', 'token'] as const).map((k) => (
          <label
            key={k}
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm pointer-coarse:min-h-11 keys:has-[:focus-visible]:ring-3 keys:has-[:focus-visible]:ring-ring/50 ${kind === k ? 'border-brand bg-brand/5' : ''} ${CARD_EDGE}`}
          >
            <Radio
              name={`credential-${space}`}
              checked={kind === k}
              onChange={() => {
                setKind(k)
                setChose(true)
              }}
            />
            {k === 'ssh' ? t.localSync.ssh : t.localSync.token}
          </label>
        ))}
      </div>
    </fieldset>
  )
  const rotateDialog = (
    <>
      <AlertDialog open={rotateOpen} onOpenChange={setRotateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.localSync.rotateTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.localSync.rotateDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.localSync.disconnectCancel}</AlertDialogCancel>
            <AlertDialogAction disabled={keyBusy} onClick={() => void makeKey(true)}>
              {t.localSync.rotateConfirm}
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
          <div className="flex min-w-0 flex-col gap-2">
            <p className="text-xs text-muted-foreground">{t.localSync.sshHelp}</p>
            <Swap on={key ? 'key' : 'none'} className="space-y-2">
              {key ? (
                <>
                  <PublicKey publicKey={key.publicKey} fingerprint={key.fingerprint} title={t.localSync.ssh} />
                  {/* A new key replaces the old one, which a connection that uses it does not allow. */}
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
                        {t.localSync.rotateKey}
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <div>
                  <Button type="button" variant="outline" onClick={() => void makeKey(false)} disabled={keyBusy}>
                    {keyBusy ? <Spinner /> : <KeyRound />}
                    {keyBusy ? t.localSync.makingKey : t.localSync.makeKey}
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
        ) : (
          <div className="grid gap-4">
            <Field
              label={t.localSync.username}
              help={t.localSync.usernameHelp}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="x-access-token"
              autoComplete="off"
              spellCheck={false}
            />
            <Field
              label={t.localSync.tokenField}
              help={hadToken ? t.localSync.tokenKeep : t.localSync.tokenHelp}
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
  const form = (
    <form className="flex min-w-0 flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
      {urlField}
      {branchField}
      {credentialPicker}
      {credentialBody}
      <Reveal open={!!error}>
        <Problem error={error} />
      </Reveal>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={connect.isPending}>
          {connect.isPending ? <Spinner /> : <Save aria-hidden="true" />}
          {connect.isPending ? t.localSync.connecting : existing ? t.localSync.saveChanges : t.localSync.connect}
        </Button>
      </div>
    </form>
  )
  // An existing connection is edited in the plain form; a new one starts with the guide.
  if (existing) return form
  const g = tsg.remote
  const addressOk = url.trim() !== '' && (kind === 'ssh' ? looksSsh(url) : looksHttps(url))
  const steps: GuideStepDef[] = [
    {
      id: 'repo',
      title: g.repo.title,
      outside: true,
      body: <p>{g.repo.body}</p>,
      links: [{ label: g.repo.github, href: 'https://github.com/new' }],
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
      : {
          id: 'credential',
          title: g.token.title,
          outside: true,
          body: <p>{g.token.body}</p>,
          children: credentialBody,
          ready: token !== '',
          hint: g.token.needed,
        },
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
      hint: g.address.needed,
    },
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
          <Reveal open={!!error}>
            <Problem error={error} />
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
          finish={{ label: g.connect.action, onClick: () => void submit(), pending: connect.isPending }}
        />
      }
      form={form}
    />
  )
}
