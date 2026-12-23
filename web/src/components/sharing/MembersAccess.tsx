// Organization access among the members of a space: the same choice as in the Share dialog, its question in a dialog of
// its own. Nothing for a space that belongs to no organization.

import type { SpaceInfo } from '@/api/types'
import { useTenant } from '@/components/layout/TenantProvider'
import { SettingsSection } from '@/components/settings/SettingsParts'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { tsh } from '@/i18n/sharing'
import { AccessControl, question, useAccessControl } from './OrganizationAccess'

export function MembersAccess({ space }: { space: SpaceInfo }) {
  // Only in an organization: its section is there from the start, so the members below do not move when it is read.
  const { current, places } = useTenant()
  const inOrg = !space.personal && places.some((p) => p.id === current && !p.home)
  const control = useAccessControl(space, inOrg)
  const shared = control.query.data
  const org = shared?.organization?.name ?? ''
  const q = question(space.name, org, control.asking ?? 'read')
  const busy = control.sent !== null
  if (!inOrg || (shared && !shared.organization)) return null
  return (
    <>
      <SettingsSection title={tsh.access} id="organization-access-heading">
        <div className="max-w-md">
          <AccessControl control={control} />
        </div>
      </SettingsSection>
      <AlertDialog open={control.asking !== null} onOpenChange={(o) => !o && !busy && control.cancel()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{q.title}</AlertDialogTitle>
            <AlertDialogDescription>{q.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{tsh.cancel}</AlertDialogCancel>
            <Button type="button" busy={busy} onClick={control.confirm}>
              {q.confirm}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
