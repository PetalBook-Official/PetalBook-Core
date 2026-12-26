import { useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { Fingerprint, Pencil, Trash2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError, ensureFresh } from '@/api/client'
import { keys, useAuthProviders } from '@/api/hooks'
import type { AccountInfo, Passkey } from '@/api/types'
import { Field, FormMessage } from '@/components/auth/Field'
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
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { goToAppForPasskey, useTenantHost } from '@/lib/orgHost'
import { keepMadeFor } from '@/lib/currentTenant'
import { createCredential, passkeyFailure } from '@/lib/webauthn'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { onButton } from '@/i18n/menuWords'
import { SettingsSection } from './SettingsParts'
import { CARD_EDGE } from '@/lib/density'
import { Reveal, Rows } from '@/components/ui/motion'
import { inShell, canUsePasskeys } from '@/lib/shell'

// A person's passkeys (docs/api.md, "Account passkeys"): the list, adding one, renaming and deleting. It is also
// the page a held session is left with, where adding the first one lifts the hold. The account's security page
// shows the passkeys in its one list of sign-in methods and uses the pieces below: `useAddPasskey` and
// `usePasskeyActions`.
export function PasskeysSection({ account, onAdded }: { account: AccountInfo; onAdded?: () => void }) {
  const list = account.passkeys ?? []
  const actions = usePasskeyActions(account)
  return (
    <SettingsSection title={ts.passkeys.title} id="passkeys-heading" description={ts.passkeys.help}>
      {account.user.passkeyRequired && <FormMessage tone="info">{ts.passkeys.required}</FormMessage>}
      {list.length === 0 && <p className="pb-fade text-sm text-muted-foreground">{ts.passkeys.empty}</p>}
      <Rows className="divide-y divide-border/60 rounded-lg border empty:hidden" aria-label={ts.passkeys.title}>
        {list.map((p) => (
          <li
            key={p.id}
            className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 ${CARD_EDGE}`}
            data-passkey={p.id}
          >
            <div className="min-w-0 flex-1 basis-48">
              <div className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 truncate text-sm font-medium">{p.name}</span>
                {p.synced && (
                  <Badge variant="secondary" title={ts.passkeys.syncedHelp}>
                    {ts.passkeys.synced}
                  </Badge>
                )}
              </div>
              <div className="text-xs break-words text-muted-foreground">
                {ts.passkeys.created(absoluteTime(p.created))} ·{' '}
                {p.lastUsed ? ts.passkeys.lastUsed(absoluteTime(p.lastUsed)) : ts.passkeys.neverUsed}
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={t.fmt.labeled(onButton(ts.passkeys.rename), p.name)}
                onClick={() => actions.rename(p)}
              >
                <Pencil aria-hidden="true" />
                {onButton(ts.passkeys.rename)}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={t.fmt.labeled(onButton(ts.passkeys.remove), p.name)}
                onClick={() => actions.remove(p)}
              >
                <Trash2 aria-hidden="true" />
                {onButton(ts.passkeys.remove)}
              </Button>
            </div>
          </li>
        ))}
      </Rows>
      <AddPasskey account={account} onAdded={onAdded} message={actions.error} />
      {actions.dialogs}
    </SettingsSection>
  )
}

// The passkeys of the cached account are replaced by the server's list after a change.
// The organizations a delete of the passkey leaves without a usable emergency account: the person is the only ready one
// of each, and this is their last passkey that presents. undefined when none.
function lastEmergencyOf(account: AccountInfo, p: Passkey): string | undefined {
  const orgs = account.lastEmergency ?? []
  const presenting = (account.passkeys ?? []).filter((x) => x.presents !== false)
  if (orgs.length === 0 || p.presents === false || presenting.length > 1) return undefined
  return orgs.map((o) => o.name).join(', ')
}

function useSetPasskeys() {
  const qc = useQueryClient()
  return (passkeys: Passkey[]) => qc.setQueryData<AccountInfo>(keys.account, (prev) => prev && { ...prev, passkeys })
}

// Renaming and deleting a passkey: the two dialogs, and `rename` / `remove` to open them for one. `error` is the
// refusal of a delete (the only way in), for the caller to show.
export function usePasskeyActions(account: AccountInfo): {
  // `from` is what gets focus back when the dialog closes.
  rename: (p: Passkey, from?: HTMLElement | null) => void
  remove: (p: Passkey) => void
  error: string
  dialogs: ReactNode
} {
  const qc = useQueryClient()
  const setList = useSetPasskeys()
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState<Passkey | null>(null)
  const [removing, setRemoving] = useState<Passkey | null>(null)
  const list = account.passkeys ?? []
  const opener = useRef<HTMLElement | null>(null)

  const confirmRemove = async () => {
    if (!removing) return
    const target = removing
    try {
      await api.removePasskey(target.id)
      setList(list.filter((p) => p.id !== target.id))
      toast.success(ts.passkeys.removed)
      // Someone who must have a passkey is held at the next sign-in, not now.
      void qc.invalidateQueries({ queryKey: keys.session })
      void qc.invalidateQueries({ queryKey: keys.account })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'conflict') setError(ts.passkeys.onlyWay)
      else toast.error(err instanceof ApiError ? err.message : t.auth.failed)
    }
    setRemoving(null)
  }

  return {
    rename: (p, from) => {
      opener.current = from ?? null
      setRenaming(p)
    },
    remove: (p) => {
      setError('')
      setRemoving(p)
    },
    error,
    dialogs: (
      <>
        <RenameDialog
          passkey={renaming}
          finalFocus={opener}
          onClose={() => setRenaming(null)}
          onSaved={(p) => {
            setList(list.map((x) => (x.id === p.id ? p : x)))
            void qc.invalidateQueries({ queryKey: keys.account })
          }}
        />
        <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{ts.passkeys.removeTitle}</AlertDialogTitle>
              <AlertDialogDescription>{removing ? ts.passkeys.removeHelp(removing.name) : ''}</AlertDialogDescription>
            </AlertDialogHeader>
            {removing && lastEmergencyOf(account, removing) && (
              <p data-slot="last-emergency" className="text-sm font-medium break-words text-destructive">
                {ts.passkeys.lastEmergency(lastEmergencyOf(account, removing)!)}
              </p>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel>{ts.passkeys.cancel}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => void confirmRemove()}>
                {ts.passkeys.removeConfirm}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    ),
  }
}

// The button that adds a passkey. Everything after it is in a dialog: the name, the browser's own prompt, and
// what can go wrong. `message` is another refusal the caller has (shown under the button).
// Adding a passkey, whatever asks for it: `start` checks the person and then opens the dialog. `cannot` says why there can be
// none here.
export function useAddPasskey(
  account: AccountInfo,
  { onAdded, finalFocus }: { onAdded?: () => void; finalFocus?: RefObject<HTMLElement | null> } = {},
) {
  const providers = useAuthProviders()
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  // On an organization's own host passkeys are the app host's: adding one goes there.
  const tenantHost = useTenantHost()
  const unavailable = !tenantHost && providers.data !== undefined && !providers.data.passkey
  const cannot = !canUsePasskeys()
    ? ts.passkeys.unsupportedInApp
    : unavailable && (account.passkeys ?? []).length === 0
      ? ts.passkeys.unavailable
      : ''

  const start = async () => {
    if (asking) return
    if (tenantHost) return goToAppForPasskey(tenantHost)
    setAsking(true)
    setError('')
    // The person verifies again before the dialog: the browser's prompt then follows a click in it.
    try {
      if (await keepMadeFor()(ensureFresh)) setOpen(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : ts.passkeys.failed)
    }
    setAsking(false)
  }
  return {
    cannot,
    asking,
    error,
    start,
    dialog: <AddPasskeyDialog open={open} onOpenChange={setOpen} onAdded={onAdded} finalFocus={finalFocus} />,
  }
}

function AddPasskey({ account, onAdded, message }: { account: AccountInfo; onAdded?: () => void; message: string }) {
  const { cannot, asking, error, start, dialog } = useAddPasskey(account, { onAdded })
  if (cannot)
    return (
      <>
        <p className="text-sm text-muted-foreground">{cannot}</p>
        <Reveal open={!!message}>
          <FormMessage>{message}</FormMessage>
        </Reveal>
      </>
    )
  return (
    <>
      <Button
        type="button"
        variant="outline"
        // Focus stays on it while the person is asked about, for the dialog to give it back to.
        focusableWhenDisabled
        className="self-start data-disabled:opacity-50"
        disabled={asking}
        onClick={(e) => {
          // Not every browser focuses a button that is clicked.
          e.currentTarget.focus()
          void start()
        }}
      >
        <Fingerprint aria-hidden="true" />
        {ts.passkeys.add}
      </Button>
      <Reveal open={!!(error || message)}>
        <FormMessage>{error || message}</FormMessage>
      </Reveal>
      {dialog}
    </>
  )
}

function AddPasskeyDialog({
  open,
  onOpenChange,
  onAdded,
  finalFocus,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdded?: () => void
  finalFocus?: RefObject<HTMLElement | null>
}) {
  const qc = useQueryClient()
  const setList = useSetPasskeys()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const prompt = useRef<AbortController | null>(null)

  // Closing takes the browser's prompt away too. What it already made is still finished.
  const change = (next: boolean) => {
    if (!next) prompt.current?.abort()
    onOpenChange(next)
  }

  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const asked = new AbortController()
    prompt.current = asked
    // The passkey is this person's, also when another signs in while the page asks.
    const madeFor = keepMadeFor()
    try {
      if (!(await madeFor(ensureFresh))) return setBusy(false)
      const { ceremony, options } = await madeFor(() =>
        api.passkeyRegisterBegin(name.trim() || ts.passkeys.defaultName),
      )
      const credential = await createCredential(options, asked.signal)
      const { passkeys } = await madeFor(() => api.passkeyRegisterFinish(ceremony, credential))
      setList(passkeys)
      setName('')
      onOpenChange(false)
      toast.success(ts.passkeys.added)
      // The first passkey lifts a hold: the session says so on its next read.
      void qc.invalidateQueries({ queryKey: keys.session })
      void qc.invalidateQueries({ queryKey: keys.account })
      onAdded?.()
    } catch (err) {
      if (!asked.signal.aborted) setError(addFailure(err))
    }
    setBusy(false)
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={change}
      finalFocus={finalFocus && (() => finalFocus.current ?? true)}
      title={ts.passkeys.add}
      description={ts.passkeys.help}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => change(false)}>
            {ts.passkeys.cancel}
          </Button>
          <Button type="submit" form="add-passkey-form" busy={busy && ts.passkeys.adding}>
            {ts.passkeys.proceed}
          </Button>
        </>
      }
    >
      <form id="add-passkey-form" className="flex flex-col gap-3 py-1" onSubmit={(e) => void add(e)}>
        <Field
          label={ts.passkeys.nameLabel}
          help={ts.passkeys.nameHelp}
          value={name}
          onChange={(e) => setName(e.target.value)}
          readOnly={busy}
          maxLength={64}
          placeholder={ts.passkeys.defaultName}
          autoComplete="off"
        />
        <div role="status">
          <Reveal open={busy}>
            <p className="text-sm text-muted-foreground">{ts.passkeys.confirmPrompt}</p>
          </Reveal>
        </div>
        <Reveal open={!!error}>
          <FormMessage>{error}</FormMessage>
        </Reveal>
      </form>
    </ResponsiveDialog>
  )
}

function addFailure(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'too_many_passkeys') return ts.passkeys.tooMany
    if (err.code === 'exists') return ts.passkeys.exists
    return err.message
  }
  const why = passkeyFailure(err)
  if (why === 'canceled') return ts.passkeys.canceled
  if (why !== 'unsupported') return ts.passkeys.failed
  return inShell() ? ts.passkeys.unsupportedInApp : ts.passkeys.unsupported
}

function RenameDialog({
  passkey,
  finalFocus,
  onClose,
  onSaved,
}: {
  passkey: Passkey | null
  finalFocus: RefObject<HTMLElement | null>
  onClose: () => void
  onSaved: (p: Passkey) => void
}) {
  return (
    <Dialog open={passkey !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent sheet finalFocus={() => finalFocus.current ?? true}>
        <DialogHeader>
          <DialogTitle>{ts.passkeys.renameTitle}</DialogTitle>
          <DialogDescription className="sr-only">{passkey?.name}</DialogDescription>
        </DialogHeader>
        {passkey && <RenameForm key={passkey.id} passkey={passkey} onClose={onClose} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  )
}

function RenameForm({
  passkey,
  onClose,
  onSaved,
}: {
  passkey: Passkey
  onClose: () => void
  onSaved: (p: Passkey) => void
}) {
  const [name, setName] = useState(passkey.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    setError('')
    try {
      onSaved(await api.renamePasskey(passkey.id, name.trim()))
      toast.success(ts.passkeys.renamed)
      onClose()
      return
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.auth.failed)
    }
    setBusy(false)
  }
  return (
    <>
      <DialogBody>
        <form id="rename-passkey-form" className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
          <Field
            label={ts.passkeys.nameLabel}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={64}
            autoComplete="off"
            required
          />
          <Reveal open={!!error}>
            <FormMessage>{error}</FormMessage>
          </Reveal>
        </form>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {ts.passkeys.cancel}
        </Button>
        <Button type="submit" form="rename-passkey-form" disabled={busy || !name.trim()}>
          {busy ? ts.passkeys.saving : ts.passkeys.save}
        </Button>
      </DialogFooter>
    </>
  )
}
