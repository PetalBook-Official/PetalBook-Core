// What people will see, made by the server from what is on the screen (POST …/preview), so it is exactly what is sent.
import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Megaphone, ShieldAlert, X } from 'lucide-react'
import { announcementKeys, announcementsApi, type AnnouncementInput } from '@/api/announcements'
import { NoticeText } from '@/components/announcements/NoticeText'
import { Arrive } from '@/components/ui/motion'
import { Segmented } from '@/components/ui/segmented'
import { tan } from '@/i18n/announcements'
import { CARD_EDGE } from '@/lib/density'
import { languageName } from './LanguageSelect'

const PAUSE = 400

function useSettled<T>(value: T, key: string): T {
  const [at, setAt] = useState({ value, key })
  useEffect(() => {
    const id = window.setTimeout(() => setAt({ value, key }), PAUSE)
    return () => window.clearTimeout(id)
    // The value is new at each drawing: the key says when it changed.
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return at.value
}

export function Preview({ input, lang }: { input: AnnouncementInput; lang: string }) {
  const [view, setView] = useState('bar')
  const settled = useSettled(input, JSON.stringify(input))
  const written = Object.values(settled.texts).some((t) => t.title || t.body)
  const q = useQuery({
    queryKey: [...announcementKeys.all, 'preview', settled],
    queryFn: ({ signal }) => announcementsApi.preview(settled, signal),
    enabled: written,
    placeholderData: keepPreviousData,
    gcTime: 0,
  })
  // A person with no text in this language is given the default's.
  const given = q.data?.languages[lang]?.title || q.data?.languages[lang]?.html ? lang : input.lang
  const shown = q.data?.languages[given]
  const problems = written ? (q.data?.problems ?? []) : []
  return (
    <div className="grid min-w-0 gap-3" data-slot="announcement-preview">
      <Segmented
        label={tan.preview.title}
        value={view}
        onChange={setView}
        options={[
          { value: 'bar', label: tan.preview.bar },
          { value: 'app', label: tan.preview.app },
        ]}
      />
      <div className={`min-h-28 min-w-0 rounded-lg border p-3 ${CARD_EDGE}`} data-view={view}>
        {!written ? (
          <p className="text-sm text-muted-foreground">{tan.preview.empty}</p>
        ) : q.isError && !q.data ? (
          <p className="text-sm text-muted-foreground">{tan.preview.failed}</p>
        ) : !shown ? (
          <Arrive waiting={<p className="text-sm text-muted-foreground">{tan.preview.loading}</p>} />
        ) : view === 'app' ? (
          <div className="pb-fade grid min-w-0 gap-2">
            <p lang={given} className="text-base font-medium break-words">
              {shown.title}
            </p>
            <NoticeText html={shown.html} lang={given} />
          </div>
        ) : input.bar && input.kind !== 'general' ? (
          <div
            // The bar as it looks, not to be pressed.
            inert
            className={`pb-fade flex h-11 min-w-0 items-center gap-2 rounded-md px-3 text-sm text-white ${input.kind === 'critical' ? 'bg-red-700 dark:bg-red-900' : 'bg-amber-700 dark:bg-amber-900'}`}
          >
            {input.kind === 'critical' ? (
              <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
            ) : (
              <Megaphone className="size-4 shrink-0" aria-hidden="true" />
            )}
            <span lang={given} className="min-w-0 flex-1 truncate font-medium">
              {shown.title}
            </span>
            <span className="shrink-0 rounded-md border border-white/50 px-2 py-0.5 text-xs">{tan.bar.view}</span>
            {input.kind === 'critical' ? (
              <span className="shrink-0 rounded-md border border-white/50 px-2 py-0.5 text-xs">{tan.bar.gotIt}</span>
            ) : (
              <X className="size-4 shrink-0" aria-hidden="true" />
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{tan.preview.noBar}</p>
        )}
      </div>
      {problems.length > 0 && (
        <div className="pb-fade grid gap-1 text-sm" data-slot="announcement-problems">
          <p className="font-medium">{tan.preview.problems}</p>
          <ul className="grid gap-1 text-muted-foreground">
            {problems.map((p, i) => (
              <li key={i} className="break-words">
                {languageName(p.lang)}：{tan.problems[p.code] ?? p.text}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
