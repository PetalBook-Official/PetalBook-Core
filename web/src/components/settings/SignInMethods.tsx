import { useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Fingerprint, KeyRound, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { keys, useAuthProviders } from '@/api/hooks'
import { useOutside } from '@/components/settings/useSettings'
import type { AccountInfo, AccountMethod, Passkey, PublicProvider } from '@/api/types'
import { ProviderIcon } from '@/components/auth/ProviderIcon'
import { FormMessage } from '@/components/auth/Field'
import { signInFailure } from '@/components/auth/signInFailure'
import { externalSignIn } from '@/lib/shell'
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
import { Spinner } from '@/components/common'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { absoluteTime } from '@/lib/time'
import { toast } from 'sonner'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { useAddPasskey, usePasskeyActions } from './PasskeysSection'
import { SettingsSection } from './SettingsParts'
import { CARD_EDGE } from '@/lib/density'
import { Reveal, Rows } from '@/components/ui/motion'
import { AddButton } from '@/components/people/FormDialog'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { ROW_FACE, ROW_ICON, ROW_LIST, ROW_LIST_OUT, ROW_ONE } from '@/lib/listRow'

// One row's action: an item of the row's menu (an icon and its words).
interface Action {
  id: string
  label: string
  // What a screen reader hears for the item: the action and the method.
  aria: string
  icon: ReactNode
  // `from` is the "…" button, for what the action opens to give focus back to (its item is gone by then).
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
// and each passkey, with when each was added and last used and what can be done with it. From 560px it is a table;
// under that each method is a card; either way its actions are in one "…" menu. One button at the heading adds one: its
// dialog has what can be added, a provider to link, a passkey, a password.
export function SignInMethods({ account, onPassword }: { account: AccountInfo; onPassword: () => void }) {
  const qc = useQueryClient()
  const providers = useAuthProviders()
  const outside = useOutside('security')
  const passkeyActions = usePasskeyActions(account)
  const [removing, setRemoving] = useState<AccountMethod | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const methods = account.methods ?? []
  const passkeys = new Map((account.passkeys ?? []).map((p) => [p.id, p]))
  const publicProviders = providers.data?.providers ?? []
  // A row of the dialog for each enabled provider the person has no linked sign-in at: one per provider.
  const linked = new Set(methods.filter((m) => m.type === 'identity').map((m) => m.providerSlug))
  const linkable = publicProviders.filter((p) => !linked.has(p.slug))

  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState('')
  const addButton = useRef<HTMLButtonElement>(null)
  const passkey = useAddPasskey(account, { finalFocus: addButton })
  // The one the person is on the way to.
  const [linking, setLinking] = useState('')
  const link = async (p: PublicProvider) => {
    setAddError('')
    try {
      const start = await api.startLink(p.slug, '/settings')
      if (!('link' in start)) return outside.leave(start.url)
      setLinking(p.slug)
      const answer = await externalSignIn({ provider: start.provider, link: start.link })
      if (answer.result === 'signedIn') {
        setAdding(false)
        void qc.invalidateQueries({ queryKey: keys.account })
        void qc.invalidateQueries({ queryKey: keys.accountLinks })
      } else if (answer.result === 'failed') setAddError(signInFailure(answer.code))
    } catch (err) {
      setAddError(err instanceof ApiError ? err.message : t.auth.failed)
    }
    setLinking('')
  }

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
        detail: ts.methods.passwordHelp,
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

  const lastUsed = (r: Row) => (r.lastUsed ? absoluteTime(r.lastUsed) : ts.methods.neverUsed)

  return (
    <SettingsSection
      title={ts.methods.title}
      id="methods-heading"
      description={ts.methods.help}
      actions={
        <AddButton
          ref={addButton}
          disabled={passkey.asking}
          onClick={() => {
            setAddError('')
            setAdding(true)
          }}
        >
          {ts.methods.addTitle}
        </AddButton>
      }
    >
      {account.user.passkeyRequired && <FormMessage tone="info">{ts.passkeys.required}</FormMessage>}
      {/* The layout follows the width of this box, not the window: the settings dialog is narrower than the window. In a box under 560px each method is a card of its own, its actions in a menu. */}
      <div className="@container/methods min-w-0">
        <Rows
          className="divide-y divide-border/60 rounded-lg border @min-[560px]/methods:hidden"
          aria-label={ts.methods.title}
          data-slot="methods-cards"
        >
          {rows.map((r) => (
            <li key={r.key} className={`flex items-start gap-2 px-3 py-2.5 ${CARD_EDGE}`} data-method={r.key}>
              <span className="mt-0.5 shrink-0 text-muted-foreground">{r.icon}</span>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-medium [overflow-wrap:anywhere]">{r.title}</span>
                  {r.badge && (
                    <Badge variant="secondary" title={r.badgeHelp}>
                      {r.badge}
                    </Badge>
                  )}
                </div>
                {r.detail && <div className="text-xs [overflow-wrap:anywhere] text-muted-foreground">{r.detail}</div>}
                <div className="text-xs text-muted-foreground">{r.addedLabel(absoluteTime(r.added))}</div>
                <div className="text-xs text-muted-foreground">
                  {r.lastUsed ? ts.methods.lastUsed(absoluteTime(r.lastUsed)) : ts.methods.neverUsed}
                </div>
                {r.note && <div className="mt-1 text-xs text-muted-foreground">{r.note}</div>}
              </div>
              {r.actions.length > 0 && <RowMenu row={r} />}
            </li>
          ))}
        </Rows>
        <div className="hidden overflow-hidden rounded-lg border @min-[560px]/methods:block" data-slot="methods-table">
          <table className="w-full table-fixed border-collapse text-sm">
            <caption className="sr-only">{ts.methods.title}</caption>
            <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  {ts.methods.columns.method}
                </th>
                <th scope="col" className="w-36 px-3 py-2 font-medium">
                  {ts.methods.columns.added}
                </th>
                <th scope="col" className="w-36 px-3 py-2 font-medium">
                  {ts.methods.columns.lastUsed}
                </th>
                <th scope="col" className="w-24 px-3 py-2 text-right font-medium">
                  <span className="sr-only">{ts.methods.columns.actions}</span>
                </th>
              </tr>
            </thead>
            <Rows as="tbody" className="divide-y divide-border/60">
              {rows.map((r) => (
                <tr key={r.key} data-method={r.key} data-passkey={r.passkey?.id}>
                  <td className="px-3 py-2.5 align-top">
                    <div className="flex min-w-0 items-start gap-2">
                      <span className="mt-0.5 shrink-0 text-muted-foreground">{r.icon}</span>
                      <div className="min-w-0">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium [overflow-wrap:anywhere]">{r.title}</span>
                          {r.badge && (
                            <Badge variant="secondary" title={r.badgeHelp}>
                              {r.badge}
                            </Badge>
                          )}
                        </div>
                        {r.detail && (
                          <div className="text-xs [overflow-wrap:anywhere] text-muted-foreground">{r.detail}</div>
                        )}
                        {r.note && <div className="mt-1 text-xs text-muted-foreground">{r.note}</div>}
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top text-xs text-muted-foreground">{absoluteTime(r.added)}</td>
                  <td className="px-3 py-2.5 align-top text-xs text-muted-foreground">{lastUsed(r)}</td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="flex justify-end">{r.actions.length > 0 && <RowMenu row={r} />}</div>
                  </td>
                </tr>
              ))}
            </Rows>
          </table>
        </div>
      </div>
      <Reveal open={!!(error || passkey.error || passkeyActions.error)}>
        <FormMessage>{error || passkey.error || passkeyActions.error}</FormMessage>
      </Reveal>
      <ResponsiveDialog
        open={adding}
        // While the person is with the provider, in the app's own sheet, the answer has a place to be said.
        busy={linking !== ''}
        onOpenChange={setAdding}
        finalFocus={() => addButton.current ?? true}
        title={ts.methods.addTitle}
      >
        <ul className={`${ROW_LIST} ${ROW_LIST_OUT} py-1`} data-slot="methods-add">
          {linkable.map((p) => (
            <AddRow
              key={`${p.kind}/${p.slug}`}
              icon={<ProviderIcon icon={p.icon} />}
              name={p.name}
              busy={linking === p.slug}
              disabled={linking !== ''}
              onClick={() => void link(p)}
            />
          ))}
          <AddRow
            icon={<Fingerprint aria-hidden="true" />}
            name={ts.methods.passkey}
            note={passkey.cannot}
            disabled={linking !== '' || !!passkey.cannot}
            onClick={() => {
              setAdding(false)
              void passkey.start()
            }}
          />
          {!account.hasPassword && (
            <AddRow
              icon={<KeyRound aria-hidden="true" />}
              name={ts.methods.password}
              note={t.settings.setHelp}
              disabled={linking !== ''}
              onClick={() => {
                setAdding(false)
                onPassword()
              }}
            />
          )}
        </ul>
        <Reveal open={!!addError}>
          <FormMessage>{addError}</FormMessage>
        </Reveal>
      </ResponsiveDialog>
      {passkey.dialog}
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

// One thing that can be added: the whole row is the button. The note says more of it, or why it cannot be.
function AddRow({
  icon,
  name,
  note,
  busy,
  disabled,
  onClick,
}: {
  icon: ReactNode
  name: string
  note?: string
  busy?: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        aria-busy={busy || undefined}
        className={`flex w-full items-center gap-2.5 px-2 py-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none ${busy ? '' : 'disabled:opacity-50'} ${ROW_ONE} ${ROW_FACE}`}
        onClick={onClick}
      >
        <span className={ROW_ICON}>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium [overflow-wrap:anywhere]">{name}</span>
          {note && <span className="block text-xs text-muted-foreground">{note}</span>}
        </span>
        {busy ? (
          <Spinner className="size-4 shrink-0" />
        ) : (
          <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
      </button>
    </li>
  )
}

// A method's actions, in the table and on the card alike: one "…" menu, the actions as its items (44 px to touch).
function RowMenu({ row }: { row: Row }) {
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            ref={trigger}
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={ts.methods.actionsFor(row.title)}
            className="shrink-0"
          />
        }
      >
        <MoreHorizontal aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-40">
        {row.actions.map((a) => (
          <DropdownMenuItem
            key={a.id}
            disabled={a.disabled}
            variant={a.destructive ? 'destructive' : undefined}
            aria-label={a.aria}
            onClick={() => a.onClick(trigger.current)}
          >
            {a.icon}
            {a.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
