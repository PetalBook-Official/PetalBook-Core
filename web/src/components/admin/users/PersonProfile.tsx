import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { useSecuritySettings } from '@/api/admin'
import type { Role, User } from '@/api/types'
import { SettingsRow } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { ts } from '@/i18n/storage'
import { tp } from '@/i18n/people'
import { tsec } from '@/i18n/security'
import { tt } from '@/i18n/tenants'
import { isAdminAccount } from '@/lib/access'
import { OwnLimitsRows } from '../OwnLimits'
import { useAccountActs } from '../TenantScope'
import { BlockError, BlockPart } from '../settings/Changed'
import { SettingsDraft, useDraftBlock, useFormValues, useSettingsDraft } from '../settings/draft'
import { PersonCard, CardBody, CardRows } from './PersonCard'
import { tu } from '@/i18n/usage'
import { EditPersonDialog, isManaged } from './PersonEditDialogs'
import { EmailList } from '@/components/settings/EmailsSection'
import { tm } from '@/i18n/mail'
import { conflictMessage, type UserPatch } from './useUserChange'
import { VALUE_COLUMNS } from '@/lib/density'

const ROLES: Role[] = ['member', 'viewer', 'admin']
const part = (f: string) => `person:${f}`

// What an administrator may change about who a person is: the details with their edit action in the card's header, then
// the permissions and the limits as rows of settings. The page saves as one (the shared bar): a changed row is marked and
// counted, and Save sends one request for each changed field.
export function PersonProfile({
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
    <SettingsDraft className="grid min-w-0 gap-6" slot="person-profile">
      <ProfileCards u={u} busy={busy} send={send} site={site} />
    </SettingsDraft>
  )
}

