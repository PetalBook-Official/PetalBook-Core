// A sent announcement, read only: its text does not change. What can be done is to end the bar, to withdraw it, and to
// copy it into a new draft.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { Ban, Copy, EyeOff } from 'lucide-react'
import { toast } from 'sonner'
import { announcementKeys, announcementsApi, type AdminAnnouncement } from '@/api/announcements'
import { rfc3339Now } from './time'
import { CARD_EDGE } from '@/lib/density'
import { absoluteTime } from '@/lib/time'
import { tan } from '@/i18n/announcements'
import { AdminPage } from '../AdminPage'
import { RowActionsMenu } from '../RowActionsMenu'
import { useAdminPaths } from '../TenantScope'
import { ConfirmAction } from './ConfirmAction'
import { LevelBadge } from '@/components/announcements/levels'
import { LanguageSelect } from './LanguageSelect'
import { Preview } from './Preview'

export function SentAnnouncement({ a }: { a: AdminAnnouncement }) {
  const [asking, setAsking] = useState<'bar' | 'withdraw' | null>(null)
  const [at, setAt] = useState(a.lang)
  const [now] = useState(() => Date.now())
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { path } = useAdminPaths()
  const live = a.state === 'live'
  const barRuns = live && a.barUntil !== null && Date.parse(a.barUntil) > now
  const took = (next: AdminAnnouncement, said: string) => {
    qc.setQueryData(announcementKeys.one(next.id), next)
    void qc.invalidateQueries({ queryKey: announcementKeys.all })
    void qc.invalidateQueries({ queryKey: ['notifications'] })
    toast.success(said)
  }
  const copy = async () => {
    try {
      const made = await announcementsApi.create({ from: a.id })
      qc.setQueryData(announcementKeys.one(made.id), made)
      void qc.invalidateQueries({ queryKey: announcementKeys.all, refetchType: 'none' })
      void navigate(path('announcements', made.id))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tan.sent.failed)
    }
  }
  const facts: [string, string, string][] = [
    ['reads', tan.sent.reads, tan.sent.readsValue(a.reads)],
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
      actions={
        <RowActionsMenu
          label={tan.editor.more}
          actions={[
            { label: tan.sent.duplicate, icon: <Copy aria-hidden="true" />, onSelect: () => void copy() },
            {
              label: tan.sent.endBar,
              icon: <EyeOff aria-hidden="true" />,
              hidden: !barRuns,
              onSelect: () => setAsking('bar'),
            },
            {
              label: tan.sent.withdraw,
              icon: <Ban aria-hidden="true" />,
              hidden: !live,
              danger: true,
              separated: true,
              onSelect: () => setAsking('withdraw'),
            },
          ]}
        />
      }
    >
      <div className="grid max-w-2xl min-w-0 gap-4">
        <dl className={`grid min-w-0 gap-3 rounded-lg border p-3 sm:grid-cols-2 ${CARD_EDGE}`} data-state={a.state}>
          {facts.map(([key, label, value]) => (
            <div key={key} className="grid min-w-0 gap-0.5" data-fact={key}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-sm break-words">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="justify-self-start">
          <LanguageSelect
            value={at}
            onChange={setAt}
            codes={Object.keys(a.texts)}
            standard={a.lang}
            missing={() => false}
          />
        </div>
        <Preview
          input={{
            kind: a.kind,
            color: a.color,
            audience: 'all',
            bar: a.bar,
            barDays: a.barDays,
            mail: false,
            lang: a.lang,
            texts: a.texts,
          }}
          lang={at}
        />
      </div>
      {asking === 'bar' && (
        <ConfirmAction
          title={tan.sent.endBarTitle}
          text={tan.sent.endBarText}
          confirm={tan.sent.endBarConfirm}
          onClose={() => setAsking(null)}
          run={async () => took(await announcementsApi.setBar(a.id, rfc3339Now()), tan.sent.barEndedDone)}
        />
      )}
      {asking === 'withdraw' && (
        <ConfirmAction
          title={tan.sent.withdrawTitle}
          text={tan.sent.withdrawText}
          confirm={tan.sent.withdrawConfirm}
          onClose={() => setAsking(null)}
          run={async () => took(await announcementsApi.withdraw(a.id), tan.sent.withdrawn_done)}
        />
      )}
    </AdminPage>
  )
}
