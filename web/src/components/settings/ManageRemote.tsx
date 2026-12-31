// What can be done with the repository a space follows, in a dialog: synchronizing now, how it is connected, changing that,
// and disconnecting.

import { useState } from 'react'
import { Unlink } from 'lucide-react'
import { toast } from 'sonner'
import { useConnecting, useDisconnectRemote, useProvider } from '@/api/hooks'
import type { Job, Remote, RemoteUpdates } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { BrandIcon } from '@/components/brand/BrandIcon'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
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
import { Steps } from '@/components/ui/motion'
import { t } from '@/i18n'
import { tg } from '@/i18n/github'
import { tm } from '@/i18n/moves'
import { dropKept } from '@/lib/kept'
import { absoluteTime, relativeTime } from '@/lib/time'
import { connectForm, ConnectForm, type TypedToken } from './ConnectForm'
import { PublicKey, StateBadge } from './RemoteParts'
import { SyncNow } from './RemoteTrouble'
import { modeOf } from './storagePlaces'

export function ManageRemote({
  space,
  remote,
  open,
  onOpenChange,
  finalFocus,
  editing,
  setEditing,
  tokenFor,
  typed,
  onTyped,
  onRefused,
  onDone,
}: {
  space: string
  remote: Remote
  open: boolean
  onOpenChange: (open: boolean) => void
  finalFocus: () => HTMLElement | true
  editing: boolean
  setEditing: (editing: boolean) => void
  tokenFor: Job | null
  typed: TypedToken | null
  onTyped: (typed: TypedToken | null) => void
  onRefused: () => void
  onDone: () => void
}) {
  const connecting = useConnecting(space)
  const [foot, setFoot] = useState<HTMLDivElement | null>(null)
  return (
    <ResponsiveDialog
      open={open}
      // What the server answers has a place to be said.
      busy={connecting}
      onOpenChange={(next) => (next || !connecting) && onOpenChange(next)}
      title={editing ? t.remote.editConnection : tm.manage.title}
      finalFocus={finalFocus}
      fade
      footRef={editing ? setFoot : undefined}
      footer={
        editing && (
          <Button
            type="button"
            variant="outline"
            disabled={connecting}
            onClick={() => {
              // What was typed goes with the button that cancels it.
              dropKept(connectForm(space))
              onTyped(null)
              setEditing(false)
            }}
          >
            {t.remote.cancelEdit}
          </Button>
        )
      }
    >
      <Steps step={editing ? 'edit' : 'main'} depth={editing ? 1 : 0} className="flex min-w-0 flex-col gap-4 py-1">
        {editing ? (
          <div key="edit" className="flex min-w-0 flex-col gap-4" data-slot="remote-edit">
            {tokenFor && <FormMessage tone="info">{tm.connect.tokenBody}</FormMessage>}
            <ConnectForm
              key={tokenFor?.id ?? 'form'}
              space={space}
              existing={remote}
              tokenFor={tokenFor}
              typed={typed}
              onTyped={onTyped}
              onRefused={onRefused}
              onDone={onDone}
              foot={foot}
            />
          </div>
        ) : (
          <Details key="main" space={space} remote={remote} onEdit={() => setEditing(true)} />
        )}
      </Steps>
    </ResponsiveDialog>
  )
}

