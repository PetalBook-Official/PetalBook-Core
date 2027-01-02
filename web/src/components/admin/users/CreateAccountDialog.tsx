import { useRef, useState, type FormEvent } from 'react'
import { focusStep } from '@/lib/focusStep'
import { CopyButton } from '@/components/ui/copy-button'
import { Mail, UserPlus } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/api/client'
import { adminApi, useTenants } from '@/api/admin'
import { keys, useSession } from '@/api/hooks'
import type { CreatedAccount, Role } from '@/api/types'
import { Field, FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { can, isAdminAccount } from '@/lib/access'
import { AddMembersDialog } from './InvitesPanel'
import { useInScope } from '@/lib/scopedClient'
import { tc } from '@/i18n/console'
import { Checkbox } from '@/components/ui/checkbox'
import { Reveal, Steps } from '@/components/ui/motion'
import { CARD_EDGE } from '@/lib/density'
import { usePrivate } from '@/lib/privateEntry'

const LINK_DAYS = 7

// An administrator makes an account by hand (docs/api.md, "Creating an account"), which is the way in when the
// registration mode is closed. The administrator never learns a password: the answer carries a one-time link that sets it,
// shown here once. Across the site the tenant is chosen; an organization's members list names its own.
export function CreateAccountDialog({
  across,
  organization,
  onClose,
}: {
  across: boolean
  organization?: string
  onClose: () => void
}) {
  const qc = useQueryClient()
  const inScope = useInScope()
  const tenants = useTenants(across, true)
  const [username, setUsername] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('member')
  const grantAdmin = isAdminAccount({ role })
  const [tenant, setTenant] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // The address is not one an organization's administrator may give: the person is invited instead.
  const [needsInvite, setNeedsInvite] = useState(false)
  const [inviting, setInviting] = useState(false)
  const me = useSession().data?.user
  const canInvite = can(me, 'tenant.invites.manage')
  const [made, setMade] = useState<CreatedAccount | null>(null)
  const list = tenants.data ?? []
  // The default tenant is the first, and is where the person lands until another is picked.
  const chosen = tenant || list.find((x) => x.default)?.id || ''
  // An administrator of the default tenant, made across the site, may be one of the whole server: the server asks
  // for the choice to be made, true or false (never a default taken for the person).
  const asksSiteAdmin = across && grantAdmin && list.find((x) => x.id === chosen)?.default === true
  const [wholeServer, setWholeServer] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    setNeedsInvite(false)
    try {
      const res = await inScope(() =>
        adminApi.createAccount({
          username: username.trim() || undefined,
          name: name.trim() || undefined,
          email: email.trim() || undefined,
          role,
          tenant: across ? chosen || undefined : organization,
          siteAdmin: asksSiteAdmin ? wholeServer : undefined,
        }),
      )
      setMade(res)
      void qc.invalidateQueries({ queryKey: keys.users })
    } catch (err) {
      setNeedsInvite(err instanceof ApiError && err.code === 'address_needs_invite')
      setError(err instanceof ApiError ? err.message : tc.users.createDialog.failed)
    } finally {
      setBusy(false)
    }
  }

  const d = tc.users.createDialog
  // The invitation dialog takes this one's place, with the address that was typed.
  if (inviting) return <AddMembersDialog open address={email.trim()} onOpenChange={(open) => !open && onClose()} />
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent sheet className="sm:max-w-md" data-slot="create-account-dialog">
        <Steps step={made ? 'made' : 'form'} depth={made ? 1 : 0} className="flex min-w-0 flex-col gap-4">
          {made ? (
            <Made key="made" made={made} onClose={onClose} />
          ) : (
            <form onSubmit={(e) => void submit(e)} className="grid min-w-0 gap-4" noValidate>
              <DialogHeader>
                <DialogTitle>{d.title}</DialogTitle>
                <DialogDescription>{d.help}</DialogDescription>
              </DialogHeader>
              <Field label={d.name} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
              <Field
                label={d.email}
                type="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="off"
              />
              <Field
                label={d.username}
                help={d.usernameHelp}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={32}
              />
              <div className="grid items-start grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="create-account-role">{d.role}</Label>
                  <NativeSelect id="create-account-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                    <option value="member">{tc.users.roleMember}</option>
                    <option value="viewer">{tc.users.roleViewer}</option>
                    <option value="admin">{tc.users.roleAdmin}</option>
                  </NativeSelect>
                </div>
                {across && (
                  <div className="grid gap-1.5">
                    <Label htmlFor="create-account-tenant">{d.tenant}</Label>
                    <NativeSelect
                      id="create-account-tenant"
                      value={chosen}
                      onChange={(e) => setTenant(e.target.value)}
                      disabled={tenants.isPending}
                    >
                      {list.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.default ? d.tenantDefault(x.name) : x.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                )}
              </div>
              <Reveal open={!!asksSiteAdmin}>
                {asksSiteAdmin && (
                  <div className="grid gap-1.5" data-slot="site-admin-choice">
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox checked={wholeServer} onChange={(e) => setWholeServer(e.target.checked)} />
                      {d.siteAdminLabel}
                    </label>
                    <Reveal open={!!wholeServer}>
                      {wholeServer && (
                        <p
                          role="status"
                          data-slot="site-admin-warning"
                          className={`rounded-md border border-brand/40 bg-brand/5 px-3 py-2 text-sm ${CARD_EDGE}`}
                        >
                          {d.siteAdminWarning}
                        </p>
                      )}
                    </Reveal>
                  </div>
                )}
              </Reveal>
              <FormNotice>{error}</FormNotice>
              <Reveal open={needsInvite && canInvite}>
                <Button type="button" variant="outline" className="w-full" onClick={() => setInviting(true)}>
                  <Mail aria-hidden="true" />
                  {d.invite}
                </Button>
              </Reveal>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={onClose}>
                  {d.cancel}
                </Button>
                <Button type="submit" busy={busy && d.creating}>
                  <UserPlus aria-hidden="true" />
                  {d.submit}
                </Button>
              </DialogFooter>
            </form>
          )}
        </Steps>
      </DialogContent>
    </Dialog>
  )
}

