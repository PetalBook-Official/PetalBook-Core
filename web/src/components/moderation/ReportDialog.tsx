import { useId, useState, type FormEvent, useRef, type RefObject } from 'react'
import { useBlocks } from '@/api/blocks'
import { api, ApiError } from '@/api/client'
import { BlockDialog } from '@/components/people/BlockDialog'
import { onButton } from '@/i18n/menuWords'
import { tbl } from '@/i18n/blocking'
import {
  REPORT_CATEGORIES,
  REPORT_TEXT_MAX,
  type ReportCategory,
  type ReportSent,
  type ReportTarget,
} from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { useToldByToast } from '@/components/layout/useSpaceState'
import { useTenant } from '@/components/layout/TenantProvider'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { dropKept, useKept, useTold } from '@/lib/kept'
import { HOME_TENANT } from '@/lib/currentTenant'
import { Checkbox } from '@/components/ui/checkbox'
import { tmo } from '@/i18n/moderation'
import { Reveal } from '@/components/ui/motion'

// Sending a report (docs/api.md, "POST /api/reports"): a reason, the person's own words, and a confirmation that says
// who got it and in how many hours it is to be reviewed. Everything typed is plain text. `subject` is what is
// reported, by the name on screen.
export function ReportDialog({
  target,
  subject,
  onClose,
}: {
  target: ReportTarget
  subject?: string
  onClose: () => void
}) {
  const { current } = useTenant()
  // Closing is refused while it sends: opened again it would offer the same report to be sent a second time.
  const sending = useRef(false)
  // After a report of a person, blocking them is one press away: its dialog takes this one's place.
  const [blocking, setBlocking] = useState(false)
  if (blocking && target.kind === 'person')
    return <BlockDialog person={{ id: target.user, name: subject ?? '' }} onClose={onClose} />
  return (
    <Dialog open asks={() => sending.current} onOpenChange={(o) => !o && !sending.current && onClose()}>
      <DialogContent sheet className="sm:max-w-md" data-slot="report-dialog">
        <Form
          key={current}
          target={target}
          subject={subject}
          sending={sending}
          onBlock={() => setBlocking(true)}
          onClose={onClose}
        />
      </DialogContent>
    </Dialog>
  )
}

function failure(e: unknown): string {
  const t = tmo.report.errors
  if (!(e instanceof ApiError)) return t.failed
  if (e.status === 429) return t.limit
  if (e.status === 404) return t.gone
  return e.message || t.failed
}

