// The confirmation before a send (docs/api.md, "Announcements"): who sees it, which languages fall back, where the links
// lead, and the number of people typed. It is made for one revision of the draft; when that is no longer the draft,
// nothing is confirmed again by itself.
import { useEffect, useId, useRef, useState } from 'react'
import {
  announcementsApi,
  type AdminAnnouncement,
  type AnnouncementConfirm,
  type AnnouncementProblem,
} from '@/api/announcements'
import { ApiError } from '@/api/client'
import { FormDialog } from '@/components/people/FormDialog'
import { Input } from '@/components/ui/input'
import { Arrive } from '@/components/ui/motion'
import { Label } from '@/components/ui/label'
import { tan } from '@/i18n/announcements'
import { languageName } from './LanguageSelect'

const changed = (e: unknown) => e instanceof ApiError && (e.code === 'conflict' || e.code === 'confirm_stale')
const problemsOf = (e: unknown): AnnouncementProblem[] | null =>
  e instanceof ApiError && e.code === 'announcement_problems'
    ? (((e.body as { problems?: AnnouncementProblem[] } | undefined)?.problems ?? []) as AnnouncementProblem[])
    : null

export function SendDialog({
  draft,
  onClose,
  onSent,
  onChanged,
}: {
  draft: AdminAnnouncement
  onClose: () => void
  onSent: (sent: AdminAnnouncement) => void
  // Somebody else saved the draft since it was shown.
  onChanged: () => void
}) {
  const [plan, setPlan] = useState<AnnouncementConfirm>()
  const [problems, setProblems] = useState<AnnouncementProblem[] | null>(null)
  const [error, setError] = useState('')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const id = useId()
  const told = useRef({ onChanged })
  useEffect(() => {
    told.current = { onChanged }
  })
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    announcementsApi.confirm(draft.id, draft.rev).then(setPlan, (e: unknown) => {
      if (changed(e)) return told.current.onChanged()
      const found = problemsOf(e)
      if (found) setProblems(found)
      else setError(e instanceof Error ? e.message : tan.send.failed)
    })
  }, [draft])

  const p = plan?.plan[0]
  const count = plan?.count ?? 0
  const typedRight = count <= 1 || typed.trim() === String(count)
  const send = async () => {
    setBusy(true)
    setError('')
    try {
      onSent(await announcementsApi.send(draft.id, plan!.confirm))
    } catch (e) {
      if (changed(e)) return onChanged()
      setError(e instanceof Error ? e.message : tan.send.failed)
      setBusy(false)
    }
  }
  // Those who get another language than their own, one line each. (An unknown language is not one to name.)
  const fallbacks = (p?.languages ?? []).filter((l) => l.lang && l.people > 0 && l.gets !== l.lang)
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={plan ? tan.send.title(count) : tan.send.submit}
      cancel={tan.send.cancel}
      submit={tan.send.submit}
      busy={busy}
      disabled={!plan || !typedRight}
      onSubmit={() => void send()}
      error={error}
      slot="announcement-send"
    >
      {problems ? (
        <div className="grid gap-1 text-sm" data-slot="announcement-problems">
          <p className="font-medium">{tan.preview.problems}</p>
          <ul className="grid gap-1 text-muted-foreground">
            {problems.map((x, i) => (
              <li key={i}>
                {languageName(x.lang)}：{tan.problems[x.code] ?? x.text}
              </li>
            ))}
          </ul>
        </div>
      ) : !plan || !p ? (
        !error && <Arrive waiting={<p className="text-sm text-muted-foreground">{tan.send.loading}</p>} />
      ) : (
        <div className="pb-fade grid min-w-0 gap-3 text-sm">
          <p>{tan.send.people(p.people)}</p>
          {fallbacks.map((l) => (
            <p key={l.lang} data-slot="announcement-fallback">
              {tan.send.fallback(l.people, languageName(l.lang), languageName(l.gets))}
            </p>
          ))}
          {p.hosts.length > 0 && (
            <div className="grid gap-1" data-slot="announcement-hosts">
              <p>{tan.send.hosts}</p>
              {p.hosts.length === 1 ? (
                <p className="font-medium break-all">{p.hosts[0]}</p>
              ) : (
                <ul className="max-h-24 list-disc overflow-y-auto pl-5">
                  {p.hosts.map((h) => (
                    <li key={h} className="font-medium break-all">
                      {h}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="text-muted-foreground">{tan.send.final}</p>
          {count > 1 && (
            <div className="grid gap-1.5">
              <Label htmlFor={id}>{tan.send.type}</Label>
              <Input
                id={id}
                inputMode="numeric"
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                aria-label={tan.send.typeLabel}
              />
            </div>
          )}
        </div>
      )}
    </FormDialog>
  )
}
