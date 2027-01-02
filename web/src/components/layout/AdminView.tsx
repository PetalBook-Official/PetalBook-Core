import { adminPreload } from '@/lib/preload'
import { useNoConsole } from '@/api/admin'
import { Link } from 'react-router'
import { Eye, ShieldAlert } from 'lucide-react'
import { manageApi } from '@/api/manage'
import { useQueryClient } from '@tanstack/react-query'
import { keys, useSession } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { ViewForm } from '@/components/admin/manage/ViewForm'
import { Notice } from '@/components/layout/Notice'
import { TopBar } from '@/components/layout/TopBar'
import { openView } from '@/lib/adminView'
import { acrossSite } from '@/lib/access'
import { useFeature } from '@/lib/features'
import { isKnown, isOn } from '@/lib/known'
import { clockTime } from '@/lib/time'
import { adminPath } from '@/lib/urls'
import { tg } from '@/i18n/manage'

// Shown in place of a space an administrator manages without being a member of it: reading takes an audited view.
export function AdminViewGate({ space }: { space: SpaceInfo }) {
  // The view is the feature features.adminView (a site administrator is not bound by it): without it there is nothing to
  // open, and the page says so instead of showing a form the server would refuse.
  const user = useSession().data?.user
  const viewing = useFeature('features.adminView')
  // A view is opened from the administration's side: without it there is neither the form nor the way back there.
  const none = useNoConsole()
  // Until it is known the form is not offered: it would be shown and then taken away.
  const known = isKnown(viewing) || acrossSite(user)
  const allowed = isOn(viewing) || acrossSite(user)
  return (
    <>
      <TopBar>
        <h1 className="truncate text-sm font-medium">{space.name}</h1>
      </TopBar>
      <div className="mx-auto flex max-w-md flex-col gap-4 px-5 py-16" data-slot="admin-view-gate">
        <div className="flex flex-col items-center gap-2 text-center">
          <ShieldAlert aria-hidden="true" className="size-8 text-muted-foreground" strokeWidth={1.5} />
          <h2 className="text-base font-medium">{tg.view.gateTitle}</h2>
          <p className="text-sm text-muted-foreground">{!known ? '' : allowed ? tg.view.gateHelp : tg.view.gateOff}</p>
        </div>
        {!none && known && allowed && <ViewForm space={space.id} name={space.name} onStarted={() => undefined} />}
        {!none && (
          <Link
            to={adminPath('spaces')}
            {...adminPreload}
            className="text-center text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            {tg.view.back}
          </Link>
        )}
      </div>
    </>
  )
}

// While a view is open, on every page of the space: it is read only and it is recorded.
export function AdminViewBanner({ space, open }: { space: SpaceInfo; open: boolean }) {
  const qc = useQueryClient()
  const until = openView(space.view)?.until
  const end = async () => {
    try {
      await manageApi.endView(space.id)
    } finally {
      void qc.invalidateQueries({ queryKey: keys.viewedSpace(space.id) })
    }
  }
  return (
    <Notice
      open={open}
      kind="admin-view"
      tone="warning"
      slot="admin-view-banner"
      icon={<Eye />}
      text={
        <>
          {tg.view.banner}
          {until && <> · {tg.view.until(clockTime(new Date(until)))}</>}
        </>
      }
      actions={[{ label: tg.view.end, onClick: () => void end() }]}
    />
  )
}
