// A sent announcement, read only: its text does not change. What can be done is to end the bar, to withdraw it, and to
// copy it into a new draft.
import { useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { announcementKeys, announcementsApi, type AdminAnnouncement } from '@/api/announcements'
import { LevelBadge } from '@/components/announcements/levels'
import { NoticeText } from '@/components/announcements/NoticeText'
import { Arrive } from '@/components/ui/motion'
import { tan } from '@/i18n/announcements'
import { absoluteTime } from '@/lib/time'
import { AdminPage } from '../AdminPage'
import { RowActionsMenu } from '../RowActionsMenu'
import { useAnnouncementActions } from './actions'
import { BarLook } from './BarLook'
import { conditionsShort } from './conditions'
import { LanguageSelect } from './LanguageSelect'

export function SentAnnouncement({ a, back }: { a: AdminAnnouncement; back: ReactNode }) {
  const [at, setAt] = useState(a.lang)
  const [now] = useState(() => Date.now())
  const actions = useAnnouncementActions()
  const barRuns = a.state === 'live' && a.barUntil !== null && Date.parse(a.barUntil) > now
  // As the server renders it, so it is what people read.
  const input = {
    kind: a.kind,
    color: a.color,
    audience: 'all' as const,
    bar: a.bar,
    barDays: a.barDays,
    mail: false,
    lang: a.lang,
    texts: a.texts,
  }
  const text = useQuery({
    queryKey: [...announcementKeys.one(a.id), 'text'],
    queryFn: ({ signal }) => announcementsApi.preview(input, signal),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  })
  const html = text.data?.languages[at]?.html
  const facts: [string, string, string][] = [
    [
      'reads',
      tan.sent.reads,
      a.reach && a.reads <= a.reach.people ? tan.sent.readsOf(a.reads, a.reach.people) : tan.sent.readsValue(a.reads),
    ],
    ['who', tan.sent.who, conditionsShort(a.conditions)],
    [
      'bar',
      tan.sent.bar,
      a.barUntil === null
        ? tan.sent.barNone
        : barRuns
          ? tan.sent.barUntil(absoluteTime(a.barUntil))
          : tan.sent.barEnded,
    ],
  ]
  return (
    <AdminPage
      contentKey={a.id}
      back={back}
      title={a.texts[a.lang]?.title || tan.list.untitled}
      description={[
        // A deleted account is left as "deleted-<id>", or not at all.
        tan.sent.by(
          !a.sentBy || a.sentBy.name.startsWith('deleted-') ? tan.sent.deletedAccount : a.sentBy.name,
          absoluteTime(a.published!),
        ),
        a.withdrawn && tan.sent.withdrawn(absoluteTime(a.withdrawn)),
      ]
        .filter(Boolean)
        .join(' · ')}
      meta={<LevelBadge kind={a.kind} color={a.color} />}
      actions={<RowActionsMenu label={tan.editor.more} actions={actions.of(a)} />}
    >
      <div className="grid max-w-3xl min-w-0 gap-4">
        <dl className="grid min-w-0 gap-4 rounded-xl bg-muted/50 p-4 sm:grid-cols-3" data-state={a.state}>
          {facts.map(([key, label, value]) => (
            <div key={key} className="grid min-w-0 content-start gap-0.5" data-fact={key}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-sm break-words">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="min-w-0 overflow-hidden rounded-xl bg-background ring-1 ring-foreground/10 dark:bg-card">
          {a.bar && <BarLook kind={a.kind} color={a.color} title={a.texts[at]?.title ?? ''} lang={at} />}
          <div className="grid min-w-0 gap-3 p-4 sm:p-5">
            <div className="flex min-w-0 items-start gap-3">
              <p lang={at} className="min-w-0 flex-1 text-lg/8 font-semibold break-words">
                {a.texts[at]?.title}
              </p>
              {Object.keys(a.texts).length > 1 && (
                <LanguageSelect
                  value={at}
                  onChange={setAt}
                  codes={Object.keys(a.texts)}
                  standard={a.lang}
                  missing={() => false}
                />
              )}
            </div>
            {html !== undefined ? (
              <div key={at} className="pb-fade">
                <NoticeText html={html} lang={at} />
              </div>
            ) : text.isError ? (
              <p className="pb-fade text-sm text-muted-foreground">{tan.preview.failed}</p>
            ) : (
              <Arrive waiting={<p className="text-sm text-muted-foreground">{tan.preview.loading}</p>} />
            )}
          </div>
        </div>
      </div>
      {actions.asked}
    </AdminPage>
  )
}