function ProfileCards({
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
  const [editing, setEditing] = useState(false)
  const store = useSettingsDraft()?.store
  // Whoever may not change the account reads what the server tells them of it, with no control.
  const canEdit = useAccountActs().change
  const showSiteAdmin = isAdminAccount(u) && site && u.siteAdmin !== undefined
  const form = useFormValues<{ emailVerified: boolean; role: Role; siteAdmin: boolean; remoteExempt: boolean }>({
    emailVerified: u.emailVerified,
    role: u.role,
    siteAdmin: u.siteAdmin ?? false,
    remoteExempt: u.remoteExempt === true,
  })
  const v = form.values
  const fields = form.changed
  const { saving } = useDraftBlock(
    fields.map(part),
    () => {
      const sent = fields.map((f) => [f, { [f]: v[f] } as UserPatch] as const)
      return async () => {
        let ok = true
        // One request for each changed field, so that a refusal is said under the row it is about.
        for (const [f, patch] of sent) {
          store?.setMessage(part(f), null)
          try {
            await send(patch)
            form.drop([f])
          } catch (e) {
            store?.setMessage(part(f), { tone: 'error', text: conflictMessage(e, false) })
            ok = false
          }
        }
        return ok
      }
    },
    form.reset,
  )
  const off = busy || saving
  return (
    <div className="contents" data-slot="person-profile-cards">
      <PersonCard
        title={tc.person.profile.account}
        id="person-account"
        action={
          canEdit && (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" />
              {tp.profile.editProfile}
            </Button>
          )
        }
      >
        <dl
          className={`grid gap-x-4 gap-y-3 px-4 py-3 text-sm @xl:grid-cols-[8rem_1fr] ${VALUE_COLUMNS}`}
          data-slot="person-values"
        >
          <dt className="text-muted-foreground">{tp.profile.name}</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="break-words">{u.name}</span>
            {isManaged(u) && <Badge variant="secondary">{tp.admin.managed}</Badge>}
          </dd>
          <dt className="text-muted-foreground">{tp.profile.username}</dt>
          <dd className="min-w-0 break-words">{u.username}</dd>
          <dt className="text-muted-foreground">{tp.profile.email}</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="break-all">{u.email || tp.profile.noEmail}</span>
            {isManaged(u) && u.email && <Badge variant="secondary">{tp.admin.managed}</Badge>}
          </dd>
          {!canEdit && (
            <>
              <dt className="text-muted-foreground">{tc.person.profile.role}</dt>
              <dd className="min-w-0 break-words">{t.roles[u.role]}</dd>
              {u.email && (
                <>
                  <dt className="text-muted-foreground">{tsec.users.emailVerified}</dt>
                  <dd>{u.emailVerified ? tm.emails.verified : tm.emails.unverified}</dd>
                </>
              )}
            </>
          )}
        </dl>
        {u.emails && u.emails.length > 1 && (
          <CardBody>
            <div className="grid min-w-0 gap-2" data-slot="person-emails">
              <h4 className="text-sm font-medium">{tm.emails.title}</h4>
              <EmailList emails={u.emails} />
            </div>
          </CardBody>
        )}
        {canEdit && (
          <CardRows>
            <ToggleRow
              id="emailVerified"
              title={tsec.users.emailVerified}
              help={tsec.users.emailVerifiedHelp}
              changed={fields.includes('emailVerified')}
              checked={v.emailVerified}
              disabled={off || !u.email}
              label={tsec.users.emailVerified}
              onChange={(on) => form.set({ emailVerified: on })}
            />
          </CardRows>
        )}
      </PersonCard>
      {canEdit && (
        <PersonCard title={tc.person.profile.permissions} id="person-permissions">
          <CardRows>
            <BlockPart id={part('role')}>
              <SettingsRow
                title={tc.person.profile.role}
                help={tc.person.profile.roleHelp}
                controlId={`role-${u.id}`}
                changed={fields.includes('role')}
              >
                <div className="grid gap-1">
                  <NativeSelect
                    id={`role-${u.id}`}
                    className="h-10 w-full sm:w-44 lg:h-8"
                    aria-label={t.fmt.labeled(u.name, t.users.role)}
                    value={v.role}
                    disabled={off}
                    onChange={(e) => form.set({ role: e.target.value as Role })}
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {t.roles[r]}
                      </option>
                    ))}
                  </NativeSelect>
                  <BlockError id={part('role')} />
                </div>
              </SettingsRow>
            </BlockPart>
            {showSiteAdmin && (
              <ToggleRow
                id="siteAdmin"
                title={tt.siteAdminSwitch}
                help={tc.person.profile.siteAdminHelp}
                changed={fields.includes('siteAdmin')}
                checked={v.siteAdmin}
                disabled={off}
                label={tt.siteAdminFor(u.name)}
                onChange={(on) => form.set({ siteAdmin: on })}
              />
            )}
            {site && (
              <ToggleRow
                id="remoteExempt"
                title={ts.users.remoteExempt}
                help={ts.users.remoteExemptHelp}
                changed={fields.includes('remoteExempt')}
                checked={v.remoteExempt}
                disabled={off}
                label={t.fmt.labeled(ts.users.remoteExempt, u.name)}
                onChange={(on) => form.set({ remoteExempt: on })}
              />
            )}
          </CardRows>
        </PersonCard>
      )}
      {canEdit && u.quota && (
        <PersonCard title={tc.person.profile.limits} description={tu.own.help} id="person-limits">
          <OwnLimitsRows userId={u.id} own={u.quota} />
        </PersonCard>
      )}
      <EditPersonDialog u={u} open={editing} onOpenChange={setEditing} />
    </div>
  )
}

// A switch as a row of settings: the name and one line of help on the left, the control on the right, the refusal under it.
function ToggleRow({
  id,
  title,
  help,
  changed,
  checked,
  disabled,
  label,
  onChange,
}: {
  id: string
  title: string
  help: string
  changed: boolean
  checked: boolean
  disabled: boolean
  label: string
  onChange: (on: boolean) => void
}) {
  return (
    <BlockPart id={part(id)}>
      <SettingsRow inline title={title} help={help} changed={changed}>
        <div className="grid justify-items-end gap-1 pointer-fine:@max-xl:justify-items-start">
          <Switch checked={checked} disabled={disabled} aria-label={label} onCheckedChange={onChange} />
          <BlockError id={part(id)} />
        </div>
      </SettingsRow>
    </BlockPart>
  )
}

// The roles a passkey is required of: for them the switch is on and cannot be turned off here. The security settings are
// the server's: only a site administrator may read them.
export function useRequiredRoles(site: boolean): Role[] {
  return useSecuritySettings(site).data?.passkeys.requireRoles ?? []
}
