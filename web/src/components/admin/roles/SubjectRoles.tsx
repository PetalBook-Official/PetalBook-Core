import { useId, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useGrantRole, useRevokeRole, useSubjectRoles } from '@/api/roles'
import type { HeldRole, OrgMember } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { RowMenu } from '@/components/people/RowMenu'
import { AddButton, FormDialog } from '@/components/people/FormDialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Rows } from '@/components/ui/motion'
import { t } from '@/i18n'
import { tr } from '@/i18n/roles'
import { roleError, useRolesAccess } from './useRolesAccess'
import { CARD_EDGE } from '@/lib/density'

// The organization roles a person or a group holds directly, with a way to give one more and to take one back (only for
// whoever holds `tenant.roles.manage`: the others read them).
export function SubjectRoles({
  tenant,
  kind,
  id,
  name,
  canManage,
  headingId,
}: {
  headingId?: string
  tenant: string
  kind: 'user' | 'group'
  id: string
  name: string
  canManage: boolean
}) {
  const subject = useSubjectRoles(tenant, kind, id)
  const grant = useGrantRole(tenant)
  const revoke = useRevokeRole(tenant)
  const [adding, setAdding] = useState(false)
  const [choice, setChoice] = useState('')
  const [error, setError] = useState('')
  const [addError, setAddError] = useState('')
  const selectId = useId()
  if (subject.pending) return <SectionSkeleton />
  if (subject.error)
    return <ErrorState error={subject.failure} message={tr.subject.loadFailed} onRetry={subject.retry} />
  const all = (subject.list.data?.roles ?? []).filter((r) => r.scope === 'tenant')
  // What is held directly is taken back here; what a group gives is the group's to take back.
  const addable = all.filter((r) => !subject.roles.some((x) => x.id === r.id && x.direct))
  const limits = subject.list.data?.limits
  const give = async () => {
    const role = all.find((r) => r.id === choice)
    if (!role || grant.isPending) return
    setError('')
    setAddError('')
    try {
      await grant.mutateAsync({ id: role.id, kind, subject: id })
      toast.success(tr.subject.added(role.name))
      setChoice('')
      setAdding(false)
    } catch (e) {
      setAddError(roleError(e, 'addRole'))
    }
  }
  const take = async (role: HeldRole) => {
    setError('')
    try {
      await revoke.mutateAsync({ id: role.id, kind, subject: id })
      toast.success(tr.subject.removed(role.name))
    } catch (e) {
      setError(roleError(e, 'revoke'))
    }
  }
  return (
    <div
      className="grid min-w-0 grid-cols-1 gap-3"
      data-slot="subject-roles"
      data-subject={id}
      aria-label={tr.subject.openFor(name)}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <h3 id={headingId} className="min-w-0 text-sm font-semibold">
          {tr.subject.title}
        </h3>
        {canManage && (
          <AddButton
            data-add="role"
            disabled={addable.length === 0}
            onClick={() => {
              setAddError('')
              setAdding(true)
            }}
          >
            {tr.subject.add}
          </AddButton>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {kind === 'user' ? tr.subject.personHelp(name) : tr.subject.groupHelp}
      </p>
      {subject.roles.length === 0 && <p className="pb-fade text-sm text-muted-foreground">{tr.subject.none}</p>}
      <Rows className="divide-y divide-border/60 rounded-lg border empty:hidden">
        {subject.roles.map((r) => (
          <li
            key={r.id}
            data-role={r.id}
            className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 ${CARD_EDGE}`}
          >
            <div className="min-w-0 flex-1 basis-40">
              <div className="truncate text-sm font-medium" title={r.name}>
                {r.name}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {r.description || tr.keysCount(r.keys.length)}
              </div>
              {r.viaGroups.length > 0 && (
                <div
                  className="truncate text-xs text-muted-foreground"
                  data-via-groups
                  title={tr.subject.viaGroup(r.viaGroups.map((g) => g.name).join(', '))}
                >
                  {tr.subject.viaGroup(r.viaGroups.map((g) => g.name).join(', '))}
                </div>
              )}
            </div>
            {canManage && r.direct && (
              <RowMenu
                label={t.fmt.labeled(tr.subject.remove, r.name)}
                actions={[
                  {
                    label: tr.subject.remove,
                    icon: <Trash2 />,
                    destructive: true,
                    disabled: revoke.isPending,
                    onSelect: () => void take(r),
                  },
                ]}
              />
            )}
          </li>
        ))}
      </Rows>
      {canManage && addable.length === 0 && <p className="text-xs text-muted-foreground">{tr.subject.noneLeft}</p>}
      {canManage && (
        <FormDialog
          open={adding}
          onOpenChange={setAdding}
          title={tr.subject.addTitle(name)}
          description={kind === 'user' && limits ? tr.subject.limit(limits.perPerson) : undefined}
          cancel={tr.subject.cancel}
          submit={grant.isPending ? tr.subject.adding : tr.subject.confirm}
          busy={grant.isPending}
          disabled={!addable.some((r) => r.id === choice)}
          onSubmit={() => void give()}
          error={addError}
          slot="role-grant"
        >
          <div className="grid min-w-0 grid-cols-1 gap-1.5">
            <Label htmlFor={selectId}>{tr.subject.pick}</Label>
            <NativeSelect id={selectId} value={choice} onChange={(e) => setChoice(e.target.value)}>
              <option value="">{tr.subject.pick}</option>
              {addable.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        </FormDialog>
      )}
      <FormNotice>{error}</FormNotice>
    </div>
  )
}

// A member's roles, from the row of the members list (an organization's console has no page of a person: the account is
// theirs, and the organization manages the membership).
export function PersonRolesDialog({ member, onClose }: { member: OrgMember; onClose: () => void }) {
  const { tenant, canManage } = useRolesAccess()
  return (
    <ResponsiveDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tr.subject.openFor(member.name)}
      footer={
        <Button type="button" variant="outline" onClick={onClose}>
          {tr.subject.close}
        </Button>
      }
    >
      <div className="py-1">
        <SubjectRoles tenant={tenant} kind="user" id={member.userId} name={member.name} canManage={canManage} />
      </div>
    </ResponsiveDialog>
  )
}

// The roles section of a group's dialog.
export function GroupRoles({ id, name }: { id: string; name: string }) {
  const { tenant, available, canManage } = useRolesAccess()
  if (!available) return null
  return (
    <section className="grid min-w-0 grid-cols-1 gap-3" aria-labelledby={`group-roles-${id}`}>
      <SubjectRoles
        tenant={tenant}
        kind="group"
        id={id}
        name={name}
        canManage={canManage}
        headingId={`group-roles-${id}`}
      />
    </section>
  )
}
