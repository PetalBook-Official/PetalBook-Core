// `/notifications/{id}`, where a press on a pushed notice leads: the notice is asked what it is, marked read and gone to.

import { useEffect, useRef } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useMarkNotificationsRead, useSpaces } from '@/api/hooks'
import { pushApi } from '@/api/push'
import type { AnnouncementColor, AnnouncementKind } from '@/api/announcements'
import { openAnnouncement } from '@/components/announcements/open'
import { NARROW_COLUMN } from '@/components/layout/frames'
import { ListSkeleton } from '@/components/skeletons'
import { tn } from '@/i18n/notify'
import { useReachable } from '@/components/admin/useConsolePath'
import { describeNotification } from './notifyText'

const LIST = '/notifications'

export default function NoticePage() {
  const { id = '' } = useParams()
  const notice = useQuery({
    queryKey: ['notifications', 'one', id],
    queryFn: ({ signal }) => pushApi.notice(id, signal),
    // Without a connection too: it fails at once, and the list opens.
    networkMode: 'always',
    retry: false,
    gcTime: 0,
  })
  const spaces = useSpaces()
  const mark = useMarkNotificationsRead()
  const navigate = useNavigate()
  const reach = useReachable()
  const went = useRef('')
  const { data: item, error } = notice
  // An invitation leads nowhere before it is accepted: that depends on the spaces the person has.
  const waits = item?.kind === 'invite' && item.payload.invited === true && spaces.isPending
  useEffect(() => {
    if (went.current === id || waits || (!item && !error)) return
    went.current = id
    const go = (to: string) => void navigate(to, { replace: true })
    if (!item) {
      const status = error instanceof ApiError ? error.status : 0
      if (status === 403 || status === 404) toast(tn.push.gone, { id: 'notice-gone' })
      return go(LIST)
    }
    if (!item.read) mark.mutate([item.id])
    const d = describeNotification(item)
    if (item.kind === 'announcement') {
      openAnnouncement({
        id: item.ref,
        title: d.title,
        level: item.payload.level as AnnouncementKind,
        color: item.payload.color as AnnouncementColor,
        at: item.at ?? undefined,
      })
      return go(LIST)
    }
    const unanswered =
      item.kind === 'invite' && item.payload.invited === true && !spaces.data?.spaces.some((s) => s.id === item.ref)
    go(unanswered ? LIST : reach(d.to) || LIST)
  })
  return (
    <main className={NARROW_COLUMN} data-slot="notice-page">
      <ListSkeleton />
    </main>
  )
}
