import { useEffect, useState } from 'react'
import { ApiError } from '@/api/client'
import { useAnnouncement, useCloseBar } from '@/api/announcements'
import { useBars } from '@/api/hooks'
import { ErrorState } from '@/components/common'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { Arrive } from '@/components/ui/motion'
import { tan } from '@/i18n/announcements'
import { absoluteTime } from '@/lib/time'
import { closeAnnouncement, useOpenAnnouncement } from './open'
import { NoticeText } from './NoticeText'

// One announcement's text, in a dialog (a sheet on a phone). Opening it marks it read; a critical one whose bar still
// runs has "Got it", which closes the bar too.
export function AnnouncementDialog() {
  const id = useOpenAnnouncement()
  // Signed out, or gone with the app: nothing is left asking to be opened.
  useEffect(() => closeAnnouncement, [])
  // The last one asked for stays drawn while the dialog leaves.
  const [last, setLast] = useState(id)
  if (id !== null && id !== last) setLast(id)
  const q = useAnnouncement(id)
  const bars = useBars()
  const close = useCloseBar()
  const a = q.data?.id === last ? q.data : undefined
  const gone = q.error instanceof ApiError && q.error.status === 404
  const gotIt = a?.level === 'critical' && bars.some((b) => b.id === a.id)
  return (
    <ResponsiveDialog
      open={id !== null}
      onOpenChange={(o) => !o && closeAnnouncement()}
      title={a?.title ?? tan.bar.region}
      description={a ? absoluteTime(a.at) : undefined}
      footer={
        gotIt ? (
          <Button
            type="button"
            data-slot="announcement-dialog-got-it"
            onClick={() => {
              close.mutate(a.id)
              closeAnnouncement()
            }}
          >
            {tan.dialog.gotIt}
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={closeAnnouncement}>
            {tan.dialog.close}
          </Button>
        )
      }
    >
      <div data-slot="announcement-text" className="py-1">
        {a ? (
          <NoticeText html={a.html} lang={a.lang} onNavigate={closeAnnouncement} />
        ) : gone ? (
          <p className="pb-fade text-sm text-muted-foreground">{tan.dialog.gone}</p>
        ) : q.isError ? (
          <ErrorState error={q.error} message={tan.dialog.failed} onRetry={() => void q.refetch()} />
        ) : (
          <Arrive waiting={<p className="text-sm text-muted-foreground">{tan.dialog.loading}</p>} />
        )}
      </div>
    </ResponsiveDialog>
  )
}
