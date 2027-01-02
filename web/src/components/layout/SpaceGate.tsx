import { useEffect, useLayoutEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate, useParams } from 'react-router'
import { rememberSpace, useActiveSpace, useSession, useSpaces } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { LostAccess } from '@/components/sharing/lostAccess'
import { OpenSpaceNotice, viaSharingOnly } from '@/components/sharing/OpenSpaceNotice'
import { DeviceNotice } from '@/components/device/DeviceNotice'
import { ErrorState, PageFallback } from '@/components/common'
import { TagColorsScope } from '@/components/TagChip'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { inOpenView } from '@/lib/adminView'
import { addressSlug } from '@/lib/orgAddress'
import { viewAsId } from '@/lib/viewAs'
import { HOME_TENANT } from '@/lib/currentTenant'
import { byLinkOnly } from '@/lib/permissions'
import { noCopies } from '@/lib/sendOut'
import { NoCopies } from './NoCopies'
import { chunk } from '@/lib/chunk'
import { t } from '@/i18n'
import { SettingsNoticeBanner } from './SettingsNoticeBanner'
import { StorageNoticeBanner } from './StorageNoticeBanner'
import { TopBar } from './TopBar'
import { ReadOnlyBar } from './ReadOnlyBar'
import { SpaceDisabled } from './SpaceDisabled'
import { RestoreGate } from './RestoreGate'
import { AdminViewBanner, AdminViewGate } from './AdminView'
import { useTenant } from './TenantProvider'
import { useOtherTenantOfSpace } from './useSpaceTenant'
import { CloudOff } from 'lucide-react'
import { Notice } from '@/components/layout/Notice'
import { useIsMobile } from '@/hooks/use-mobile'

// A page shared on its own, for who does not have its space: it carries the editor, which the app's first load does not.
const SharedInApp = chunk(() => import('@/components/shared/SharedInApp'))

