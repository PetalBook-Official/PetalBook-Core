// One announcement, on a page of its own: a draft is written there, a sent one is read and can be withdrawn.
import { Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { useAdminAnnouncement } from '@/api/announcements'
import { ApiError } from '@/api/client'
import { ErrorState } from '@/components/common'
import { AdminContentSkeleton } from '@/components/skeletons'
import { tan } from '@/i18n/announcements'
import { useAdminPaths } from '../TenantScope'
import { DraftEditor } from './DraftEditor'
import { SentAnnouncement } from './SentAnnouncement'

export function AnnouncementPage({ id }: { id: string }) {
  const { path } = useAdminPaths()
  const q = useAdminAnnouncement(id)
  const back = (
    <Link
      to={path('announcements')}
      className="inline-flex min-h-10 items-center gap-1.5 self-start text-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:underline"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {tan.editor.back}
    </Link>
  )
  return (
    <div className="flex min-w-0 flex-col gap-2" data-slot="announcement-page">
      {back}
      {q.isPending ? (
        <AdminContentSkeleton content="form" />
      ) : !q.data ? (
        q.error instanceof ApiError && q.error.status === 404 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{tan.editor.notFound}</p>
        ) : (
          <ErrorState error={q.error} message={tan.editor.loadFailed} onRetry={() => void q.refetch()} />
        )
      ) : q.data.state === 'draft' ? (
        <DraftEditor key={q.data.id} loaded={q.data} />
      ) : (
        <SentAnnouncement a={q.data} />
      )}
    </div>
  )
}
