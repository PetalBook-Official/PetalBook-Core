// What is wrong with the sync of a space, in its card: what happened, what it means for the notes, and what fixes it.

import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, Check, CirclePause, CloudOff, ExternalLink, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { useAcceptRemote, useProvider, useSession, useSyncRemote } from '@/api/hooks'
import type { Remote } from '@/api/types'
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
import { t } from '@/i18n'
import { tg } from '@/i18n/github'
import { settingsPath } from './sections'
import { useOutside, useSettingsLink } from './useSettings'

export function SyncNow({ space }: { space: string }) {
  const sync = useSyncRemote(space)
  const go = async () => {
    try {
      const r = await sync.mutateAsync()
      if (r.state === 'ok') toast.success(t.remote.synced)
      else toast.warning(t.fmt.labeled(t.remote.syncFailed, r.error || t.remote.state[r.state]))
    } catch (e) {
      toast.error(t.fmt.labeled(t.remote.syncFailed, e instanceof Error ? e.message : ''))
    }
  }
  return (
    <Button type="button" variant="outline" busy={sync.isPending && t.remote.syncing} onClick={() => void go()}>
      <RefreshCw aria-hidden="true" />
      {t.remote.syncNow}
    </Button>
  )
}

export function RemoteTrouble({ space, remote }: { space: string; remote: Remote }) {
  if (remote.state === 'offline')
    return (
      <Trouble
        icon={CloudOff}
        title={t.remote.offlineTitle}
        error={remote.error}
        body={[t.remote.offlineBody]}
        actions={<SyncNow space={space} />}
      />
    )
  if (remote.state === 'rewritten') return <Rewritten space={space} remote={remote} />
  if (remote.state === 'error') return <NeedsAttention space={space} remote={remote} />
  return null
}

function Trouble({
  icon: Icon,
  title,
  error,
  body,
  bad = false,
  actions,
}: {
  icon: typeof AlertTriangle
  title: string
  // The server's own words.
  error?: string
  body: string[]
  bad?: boolean
  actions: ReactNode
}) {
  return (
    <div role="alert" className="grid min-w-0 gap-2 text-sm" data-slot="remote-trouble">
      <p className={`flex min-w-0 items-start gap-1.5 font-medium ${bad ? 'text-destructive' : 'text-warning'}`}>
        <span className="flex h-lh shrink-0 items-center">
          <Icon aria-hidden="true" className="size-4" />
        </span>
        <span className="min-w-0 break-words">{title}</span>
      </p>
      {error && <p className="font-mono text-xs break-words">{error}</p>}
      {body.map((line) => (
        <p key={line} className="break-words text-muted-foreground">
          {line}
        </p>
      ))}
      <div className="flex flex-wrap items-center gap-2 pt-1">{actions}</div>
    </div>
  )
}

// An error that has a code of its own says what to do about it: the GitHub ones are fixed by connecting again, by
// installing the App again, or by an administrator.
function NeedsAttention({ space, remote }: { space: string; remote: Remote }) {
  // Settings is open over a page: the place to return to travels along to the next section, and so does the space.
  const { state } = useSettingsLink()
  const outside = useOutside('sync')
  const session = useSession()
  const github = useProvider('github', remote.credential.type === 'connection')
  const [busy, setBusy] = useState(false)
  const me = session.data?.user?.id
  const c = remote.credential
  const owner = c.type === 'connection' && c.via === 'user' ? c.user : null
  const mine = owner !== null && owner.id === me
  const reconnect = async () => {
    setBusy(true)
    try {
      const { url } = await api.connectionStart('github', outside.back)
      outside.leave(url)
    } catch (e) {
      setBusy(false)
      toast.error(t.fmt.labeled(tg.sync.reconnectFailed, e instanceof Error ? e.message : ''))
    }
  }
  const code = remote.errorCode
  const known = (tg.sync.codes as Record<string, { title: string; body: (who: string) => string }>)[code]
  if (!known || !Object.hasOwn(tg.sync.codes, code))
    return (
      <Trouble
        icon={AlertTriangle}
        bad
        title={t.remote.errorTitle}
        error={remote.error}
        body={[t.remote.errorBody]}
        actions={<SyncNow space={space} />}
      />
    )
  return (
    <Trouble
      icon={AlertTriangle}
      bad
      title={known.title}
      error={remote.error}
      body={[known.body(owner?.username ?? ''), tg.sync.keptSafe]}
      actions={
        <>
          {(code === 'connection_expired' || code === 'connection_missing') && mine && (
            <Button type="button" onClick={() => void reconnect()} busy={busy}>
              <RefreshCw aria-hidden="true" />
              {tg.sync.reconnect}
            </Button>
          )}
          {code === 'access_lost' && mine && (
            <Button render={<Link to={settingsPath('connections')} state={state} replace />}>
              {tg.sync.accountLinks}
            </Button>
          )}
          {code === 'installation_gone' && github.data?.app && (
            <a
              className="inline-flex touch-hit-y items-center gap-1 text-sm break-all underline underline-offset-4"
              href={github.data.app.installUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              {tg.sync.openInstall}
              <ExternalLink className="size-3.5 shrink-0" />
            </a>
          )}
          <SyncNow space={space} />
        </>
      }
    />
  )
}

// The remote's history no longer contains what the server last saw: writes are
// paused until the owner accepts the new history.
function Rewritten({ space, remote }: { space: string; remote: Remote }) {
  const accept = useAcceptRemote(space)
  const sync = useSyncRemote(space)
  const [open, setOpen] = useState(false)
  const r = remote.rewritten

  const doAccept = async () => {
    if (!r) return
    try {
      await accept.mutateAsync(r.remote)
      setOpen(false)
      toast.success(t.remote.accepted)
    } catch (e) {
      setOpen(false)
      // The remote moved on again: look at it afresh before deciding.
      if (e instanceof ApiError && e.code === 'conflict') {
        toast.warning(t.remote.acceptStale)
        void sync.mutateAsync().catch(() => undefined)
      } else toast.error(t.fmt.labeled(t.remote.acceptFailed, e instanceof Error ? e.message : ''))
    }
  }

  return (
    <>
      <Trouble
        icon={CirclePause}
        title={t.remote.rewrittenTitle}
        body={[t.remote.rewrittenBody, t.remote.rewrittenChoices]}
        actions={
          <>
            <Button type="button" variant="outline" onClick={() => setOpen(true)} disabled={!r}>
              <Check aria-hidden="true" />
              {t.remote.accept}
            </Button>
            <SyncNow space={space} />
          </>
        }
      />
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.remote.acceptTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.remote.acceptDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          {r && (
            <dl className="grid gap-2 text-left">
              <Commit label={t.remote.rewrittenLastGood} commit={r.lastGood} />
              <Commit label={t.remote.rewrittenRemote} commit={r.remote} />
            </dl>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t.remote.acceptCancel}</AlertDialogCancel>
            <AlertDialogAction busy={accept.isPending && t.remote.acceptConfirm} onClick={() => void doAccept()}>
              {t.remote.acceptConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function Commit({ label, commit }: { label: string; commit: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>
        <code className="font-mono text-xs break-all select-all">{commit}</code>
      </dd>
    </div>
  )
}
