// The one look before a send (docs/api.md, "Announcements"): the bar as it will be, how many see it, who, and what
// cannot be undone. The number of people is typed only where the server asks for it (an urgent one to everyone). It is
// made for one revision of the draft; when that is no longer the draft, nothing is confirmed again by itself.
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link2, Smartphone, Users } from 'lucide-react'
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
import { BarLook } from './BarLook'
import { conditionsShort, languageName } from './conditions'

const ts = tan.send

const changed = (e: unknown) => e instanceof ApiError && (e.code === 'conflict' || e.code === 'confirm_stale')
export const problemsOf = (e: unknown): AnnouncementProblem[] | null =>
  e instanceof ApiError && e.code === 'announcement_problems'
    ? ((e.body as { problems?: AnnouncementProblem[] } | undefined)?.problems ?? [])
    : null
// A blank of a template that nobody filled in: the server cannot know it.
export const blanksOf = (a: AdminAnnouncement): AnnouncementProblem[] =>
  Object.entries(a.texts).flatMap(([lang, t]) => {
    const left = tan.templates.blanks.filter((b) => t.title.includes(b) || t.body.includes(b))
    return left.length ? [{ lang, code: 'blanks', text: tan.problems.blanks + left.join(' ') }] : []
  })
export const problemWords = (p: AnnouncementProblem) => {
  const text = p.code === 'blanks' ? p.text : (tan.problems[p.code] ?? p.text)
  return p.lang ? tan.preview.inLanguage(languageName(p.lang), text) : text
}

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
  const [problems, setProblems] = useState<AnnouncementProblem[] | null>(() => {
    const blanks = blanksOf(draft)
    return blanks.length ? blanks : null
  })
  const [error, setError] = useState('')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const id = useId()
  const told = useRef({ onChanged })
  useEffect(() => {
    told.current = { onChanged }
  })
  const ask = useCallback(
    () =>
      announcementsApi.confirm(draft.id, draft.rev).then(setPlan, (e: unknown) => {
        if (changed(e)) return told.current.onChanged()
        setPlan(undefined)
        const found = problemsOf(e)
        if (found) setProblems(found)
        setError(found ? '' : e instanceof Error ? e.message : ts.failed)
      }),
    [draft],
  )
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current || blanksOf(draft).length) return
    asked.current = true
    void ask()
  }, [draft, ask])

  const p = plan?.plan[0]
  const typedRight = !p?.typeCount || typed.replace(/[,，\s]/g, '') === String(plan!.count)
  const send = async () => {
    setBusy(true)
    setError('')
    try {
      onSent(await announcementsApi.send(draft.id, plan!.confirm))
    } catch (e) {
      if (changed(e)) return onChanged()
      // The confirmation has expired or was used. The new numbers are looked at before they are confirmed.
      const over = e instanceof ApiError && e.status === 404
      if (over) setTyped('')
      setError(over ? ts.again : e instanceof Error ? e.message : ts.failed)
      if (over) await ask()
      setBusy(false)
    }
  }
  // Those who get another language than their own. (An unknown language is not one to name.)
  const fallbacks = (p?.languages ?? []).filter((l) => l.lang && l.people > 0 && l.gets !== l.lang)
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={ts.title}
      cancel={ts.cancel}
      submit={ts.submit}
      busy={busy}
      disabled={!plan || !typedRight}
      onSubmit={() => void send()}
      error={error}
      slot="announcement-send"
    >
      {draft.bar && (
        <BarLook
          kind={draft.kind}
          color={draft.color}
          title={draft.texts[draft.lang]?.title ?? ''}
          lang={draft.lang}
          className="rounded-lg"
        />
      )}
      {problems ? (
        <div className="grid gap-1 text-sm" data-slot="announcement-problems">
          <p className="font-medium">{tan.preview.problems}</p>
          <ul className="grid gap-1 text-muted-foreground">
            {problems.map((x, i) => (
              <li key={i} className="break-words">
                {problemWords(x)}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="grid min-w-0 gap-3 text-sm">
          <Line Icon={Users}>
            {p ? (
              <span className="pb-fade" data-slot="announcement-reach">
                {p.estimate && `${ts.about} `}
                <b className="font-semibold">{ts.people(p.people)}</b>
                {ts.comma}
                <b className="font-semibold">{ts.devices(p.devices)}</b>
              </span>
            ) : (
              !error && <Arrive waiting={<span className="text-muted-foreground">{ts.loading}</span>} />
            )}
          </Line>
          <Line Icon={Smartphone}>{conditionsShort(draft.conditions)}</Line>
          {p && (p.hosts.length > 0 || fallbacks.length > 0 || p.people === 0 || p.typeCount) && (
            <div className="pb-fade grid min-w-0 gap-3">
              {p.hosts.length > 0 && (
                <Line Icon={Link2}>
                  <span data-slot="announcement-hosts" className="block max-h-24 overflow-y-auto break-all">
                    {ts.hosts} <span className="font-medium">{p.hosts.join(ts.comma)}</span>
                  </span>
                </Line>
              )}
              {p.people === 0 && <p>{ts.nobodyNow}</p>}
              {fallbacks.map((l) => (
                <p key={l.lang} data-slot="announcement-fallback" className="text-muted-foreground">
                  {ts.fallback(l.people, languageName(l.lang), languageName(l.gets))}
                </p>
              ))}
              {p.typeCount && (
                <div className="grid gap-1.5">
                  <Label htmlFor={id} className="leading-5">
                    {ts.type(plan!.count)}
                  </Label>
                  <Input
                    id={id}
                    inputMode="numeric"
                    autoComplete="off"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    aria-label={ts.typeLabel}
                  />
                </div>
              )}
            </div>
          )}
          <p className="text-xs/5 text-muted-foreground">{ts.final}</p>
        </div>
      )}
    </FormDialog>
  )
}

function Line({ Icon, children }: { Icon: typeof Users; children: React.ReactNode }) {
  return (
    <div className="flex min-h-5 min-w-0 items-start gap-2.5">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1 wrap-anywhere">{children}</div>
    </div>
  )
}
