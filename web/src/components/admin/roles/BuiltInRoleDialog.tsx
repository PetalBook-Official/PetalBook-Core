import type { BuiltInOrgRole, BuiltInSpaceRole } from '@/api/types'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import { tr } from '@/i18n/roles'
import { PermissionAreas } from './PermissionAreas'

// A built-in role opened: what it is for, and the permissions it includes by area. Nothing here can be changed.
export function BuiltInRoleDialog({
  role,
  level,
  onClose,
}: {
  role: BuiltInOrgRole | BuiltInSpaceRole
  level: 'tenant' | 'space'
  onClose: () => void
}) {
  const description = (tr.builtInDesc[level] as Record<string, string>)[role.name]
  return (
    <ResponsiveDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t.roles[role.name]}
      footer={
        <Button type="button" variant="outline" className="h-10" onClick={onClose}>
          {tr.editor.close}
        </Button>
      }
    >
      <div className="grid min-w-0 grid-cols-1 gap-4 py-1" data-slot="builtin-role">
        <p className="text-sm text-muted-foreground">{description}</p>
        <div className="grid min-w-0 grid-cols-1 gap-2">
          <h3 className="text-sm font-medium">{tr.builtInPermissions}</h3>
          <PermissionAreas keys={role.keys} level={level} />
        </div>
      </div>
    </ResponsiveDialog>
  )
}
