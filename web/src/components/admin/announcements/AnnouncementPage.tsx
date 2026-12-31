// One announcement, on a page of its own: a draft is written there, a sent one is read and can be withdrawn.
import { Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { useAdminAnnouncement } from '@/api/announcements'
import { ApiError } from '@/api/client'
import { ErrorState } from '@/components/common'
import { AdminContentSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { tan } from '@/i18n/announcements'
import { useAdminPaths } from '../TenantScope'
import { DraftEditor } from './DraftEditor'
import { SentAnnouncement } from './SentAnnouncement'

export function AnnouncementPage({ id }: { id: string }) {
  const { path } = useAdminPaths()
  const q = useAdminAnnouncement(id)
  const back = (to: string) => (
    <Button
      variant="ghost"
      size="icon"
      render={<Link to={to} />}
      aria-label={tan.editor.back}
      title={tan.editor.back}
      className="-ml-2 shrink-0"
    >
      <ArrowLeft aria-hidden="true" />
    </Button>
  )
  const list = path('announcements')
  if (q.data)
    return (
      <div className="min-w-0" data-slot="announcement-page">
        {q.data.state === 'draft' ? (
          <DraftEditor key={q.data.id} loaded={q.data} back={back(`${list}?state=draft`)} />
        ) : (
          <SentAnnouncement a={q.data} back={back(list)} />
        )}
      </div>
    )
  return (
    <div className="flex min-w-0 flex-col gap-5" data-slot="announcement-page">
      <div className="flex min-h-9 items-center">{back(list)}</div>
      {q.isPending ? (
        <AdminContentSkeleton content="form" />
      ) : q.error instanceof ApiError && q.error.status === 404 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{tan.editor.notFound}</p>
      ) : (
        <ErrorState error={q.error} message={tan.editor.loadFailed} onRetry={() => void q.refetch()} />
      )}
    </div>
  )
}