function Form({
  target,
  subject,
  sending,
  onBlock,
  onClose,
}: {
  target: ReportTarget
  subject?: string
  sending: RefObject<boolean>
  onBlock: () => void
  onClose: () => void
}) {
  const w = tmo.report
  const { current } = useTenant()
  const form = `report:${current}:${JSON.stringify(target)}:`
  const [category, setCategory] = useKept<ReportCategory | ''>(`${form}category`, '')
  const [text, setText] = useKept(`${form}text`, '')
  const [toSite, setToSite] = useKept(`${form}toSite`, false)
  const [busy, setBusy] = useState(false)
  useTold(sending, busy)
  const [error, setError] = useState('')
  const [fields, setFields] = useState<{ category?: string; text?: string }>({})
  const [sent, setSent] = useState<ReportSent | null>(null)
  const { told } = useToldByToast()
  const ids = { category: useId(), text: useId(), categoryError: useId(), textError: useId() }
  // An organization gets what happens inside it, unless the person asks for the site's administrators; public pages,
  // the personal home and reports about the safety of minors are the site's whatever is asked.
  const organization =
    current !== HOME_TENANT && (target.kind === 'page' || target.kind === 'space' || target.kind === 'person')
  const n = [...text].length

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const problems: typeof fields = {}
    if (!category) problems.category = w.errors.category
    if (category === 'other' && !text.trim()) problems.text = w.errors.text
    if (n > REPORT_TEXT_MAX) problems.text = w.errors.tooLong(REPORT_TEXT_MAX)
    setFields(problems)
    setError('')
    if (!category || Object.keys(problems).length) return
    setBusy(true)
    try {
      const answer = await api.sendReport({
        ...(organization && toSite ? { to: 'site' as const } : {}),
        target,
        category,
        ...(text.trim() ? { text: text.trim() } : {}),
      })
      dropKept(form)
      setSent(answer)
    } catch (err) {
      if (told(err, w.title[target.kind])) return
      setError(failure(err))
    }
    setBusy(false)
  }

  if (sent)
    return (
      <div className="pb-fade grid min-w-0 gap-4">
        <DialogHeader className="pr-8">
          <DialogTitle>{sent.reviewed ? w.reviewedTitle : w.sentTitle}</DialogTitle>
          <DialogDescription data-slot="report-sent">
            {sent.reviewed
              ? w.reviewed
              : sent.to === 'site'
                ? w.sentSite(sent.respondHours)
                : w.sentOrganization(sent.respondHours)}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          {target.kind === 'person' && <BlockAfter user={target.user} onBlock={onBlock} />}
          <Button type="button" onClick={onClose}>
            {w.done}
          </Button>
        </DialogFooter>
      </div>
    )

  return (
    <form onSubmit={(e) => void submit(e)} className="flex min-w-0 flex-col gap-4" noValidate>
      <DialogHeader className="pr-8">
        <DialogTitle>{w.title[target.kind]}</DialogTitle>
        {subject && <DialogDescription className="break-words">{subject}</DialogDescription>}
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.category}>{w.category}</Label>
        <NativeSelect
          id={ids.category}
          value={category}
          onChange={(e) => setCategory(e.target.value as ReportCategory | '')}
          aria-invalid={fields.category ? true : undefined}
          aria-describedby={fields.category ? ids.categoryError : undefined}
        >
          <option value="">{w.choose}</option>
          {REPORT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {tmo.categories[c]}
            </option>
          ))}
        </NativeSelect>
        <Reveal open={!!fields.category}>
          <p id={ids.categoryError} className="text-xs text-destructive">
            {fields.category}
          </p>
        </Reveal>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={ids.text}>{category === 'other' ? w.text : w.textOptional}</Label>
        <Textarea
          id={ids.text}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          aria-invalid={fields.text || n > REPORT_TEXT_MAX ? true : undefined}
          aria-describedby={fields.text ? ids.textError : undefined}
          className="max-h-[30dvh] min-h-20 break-words"
        />
        <Reveal open={!!fields.text}>
          <p id={ids.textError} className="text-xs text-destructive">
            {fields.text}
          </p>
        </Reveal>
        <p className="flex justify-between gap-3 text-xs text-muted-foreground">
          <span>{w.textHelp}</span>
          <span className="shrink-0 tabular-nums">{w.counter(n, REPORT_TEXT_MAX)}</span>
        </p>
      </div>
      {organization &&
        (category === 'child_safety' ? (
          <p className="pb-fade text-sm">{w.childSafety}</p>
        ) : (
          <label className="pb-fade flex min-h-11 items-center gap-3 text-sm">
            <Checkbox checked={toSite} onChange={(e) => setToSite(e.target.checked)} />
            <span>{w.toSite}</span>
          </label>
        ))}
      <p className="text-xs text-muted-foreground" data-slot="report-seen">
        {w.copy} {w.seen}
      </p>
      <Reveal open={!!error}>
        <FormMessage>{error}</FormMessage>
      </Reveal>
      <DialogFooter>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            dropKept(form)
            onClose()
          }}
        >
          {w.cancel}
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Spinner />}
          {w.send}
        </Button>
      </DialogFooter>
    </form>
  )
}

// Not offered for someone who is blocked already, or before that is known.
function BlockAfter({ user, onBlock }: { user: string; onBlock: () => void }) {
  const blocks = useBlocks()
  if (!blocks.data || blocks.data.blocks.some((b) => b.user.id === user)) return null
  return (
    <Button type="button" variant="outline" className="pb-fade" onClick={onBlock}>
      {onButton(tbl.menu.block)}
    </Button>
  )
}
