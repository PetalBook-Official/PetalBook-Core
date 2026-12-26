import { useEffect, useState } from 'react'
import { KeyRound, Mail, Trash2, Unlink } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { adminApi } from '@/api/admin'
import { keys, useAuthProviders } from '@/api/hooks'
import type { Passkey, Link, User } from '@/api/types'
import { FormMessage, FormNotice } from '@/components/auth/Field'
import { SettingsRow } from '@/components/settings/SettingsParts'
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
import { Switch } from '@/components/ui/switch'
import { Rows } from '@/components/ui/motion'
import { adminKindOf } from '@/lib/access'
import { absoluteTime } from '@/lib/time'
import { lang, t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tm } from '@/i18n/mail'
import { tp } from '@/i18n/people'
import { tsec } from '@/i18n/security'
import { TemporaryPasswordDialog } from './PersonEditDialogs'
import { useRequiredRoles } from './PersonProfile'
import { PersonCard, CardBody, CardRows } from './PersonCard'
import { BlockError, BlockPart } from '../settings/Changed'
import { SettingsDraft, useDraftBlock, useFormValues, useSettingsDraft } from '../settings/draft'
import { conflictMessage, type UserPatch } from './useUserChange'
import { useInScope } from '@/lib/scopedClient'
import { PanelSkeleton } from '@/components/skeletons'
import { CARD_EDGE } from '@/lib/density'

// How a person signs in and what an administrator can do when they cannot: the passkey requirement, the passkeys of
// someone who lost a device, a reset mail, and (for the site's administrators) the accounts they connected.
export function PersonSecurity({
  u,
  busy,
  send,
  site,
}: {
  u: User
  busy: boolean
  send: (patch: UserPatch) => Promise<unknown>
  site: boolean
}) {
  return (
    <SettingsDraft className="grid min-w-0 gap-6" slot="person-security">
      <SecurityCards u={u} busy={busy} send={send} site={site} />
    </SettingsDraft>
  )
}

const REQUIRED = 'person:passkeyRequired'

