// Over the pages of a space the person is no member of and reads or edits because it is open to their organization, or
// because they have its link (docs/api.md, "Sharing: a space open to its organization", "A whole space by its link"),
// with the way to keep it in their list, or take it out.

import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { BookmarkMinus, BookmarkPlus } from 'lucide-react'
import { toast } from 'sonner'
import { useAddSpace } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { useTenant } from '@/components/layout/TenantProvider'
import { Button } from '@/components/ui/button'
import { failureText } from '@/lib/failure'
import { byLinkOnly } from '@/lib/permissions'
import { t } from '@/i18n'
import { tsh } from '@/i18n/sharing'
import { viewAsId } from '@/lib/viewAs'
import { LEVELS } from './general'

// Whether the organization is the only way the person is in the space.
export const viaOrganizationOnly = (s: SpaceInfo | undefined): boolean =>
  !!s?.viaOrganization && !s.directRole && !s.viaGroups

// Whether the person is in the space without standing in it: by the organization, or by its link.
export const viaSharingOnly = (s: SpaceInfo | undefined): boolean => viaOrganizationOnly(s) || byLinkOnly(s)

export function OpenSpaceNotice({ space }: { space: SpaceInfo }) {
  const { current, places } = useTenant()
  const org = places.find((p) => p.id === current)?.name ?? ''
  const toggle = useAddSpace()
  const linked = byLinkOnly(space)
  const access = (linked || space.openTo?.access === 'edit') && space.permissions.includes('write') ? 'edit' : 'read'
  // Said once, where they came in by the link: the people who manage its sharing see who opened it.
  const came = useLocation().state as { noted?: boolean } | null
  const noted = linked && came?.noted === true
  useEffect(() => {
    if (noted) toast.message(tsh.openedNote, { id: 'space-opened-noted' })
  }, [noted])
  const Icon = LEVELS[access].icon
  const add = !space.added
  // A view as a person changes nothing, and does not know the organization's name. A space that is in the list already
  // is taken out under "All spaces"; one added just now keeps the button, to take it back.
  const inView = viewAsId() !== null
  const offered = !inView && (add || toggle.variables !== undefined)
  const who = linked
    ? access === 'edit'
      ? tsh.byLinkEdit
      : tsh.byLinkRead
    : org === ''
      ? access === 'edit'
        ? tsh.editNameless
        : tsh.readNameless
      : tsh[access](org)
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
      data-ground="gray"
      className="flex min-w-0 items-center gap-x-3 border-b bg-muted/50 px-4 py-2 text-sm max-sm:py-1"
    >
      <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1 break-words max-sm:truncate" title={who}>
        <span className="font-medium">{who}</span>
        <span className="text-muted-foreground max-sm:hidden"> · {tsh.notMember}</span>
      </p>
      {offered && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          busy={toggle.isPending}
          focusableWhenDisabled
          title={add ? tsh.add : tsh.remove}
          onClick={run}
          // An icon alone on a phone, on one line with the words; touch-hit (of this size) gives it its 44 px.
          className="max-sm:w-9 max-sm:px-0"
        >
          <Mark key={String(add)} aria-hidden="true" className="pb-fade" />
          <span className="max-sm:sr-only">{add ? tsh.add : tsh.remove}</span>
        </Button>
      )}
    </div>
  )
}