function Details({ space, remote, onEdit }: { space: string; remote: Remote; onEdit: () => void }) {
  const disconnect = useDisconnectRemote(space)
  const [confirm, setConfirm] = useState(false)
  // The platform a connection goes through: the icon is picked by the provider's type.
  const platform = useProvider(
    remote.credential.type === 'connection' ? remote.credential.provider : '',
    remote.credential.type === 'connection',
  )
  const mode = modeOf(remote)
  const doDisconnect = async () => {
    try {
      await disconnect.mutateAsync()
      toast.success(t.remote.disconnected)
    } catch (e) {
      toast.error(t.fmt.labeled(t.remote.disconnectFailed, e instanceof Error ? e.message : ''))
    }
    setConfirm(false)
  }
  return (
    <div className="flex min-w-0 flex-col gap-4" data-slot="remote-details">
      <div className="grid min-w-0 gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StateBadge state={remote.state} />
          <SyncNow space={space} />
        </div>
        <p className="text-sm break-words text-muted-foreground" role="status">
          {remote.lastSync
            ? t.fmt.labeled(t.remote.lastSync, t.fmt.note(relativeTime(remote.lastSync), absoluteTime(remote.lastSync)))
            : t.remote.never}
        </p>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{t.remote.address}</dt>
        <dd className="font-mono text-xs/5 break-all">{remote.url}</dd>
        <dt className="text-muted-foreground">{t.remote.branch}</dt>
        <dd className="min-w-0 break-words">{remote.branch}</dd>
        <dt className="text-muted-foreground">{t.remote.credentialLabel}</dt>
        <dd className="flex min-w-0 items-center gap-1.5 break-words">
          {remote.credential.type === 'connection' && (
            <BrandIcon type={platform.data?.type ?? remote.credential.provider} className="size-4 shrink-0" />
          )}
          <span className="min-w-0">{credentialText(remote)}</span>
        </dd>
        {remote.updates && (
          <>
            <dt className="text-muted-foreground">{t.remote.updates}</dt>
            <dd className="min-w-0 break-words" data-slot="remote-updates" data-mode={remote.updates.mode}>
              <UpdatesLine updates={remote.updates} />
            </dd>
          </>
        )}
        {remote.hostKey && (
          <>
            <dt className="text-muted-foreground">{t.remote.hostKey}</dt>
            <dd>
              <code className="font-mono text-xs break-all">{remote.hostKey}</code>
              <p className="mt-0.5 text-xs text-muted-foreground">{t.remote.hostKeyHelp}</p>
            </dd>
          </>
        )}
      </dl>
      {remote.credential.type === 'ssh' && (
        <PublicKey
          publicKey={remote.credential.publicKey}
          fingerprint={remote.credential.fingerprint}
          title={t.remote.sshKeyOf}
        />
      )}
      {mode === 'own' ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onEdit}>
            {t.remote.editConnection}
          </Button>
          <Button variant="outline" onClick={() => setConfirm(true)}>
            <Unlink aria-hidden="true" />
            {t.remote.disconnect}
          </Button>
        </div>
      ) : (
        <p className="text-xs break-words text-muted-foreground" data-slot="at-target-note">
          {tg.sync.atTargetNote}
        </p>
      )}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.remote.disconnectTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.remote.disconnectDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.remote.disconnectCancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              busy={disconnect.isPending && t.remote.disconnectConfirm}
              onClick={() => void doDisconnect()}
            >
              {t.remote.disconnectConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// How the space learns of changes made on the remote: told of each push, or polling (and why).
function UpdatesLine({ updates }: { updates: RemoteUpdates }) {
  if (updates.mode === 'push') {
    return (
      <>
        <p>{t.remote.updatesPush(updates.via)}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {t.fmt.labeled(
            t.remote.lastDelivery,
            updates.lastDelivery
              ? t.fmt.note(relativeTime(updates.lastDelivery), absoluteTime(updates.lastDelivery))
              : t.remote.noDeliveryYet,
          )}
        </p>
      </>
    )
  }
  const why = (t.remote.pollReasons as Record<string, string>)[updates.reason]
  return (
    <>
      <p>{t.remote.updatesPoll}</p>
      {why && <p className="mt-0.5 text-xs text-muted-foreground">{why}</p>}
    </>
  )
}

// What the credential is, in words; a GitHub one names what it syncs with and holds no secret.
function credentialText(remote: Remote): string {
  const c = remote.credential
  if (c.type === 'ssh') return t.remote.ssh
  if (c.type === 'token') return t.remote.tokenOf(c.username)
  switch (c.via) {
    case 'app':
      return tg.sync.viaAppOf(c.account)
    case 'user':
      return tg.sync.viaUserOf(c.user.username, c.login)
    case 'site':
      return tg.sync.viaSiteOf(c.account)
    default:
      return tg.sync.viaTenantOf(c.account)
  }
}