function SecurityCards({
  u,
  busy,
  send,
  site,
}: {
  u: User
  busy: boolean
  send: (patch: UserPatch) => Promise<unknown>
  site: boolean
}) {
  const qc = useQueryClient()
  const inScope = useInScope()
  const requireRoles = useRequiredRoles(site)
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState<Passkey | null>(null)
  const [deleting, setDeleting] = useState(false)
  const mailOn = useAuthProviders(true).data?.forgot === true
  const [sending, setSending] = useState(false)
  const [resetMsg, setResetMsg] = useState('')
  const [temporary, setTemporary] = useState(false)
  const store = useSettingsDraft()?.store
  const form = useFormValues<{ required: boolean }>({ required: u.passkeyRequired })
  const { saving } = useDraftBlock(
    form.changed.length > 0 ? [REQUIRED] : [],
    () => {
      const on = form.values.required
      return async () => {
        store?.setMessage(REQUIRED, null)
        try {
          await send({ passkeyRequired: on })
          form.reset()
          return true
        } catch (e) {
          store?.setMessage(REQUIRED, { tone: 'error', text: conflictMessage(e, false) })
          return false
        }
      }
    },
    form.reset,
  )

  const sendReset = async () => {
    setSending(true)
    setResetMsg('')
    try {
      await inScope(() => adminApi.sendPasswordReset(u.id, lang))
      setResetMsg(tm.users.sent(u.username))
    } catch (e) {
      setResetMsg(e instanceof ApiError ? (tm.users.errors[e.code] ?? e.message) : t.auth.failed)
    }
    setSending(false)
  }

  // The person's passkeys are read when the page opens, and not before.
  useEffect(() => {
    const ctl = new AbortController()
    inScope(() => adminApi.userPasskeys(u.id, ctl.signal), ctl.signal).then(
      (r) => setPasskeys(r.passkeys),
      (e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(tsec.users.loadPasskeysFailed)
      },
    )
    return () => ctl.abort()
  }, [u.id, inScope])

  const remove = async () => {
    if (!removing) return
    const target = removing
    setDeleting(true)
    try {
      await inScope(() => adminApi.deleteUserPasskey(u.id, target.id))
      setPasskeys((list) => list && list.filter((p) => p.id !== target.id))
      void qc.invalidateQueries({ queryKey: keys.users })
      toast.success(tsec.users.passkeyDeleted)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.auth.failed)
    }
    setDeleting(false)
    setRemoving(null)
  }

  const roleRequires = requireRoles.includes(u.role)
  return (
    <div className="contents" data-slot="person-security-cards">
      <PersonCard title={tsec.users.passkeys} id="person-passkeys">
        <CardRows>
          <BlockPart id={REQUIRED}>
            <SettingsRow
              inline
              title={tsec.users.passkeyRequired}
              help={tsec.users.passkeysHelp}
              changed={form.changed.length > 0}
            >
              <div className="grid justify-items-end gap-1 pointer-fine:@max-xl:justify-items-start">
                <Switch
                  checked={roleRequires || form.values.required}
                  disabled={busy || saving || roleRequires}
                  aria-label={tsec.users.passkeyRequiredFor(u.name)}
                  onCheckedChange={(on) => form.set({ required: on })}
                />
                {roleRequires && (
                  <span className="text-xs text-muted-foreground" data-slot="passkey-by-role">
                    {tsec.users.passkeyByRole}
                  </span>
                )}
                <BlockError id={REQUIRED} />
              </div>
            </SettingsRow>
          </BlockPart>
        </CardRows>
        {passkeys === null ? (
          error ? null : (
            <CardBody>
              <PanelSkeleton rows={1} />
            </CardBody>
          )
        ) : (
          <>
            {passkeys.length === 0 && (
              <CardBody>
                <p className="pb-fade text-sm text-muted-foreground">{tsec.users.noPasskeys}</p>
              </CardBody>
            )}
            <Rows className="divide-y divide-border/60 empty:hidden">
              {passkeys.map((p) => (
                <li
                  key={p.id}
                  className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 ${CARD_EDGE}`}
                  data-passkey={p.id}
                >
                  <div className="min-w-0 flex-1 basis-40">
                    <div className="truncate text-sm">{p.name}</div>
                    <div className="text-xs break-words text-muted-foreground">
                      {absoluteTime(p.created)}
                      {p.lastUsed ? ` · ${absoluteTime(p.lastUsed)}` : ''}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={tsec.users.deletePasskeyFor(p.name)}
                    onClick={() => setRemoving(p)}
                  >
                    <Trash2 aria-hidden="true" />
                    {tsec.users.deletePasskey}
                  </Button>
                </li>
              ))}
            </Rows>
          </>
        )}
        {error && (
          <CardBody>
            <FormNotice>{error}</FormNotice>
          </CardBody>
        )}
      </PersonCard>
      <PersonCard title={tp.admin.password} description={tp.admin.passwordHelp} id="person-password">
        <CardBody>
          <div className="flex flex-wrap items-center gap-2">
            {mailOn && u.email && u.emailVerified && (
              <Button
                type="button"
                variant="outline"
                busy={sending && tm.users.sending}
                onClick={() => void sendReset()}
              >
                <Mail aria-hidden="true" />
                {tm.users.sendReset}
              </Button>
            )}
            {(site || adminKindOf(u) !== 'site') && (
              <Button type="button" variant="outline" onClick={() => setTemporary(true)}>
                <KeyRound aria-hidden="true" />
                {tp.admin.setTemporary}
              </Button>
            )}
            {resetMsg && (
              <span role="status" className="pb-fade text-xs text-muted-foreground">
                {resetMsg}
              </span>
            )}
          </div>
          <TemporaryPasswordDialog u={u} open={temporary} onOpenChange={setTemporary} />
        </CardBody>
      </PersonCard>
      {site && <ConnectedAccounts u={u} />}
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tsec.users.deletePasskeyTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {removing ? tsec.users.deletePasskeyHelp(removing.name, u.name) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.settings.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              busy={deleting && tsec.users.deletePasskey}
              onClick={() => void remove()}
            >
              {tsec.users.deletePasskey}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function ConnectedAccounts({ u }: { u: User }) {
  const qc = useQueryClient()
  const inScope = useInScope()
  const list = useQuery({
    queryKey: [...keys.users, 'links', u.id],
    queryFn: ({ signal }) => adminApi.userLinks(u.id, signal),
  })
  const [removing, setRemoving] = useState<Link | null>(null)
  const [disconnecting, setDisconnecting] = useState(false)
  const [error, setError] = useState('')
  const remove = async () => {
    if (!removing) return
    const target = removing
    setError('')
    setDisconnecting(true)
    try {
      await inScope(() => adminApi.disconnectUserLink(u.id, target.id))
      void qc.invalidateQueries({ queryKey: keys.users })
      toast.success(tc.person.security.disconnected)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : tc.person.security.failed)
    }
    setDisconnecting(false)
    setRemoving(null)
  }
  const label = (i: Link) => [i.provider, i.label].filter(Boolean).join(' · ')
  return (
    <PersonCard
      title={tc.person.security.connected}
      id="person-connected"
      description={tc.person.security.connectedHelp}
    >
      {list.isPending ? (
        <CardBody>
          <PanelSkeleton rows={1} quiet />
        </CardBody>
      ) : list.isError ? (
        <CardBody>
          <FormMessage>{tc.person.security.failed}</FormMessage>
        </CardBody>
      ) : (
        <>
          {list.data.links.length === 0 && (
            <CardBody>
              <p className="pb-fade text-sm text-muted-foreground">{tc.person.security.noneConnected}</p>
            </CardBody>
          )}
          <Rows className="divide-y divide-border/60 empty:hidden" data-slot="links">
            {list.data.links.map((i) => (
              <li
                key={i.id}
                className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 ${CARD_EDGE}`}
                data-link={i.id}
              >
                <div className="min-w-0 flex-1 basis-40">
                  <div className="truncate text-sm">{label(i)}</div>
                  <div className="text-xs text-muted-foreground">{absoluteTime(i.created)}</div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  aria-label={tc.person.security.disconnectFor(label(i))}
                  onClick={() => setRemoving(i)}
                >
                  <Unlink aria-hidden="true" />
                  {tc.person.security.disconnect}
                </Button>
              </li>
            ))}
          </Rows>
        </>
      )}
      {error && (
        <CardBody>
          <FormNotice>{error}</FormNotice>
        </CardBody>
      )}
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tc.person.security.disconnectTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {removing ? tc.person.security.disconnectHelp(label(removing), u.name) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.settings.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              busy={disconnecting && tc.person.security.disconnect}
              onClick={() => void remove()}
            >
              {tc.person.security.disconnect}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PersonCard>
  )
}