// What came of it: the link to hand over (shown only now) and whether it was mailed too.
function Made({ made, onClose }: { made: CreatedAccount; onClose: () => void }) {
  usePrivate(!!made.link)
  const d = tc.users.createDialog
  const input = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const copy = async () => {
    setFailed(false)
    try {
      await navigator.clipboard.writeText(made.link ?? '')
      setCopied(true)
    } catch {
      // No clipboard permission: select it so Ctrl+C works.
      input.current?.select()
      setFailed(true)
    }
  }
  const mail = made.mail === 'sent' ? d.mailSent(made.user.email) : made.mail === 'limited' ? d.mailLimited : d.mailNone
  return (
    <div data-step="made" tabIndex={-1} ref={focusStep} className="grid min-w-0 gap-4 outline-none">
      <DialogHeader>
        <DialogTitle>{d.title}</DialogTitle>
        <DialogDescription>{d.created(made.user.name || made.user.username)}</DialogDescription>
      </DialogHeader>
      {made.link ? (
        <div
          className={`grid gap-2 rounded-lg border border-brand/40 bg-brand/5 p-3 ${CARD_EDGE}`}
          role="group"
          aria-labelledby="created-link-title"
        >
          <h3 id="created-link-title" className="text-sm font-medium">
            {d.linkTitle}
          </h3>
          <p className="text-xs text-muted-foreground">{d.linkHelp(LINK_DAYS)}</p>
          <div className="flex flex-wrap gap-2">
            <Input
              ref={input}
              className="min-w-0 flex-1 basis-48 font-mono text-xs"
              readOnly
              value={made.link}
              data-secret=""
              aria-label={d.linkTitle}
              onFocus={(e) => e.currentTarget.select()}
            />
            <CopyButton copied={copied} words={d} onClick={() => void copy()} />
          </div>
          <span role="status" className="text-xs text-destructive">
            {failed ? d.copyFailed : ''}
          </span>
          <p className="text-xs text-muted-foreground" data-slot="created-mail">
            {mail}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground" data-slot="created-sso">
          {d.sso}
        </p>
      )}
      <DialogFooter>
        <Button type="button" onClick={onClose}>
          {d.done}
        </Button>
      </DialogFooter>
    </div>
  )
}
