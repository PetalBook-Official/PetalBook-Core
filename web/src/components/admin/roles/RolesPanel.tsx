import { useState } from 'react'
import { ChevronRight, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { useRoleList } from '@/api/roles'
import type { BuiltInOrgRole, BuiltInSpaceRole, CustomRole, RoleLevel, RoleList } from '@/api/types'
import { ErrorState } from '@/components/common'
import { RolesSkeleton } from '@/components/skeletons'
import { RowMenu } from '@/components/people/RowMenu'
import { SettingsNote } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { Rows } from '@/components/ui/motion'
import { t } from '@/i18n'
import { tr } from '@/i18n/roles'
import { onButton } from '@/i18n/menuWords'
import { AdminTabs } from '../AdminTabs'
import { BuiltInRoleDialog } from './BuiltInRoleDialog'
import { DeleteRoleDialog } from './DeleteRoleDialog'
import { RoleEditor, type EditorTab, type EditorTarget } from './RoleEditor'
import { useRolesAccess } from './useRolesAccess'
import { CARD_EDGE } from '@/lib/density'

// The organization's roles, in plain words: one sentence on what roles are for, then two tabs for the two levels (the
// organization's own roles, and the roles chosen for a member or a group of a space; the tab is in the address, as
// `?tab=space`). Each tab lists the built-in roles first, each with what it is for and opening to its permissions by
// area, then the custom ones with how many hold them. Opening a custom one shows it, its holders and, for an
// administrator, the editor.
type Tab = 'org' | 'space'

export function RolesPanel() {
  const { tenant, available, pending, canManage } = useRolesAccess()
  const list = useRoleList(tenant, available)
  const [params] = useSearchParams()
  const [opened, setOpened] = useState<{ target: EditorTarget; tab: EditorTab } | null>(null)
  const [deleting, setDeleting] = useState<CustomRole | null>(null)
  const [builtIn, setBuiltIn] = useState<{ role: BuiltInOrgRole | BuiltInSpaceRole; level: RoleLevel } | null>(null)

  // Whether roles are on is still being asked: the page is not "off" until the answer says so.
  if (pending) return <RolesSkeleton />
  if (!available) return <SettingsNote>{tr.offHelp}</SettingsNote>
  if (list.isPending) return <RolesSkeleton />
  if (list.isError)
    return (
      <ErrorState
        error={list.error}
        message={t.fmt.labeled(tr.loadFailed, list.error.message)}
        onRetry={() => void list.refetch()}
      />
    )
  const data = list.data
  const tab: Tab = params.get('tab') === 'space' ? 'space' : 'org'
  const level: RoleLevel = tab === 'space' ? 'space' : 'tenant'
  return (
    <div className="min-w-0 space-y-6" data-slot="roles-page">
      <p className="max-w-prose text-sm text-muted-foreground">{tr.intro}</p>
      {!canManage && <SettingsNote>{tr.readOnlyNote}</SettingsNote>}
      <AdminTabs
        label={tr.tabsLabel}
        active={tab}
        tabs={[
          { key: 'org', label: tr.tabs.org, to: '?tab=org' },
          { key: 'space', label: tr.tabs.space, to: '?tab=space' },
        ]}
      />
      <Level
        level={level}
        data={data}
        canManage={canManage}
        onOpen={(r, t = 'role') => setOpened({ target: { mode: 'edit', role: r }, tab: t })}
        onOpenBuiltIn={(role) => setBuiltIn({ role, level })}
        onCreate={() => setOpened({ target: { mode: 'create', level }, tab: 'role' })}
        onDelete={setDeleting}
      />
      {opened && (
        <RoleEditor
          tenant={tenant}
          target={opened.target}
          limits={data.limits}
          initialTab={opened.tab}
          onClose={() => setOpened(null)}
        />
      )}
      {builtIn && <BuiltInRoleDialog role={builtIn.role} level={builtIn.level} onClose={() => setBuiltIn(null)} />}
      {deleting && <DeleteRoleDialog tenant={tenant} role={deleting} onClose={() => setDeleting(null)} />}
    </div>
  )
}

function Level({
  level,
  data,
  canManage,
  onOpen,
  onOpenBuiltIn,
  onCreate,
  onDelete,
}: {
  level: RoleLevel
  data: RoleList
  canManage: boolean
  onOpen: (r: CustomRole, tab?: EditorTab) => void
  onOpenBuiltIn: (r: BuiltInOrgRole | BuiltInSpaceRole) => void
  onCreate: () => void
  onDelete: (r: CustomRole) => void
}) {
  const org = level === 'tenant'
  const roles = data.roles.filter((r) => r.scope === level)
  const id = `roles-${level}`
  const builtIn: (BuiltInOrgRole | BuiltInSpaceRole)[] = org ? data.builtIn : data.spaceBuiltIn
  return (
    <div data-slot={id} className="grid min-w-0 grid-cols-1 gap-6">
      <p className="max-w-prose text-sm">{org ? tr.tabHelp.tenant : tr.tabHelp.space}</p>
      <section className="grid grid-cols-1 gap-2" aria-labelledby={`${id}-builtin-heading`}>
        <h3 className="text-sm font-medium" id={`${id}-builtin-heading`}>
          {tr.builtInHeading}
        </h3>
        <ul className="divide-y divide-border/60 rounded-lg border" data-slot={`${id}-builtin`}>
          {builtIn.map((r) => (
            <li key={r.name} className="min-w-0" data-builtin={r.name}>
              <button
                type="button"
                className={`flex min-h-11 w-full min-w-0 items-center gap-3 px-3 py-2 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/50 ${CARD_EDGE}`}
                onClick={() => onOpenBuiltIn(r)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{t.roles[r.name]}</span>
                  <span className="block break-words text-xs text-muted-foreground">
                    {(tr.builtInDesc[level] as Record<string, string>)[r.name]}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">{tr.builtInHelp}</p>
      </section>
      <section className="grid grid-cols-1 gap-2" aria-labelledby={`${id}-custom-heading`}>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium" id={`${id}-custom-heading`}>
            {tr.customHeading} <span className="tabular-nums text-muted-foreground">({roles.length})</span>
          </h3>
          {canManage && (
            <Button type="button" onClick={onCreate} data-slot={`${id}-create`}>
              <Plus aria-hidden="true" />
              {tr.create}
            </Button>
          )}
        </div>
        {roles.length === 0 && (
          <p
            className={`pb-fade rounded-lg border border-dashed p-4 text-sm text-muted-foreground ${CARD_EDGE}`}
            data-slot={`${id}-none`}
          >
            {org ? tr.noneExample.tenant : tr.noneExample.space}
          </p>
        )}
        <Rows className="divide-y divide-border/60 rounded-lg border empty:hidden" data-slot={`${id}-custom`}>
          {roles.map((r) => (
            <li
              key={r.id}
              data-role={r.id}
              className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 ${CARD_EDGE}`}
            >
              <div className="min-w-0 flex-1 basis-48">
                <div className="truncate text-sm font-medium" title={r.name}>
                  {r.name}
                </div>
                {r.description && <div className="truncate text-xs text-muted-foreground">{r.description}</div>}
                <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                  <span>{tr.keysCount(r.keys.length)}</span>
                  <span data-slot="role-holders">
                    {org ? tr.heldBy(r.people, r.groups) : tr.spaceHolders(r.people, r.groups, r.spaces ?? 0)}
                  </span>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                className="shrink-0"
                aria-label={t.fmt.labeled(canManage ? onButton(tr.edit) : tr.open, r.name)}
                onClick={() => onOpen(r)}
              >
                {canManage ? onButton(tr.edit) : tr.open}
              </Button>
              {canManage && (
                <RowMenu
                  label={t.fmt.labeled(tr.more, r.name)}
                  actions={[
                    { label: tr.edit, icon: <Pencil />, onSelect: () => onOpen(r) },
                    // The holders of an organization role; a space role's are the members and groups of spaces.
                    ...(org
                      ? [{ label: tr.holders.menu, icon: <Users />, onSelect: () => onOpen(r, 'holders' as const) }]
                      : []),
                    {
                      label: tr.delete,
                      icon: <Trash2 />,
                      destructive: true,
                      separated: true,
                      onSelect: () => onDelete(r),
                    },
                  ]}
                />
              )}
            </li>
          ))}
        </Rows>
        {roles.length > 0 && <p className="text-xs text-muted-foreground">{tr.limit(data.limits.roles)}</p>}
      </section>
    </div>
  )
}