// Only a space the person can open: anything else is the same "not found",
// whether it does not exist or is someone else's. (An administrator can open
// any space; see useActiveSpace.) A space an administrator switched off is in
// the list, and says so instead of failing on every request.
// `bare` is a page with no app around it (the print view): it has no bar to show while it waits.
export function SpaceGate({ bare = false }: { bare?: boolean }) {
  const { space = '' } = useParams()
  const accounts = useSession().data?.mode === 'accounts'
  const spaces = useSpaces()
  const { spaces: all, resolving, failed } = useActiveSpace()
  const current = all.find((s) => s.id === space)
  const { pathname } = useLocation()
  const phone = useIsMobile()
  // A space open to the organization, or by its link, that is being looked at, kept: if its access goes while a page of it is open, the
  // page stays, with what was typed in it.
  const [held, setHeld] = useState<SpaceInfo | null>(null)
  if (viaSharingOnly(current) && current !== held) setHeld(current!)
  else if (current && !viaSharingOnly(current) && current.permissions.includes('read') && held?.id === space)
    setHeld(null)
  const kept = held?.id === space && /\/p\/[^/]+$/.test(pathname) ? held : null
  // Not known yet, or not to be known now (the question failed): neither open nor gone, and the page stays meanwhile.
  const unsure = !!kept && !current && (resolving || !!failed)
  // Gone, or left with an administrator's way alone, which reads nothing without a view.
  const lost = !!kept && !unsure && !current?.permissions.includes('read')
  // A space the current organization's list does not have may be one of another organization of the person's, or of
  // the personal home: the tab goes there (its verification step first, when it asks for one), and an address that
  // named another organization is written again for the place the space is in. Only then is it not found.
  const inList = spaces.data?.spaces.some((s) => s.id === space)
  const listed = inList ?? true
  const { adopt, current: tab, places } = useTenant()
  const other = useOtherTenantOfSpace(space, !spaces.isPending && !listed && !kept, tab, places)
  useEffect(() => {
    if (other.tenant) adopt(other.tenant)
  }, [other.tenant, adopt])
  // A space that is the person's by its link alone is no organization's they stand in: the tab goes to the personal
  // home, where such a space is listed once added, before another organization's name is seen over it.
  const linked = byLinkOnly(current)
  const inOrg = places.some((p) => p.id === tab && !p.home)
  useLayoutEffect(() => {
    if (linked && inOrg) adopt(HOME_TENANT)
  }, [linked, inOrg, adopt])
  // The space is in the organization the tab is in: its address says so (a plain link to it is written again, in
  // place, with the organization on it, so that a reload and back and forward keep it).
  const navigate = useNavigate()
  const { search, hash } = useLocation()
  const org = places.find((p) => p.id === tab)
  useEffect(() => {
    if (inList && org && !org.home && addressSlug() === null) navigate({ pathname, search, hash }, { replace: true })
  }, [inList, org, pathname, search, hash, navigate])
  useEffect(() => {
    if (current && !current.disabled) rememberSpace(space)
  }, [current, space])
  // Where it is, before anything of it (an administrator's own way to a space, a view, is asked after).
  // Every way out ends in the space, its organization's verification step, not found, or an error with a retry: the
  // move to the other place (adopt) is made at once, and a question about where the space is that failed says so.
  const unread = (failure: { message: string; error: unknown; retry: () => void }) => (
    <>
      {!bare && <TopBar />}
      <ErrorState place="page" error={failure.error} message={failure.message} onRetry={failure.retry} />
    </>
  )
  if (other.failed) return unread({ message: other.failed.message, error: other.failed, retry: other.retry })
  if (spaces.isPending || other.pending || other.tenant || (resolving && !current && !kept))
    return (
      <>
        {/* As the page will have it: a phone's home has no button of the drawer. */}
        {!bare && <TopBar drawer={!(phone && /\/s\/[^/]+\/?$/.test(pathname))} />}
        <PageFallback />
      </>
    )
  if (failed && !kept) return unread(failed)
  const shown = lost ? kept : (current ?? kept)
  // A page of a space the person does not have, or manages without reading it, may be shared with them on its own.
  const pageId = !bare && accounts && viewAsId() === null ? /\/p\/([^/]+)$/.exec(pathname)?.[1] : undefined
  if (!shown) {
    const missing = <NotFoundPage message={t.editor.spaceMissing} />
    return pageId ? <SharedInApp space={space} id={pageId} missing={missing} /> : missing
  }
  if (shown.disabled) return <SpaceDisabled space={shown} />
  // An administrator who is not a member manages the space but reads it only in an audited view. The settings are the
  // managing: they open without one.
  const outsider = shown.role === ''
  if (outsider && !shown.permissions.includes('read') && !pathname.endsWith('/settings')) {
    const gate = <AdminViewGate space={shown} />
    return pageId ? <SharedInApp space={space} id={pageId} missing={gate} /> : gate
  }
  // A new key per space: nothing of the old one stays mounted.
  return (
    <>
      {noCopies(shown) && <NoCopies />}
      {/* What the space says at the top of the window, one at a time (lib/notices). */}
      <AdminViewBanner key={`view:${space}`} space={shown} open={inOpenView(shown)} />
      {current && viaSharingOnly(current) && <OpenSpaceNotice key={`open:${space}`} space={current} open />}
      <Notice
        key={`unsure:${space}`}
        open={!!kept && !!failed}
        kind="unsure"
        tone="quiet"
        role="alert"
        slot="unsure-notice"
        icon={<CloudOff />}
        text={failed?.message}
        actions={failed ? [{ label: t.list.retry, onClick: failed.retry }] : []}
      />
      <ReadOnlyBar key={`readonly:${space}`} />
      {/* (Its button opens a guide of the app around the page.) */}
      {!bare && <StorageNoticeBanner key={`storage:${space}`} />}
      <DeviceNotice key={`device:${space}`} space={shown} />
      <SettingsNoticeBanner key={`notice:${space}`} />
      {/* The tags' colors once for every chip of the space's pages (a list of hundreds of them among them). */}
      <TagColorsScope key={`tags:${space}`}>
        {/* A space that is archived or being restored waits here for its restore (RestoreGate). */}
        <RestoreGate key={`restore:${space}`} space={shown}>
          <LostAccess value={lost}>
            <Outlet key={space} />
          </LostAccess>
        </RestoreGate>
      </TagColorsScope>
    </>
  )
}
