import { useState, type ReactNode } from 'react'
import { Fingerprint, KeyRound, Pencil, Trash2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { keys, useAuthProviders } from '@/api/hooks'
import type { AccountInfo, AccountMethod, Passkey } from '@/api/types'
import { ProviderIcon } from '@/components/auth/ProviderIcon'
import { FormMessage } from '@/components/auth/Field'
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
import { absoluteTime, shortDate } from '@/lib/time'
import { toast } from 'sonner'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { usePasskeyActions } from './PasskeysSection'
import { useOpenBelow } from './useSettings'
import { SettingsBlock, SettingsLine, SettingsSection } from './SettingsParts'
import { Reveal, Rows } from '@/components/ui/motion'
import { AddButton } from '@/components/people/FormDialog'

// One row's action: a button of the row, once opened (an icon and its words).
interface Action {
  id: string
  label: string
  // What a screen reader hears for the item: the action and the method.
  aria: string
  icon: ReactNode
  // `from` is the button, for what the action opens to give focus back to.
  onClick: (from: HTMLElement | null) => void
  disabled?: boolean
  destructive?: boolean
}

// What one row says of a method, however it is laid out.
interface Row {
  key: string
  type: AccountMethod['type']
  // Passkeys only: the id the passkey tests and the page address the row by.
  passkey?: Passkey
  title: string
  // The identity's label, or what the password is.
  detail: string
  icon: ReactNode
  badge?: string
  badgeHelp?: string
  added: string
  addedLabel: (date: string) => string
  lastUsed: string | null
  // Why the row cannot be removed, when it cannot.
  note?: string
  actions: Action[]
}

// The account's one list of sign-in methods (docs/api.md, "GET /api/account"): the password, each linked sign-in
// and each passkey, one row each. A row pressed shows when it was added and last used and what can be done with it.
// One button at the heading adds one: it opens a page below this one with what can be added (AddSignInMethod).
export function SignInMethods({ account, onPassword }: { account: AccountInfo; onPassword: () => void }) {
  const qc = useQueryClient()
  const providers = useAuthProviders()
  const passkeyActions = usePasskeyActions(account)
  const [removing, setRemoving] = useState<AccountMethod | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const methods = account.methods ?? []
  const passkeys = new Map((account.passkeys ?? []).map((p) => [p.id, p]))
  const publicProviders = providers.data?.providers ?? []
  const add = useOpenBelow('security', 'add')

  const unlink = async () => {
    if (!removing?.id) return
    setBusy(true)
    try {
      await api.removeLink(removing.id)
      void qc.invalidateQueries({ queryKey: keys.account })
      void qc.invalidateQueries({ queryKey: keys.accountLinks })
      setRemoving(null)
    } catch (err) {
      setRemoving(null)
      // 409: it is the only way in.
      if (err instanceof ApiError && err.code === 'last_method') setError(t.settings.onlyWay)
      else toast.error(err instanceof ApiError ? err.message : t.auth.failed)
      void qc.invalidateQueries({ queryKey: keys.account })
    }
    setBusy(false)
  }

  const rows: Row[] = methods.map((m) => {
    if (m.type === 'password') {
      return {
        key: 'password',
        type: m.type,
        title: ts.methods.password,
        detail: '',
        icon: <KeyRound aria-hidden="true" className="size-4" />,
        added: m.added,
        addedLabel: ts.methods.changed,
        lastUsed: m.lastUsed,
        actions: [
          {
            id: 'password',
            label: t.settings.changePasswordMenu,
            aria: t.settings.changePasswordMenu,
            icon: <KeyRound aria-hidden="true" />,
            onClick: onPassword,
          },
        ],
      }
    }
    if (m.type === 'identity') {
      const icon = publicProviders.find((p) => p.slug === m.providerSlug)?.icon ?? ''
      const name = m.provider || ts.methods.identity
      return {
        key: `identity:${m.id}`,
        type: m.type,
        title: name,
        detail: m.label ?? '',
        icon: <ProviderIcon icon={icon} />,
        added: m.added,
        addedLabel: ts.methods.added,
        lastUsed: m.lastUsed,
        note: m.removable ? undefined : ts.methods.onlyWay,
        actions: [
          {
            id: 'remove',
            label: t.settings.remove,
            aria: t.fmt.labeled(t.settings.remove, m.label || name),
            icon: <Trash2 aria-hidden="true" />,
            onClick: () => {
              setError('')
              setRemoving(m)
            },
            disabled: !m.removable,
            destructive: true,
          },
        ],
      }
    }
    const name = m.name ?? ts.methods.passkey
    const passkey = m.id ? passkeys.get(m.id) : undefined
    return {
      key: `passkey:${m.id}`,
      type: m.type,
      passkey,
      title: name,
      detail: ts.methods.passkey,
      icon: <Fingerprint aria-hidden="true" className="size-4" />,
      badge: m.synced ? ts.passkeys.synced : undefined,
      badgeHelp: ts.passkeys.syncedHelp,
      added: m.added,
      addedLabel: ts.methods.added,
      lastUsed: m.lastUsed,
      note: m.removable ? undefined : ts.methods.onlyWay,
      actions: passkey
        ? [
            {
              id: 'rename',
              label: ts.passkeys.rename,
              aria: t.fmt.labeled(ts.passkeys.rename, name),
              icon: <Pencil aria-hidden="true" />,
              onClick: (from) => passkeyActions.rename(passkey, from),
            },
            {
              id: 'delete',
              label: ts.passkeys.remove,
              aria: t.fmt.labeled(ts.passkeys.remove, name),
              icon: <Trash2 aria-hidden="true" />,
              onClick: () => passkeyActions.remove(passkey),
              disabled: !m.removable,
              destructive: true,
            },
          ]
        : [],
    }
  })

  // What a row says without a press: which account it is, that it is a passkey, when the password was set.
  const value = (r: Row) => {
    if (r.type === 'password') return ts.methods.changed(shortDate(new Date(r.added)))
    if (r.type === 'identity') return ts.methods.added(shortDate(new Date(r.added)))
    return <span title={r.badge ? r.badgeHelp : undefined}>{r.badge ? `${r.detail} · ${r.badge}` : r.detail}</span>
  }

  return (
    <SettingsSection
      title={ts.methods.title}
      id="methods-heading"
      actions={
        <AddButton data-opens="add" onClick={add}>
          {ts.methods.addTitle}
        </AddButton>
      }
    >
      {account.user.passkeyRequired && <FormMessage tone="info">{ts.passkeys.required}</FormMessage>}
      <SettingsBlock>
        <Rows aria-label={ts.methods.title} data-slot="methods">
          {rows.map((r) => (
            <li key={r.key} data-method={r.key} data-passkey={r.passkey?.id}>
              <SettingsLine
                wide={r.type === 'password' ? 'value' : 'title'}
                title={
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 text-muted-foreground">{r.icon}</span>
                    <span className="min-w-0">
                      {r.title}
                      {/* An address is too long to stand beside its provider: under it, whole. */}
                      {r.type === 'identity' && r.detail && (
                        <span className="block font-normal break-all text-muted-foreground">{r.detail}</span>
                      )}
                    </span>
                  </span>
                }
                value={r.type === 'identity' && r.detail ? undefined : value(r)}
                panel={
                  <>
                    <div className="text-xs text-muted-foreground">
                      <p>{r.addedLabel(absoluteTime(r.added))}</p>
                      <p>{r.lastUsed ? ts.methods.lastUsed(absoluteTime(r.lastUsed)) : ts.methods.neverUsed}</p>
                      {r.note && <p className="mt-1">{r.note}</p>}
                    </div>
                    {r.actions.length > 0 && <RowActions row={r} />}
                  </>
                }
              />
            </li>
          ))}
        </Rows>
      </SettingsBlock>
      <Reveal open={!!(error || passkeyActions.error)}>
        <FormMessage>{error || passkeyActions.error}</FormMessage>
      </Reveal>
      {passkeyActions.dialogs}
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.settings.removeTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {removing ? t.settings.removeHelp(removing.label || removing.provider || '') : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.settings.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={() => void unlink()}>
              {t.settings.removeConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}

// A method's actions, under its opened row.
function RowActions({ row }: { row: Row }) {
  return (
    <div className="flex flex-wrap gap-2">
      {row.actions.map((a) => (
        <Button
          key={a.id}
          type="button"
          variant={a.destructive ? 'destructive' : 'outline'}
          disabled={a.disabled}
          aria-label={a.aria}
          data-action={a.id}
          onClick={(e) => {
            // Not every browser focuses a button that is clicked.
            e.currentTarget.focus()
            a.onClick(e.currentTarget)
          }}
        >
          {a.icon}
          {a.label}
        </Button>
      ))}
    </div>
  )
}
