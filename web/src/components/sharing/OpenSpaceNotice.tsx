// Over the pages of a space the person is no member of and reads or edits because it is open to their organization
// (docs/api.md, "Sharing: a space open to its organization"), with the way to keep it in their list, or take it out.

import { BookmarkMinus, BookmarkPlus } from 'lucide-react'
import { toast } from 'sonner'
import { useAddSpace } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { useTenant } from '@/components/layout/TenantProvider'
import { Button } from '@/components/ui/button'
import { failureText } from '@/lib/failure'
import { t } from '@/i18n'
import { tsh } from '@/i18n/sharing'
import { ACCESS_ICON } from './AccessSelect'

// Whether the organization is the only way the person is in the space.
export const viaOrganizationOnly = (s: SpaceInfo | undefined): boolean =>
  !!s?.viaOrganization && !s.directRole && !s.viaGroups

export function OpenSpaceNotice({ space }: { space: SpaceInfo }) {
  const { current, places } = useTenant()
  const org = places.find((p) => p.id === current)?.name ?? ''
  const toggle = useAddSpace()
  const access = space.openTo === 'edit' && space.permissions.includes('write') ? 'edit' : 'read'
  const Icon = ACCESS_ICON[access]
  const add = !space.added
  const Mark = add ? BookmarkPlus : BookmarkMinus
  const run = () =>
    toggle.mutate(
      { id: space.id, add },
      {
        onSuccess: () => void toast.success(add ? tsh.added(space.name) : tsh.removed(space.name)),
        onError: (e) => void toast.error(t.fmt.labeled(add ? tsh.addFailed : tsh.removeFailed, failureText(e))),
      },
    )
  return (
    <div
      data-slot="open-space-notice"
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b bg-muted/50 px-4 py-2 text-sm"
    >
      <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1 basis-40 break-words">
        <span className="font-medium">{tsh[access](org)}</span>
        <span className="text-muted-foreground max-sm:hidden"> · {tsh.notMember}</span>
      </p>
      <Button type="button" variant="outline" size="sm" busy={toggle.isPending} onClick={run}>
        <Mark key={String(add)} aria-hidden="true" className="pb-fade" />
        {add ? tsh.add : tsh.remove}
      </Button>
    </div>
  )
}
