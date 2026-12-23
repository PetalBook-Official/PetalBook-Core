import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FormEvent, type RefObject } from 'react'
import { useLocation } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { ImagePlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import type { FeedbackInput, FeedbackKind, FeedbackTo } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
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
import { Textarea } from '@/components/ui/textarea'
import { dropKept, useKept, useTold } from '@/lib/kept'
import { useFeature } from '@/lib/features'
import { HOME_TENANT, keepMadeFor } from '@/lib/currentTenant'
import { formatBytes } from '@/lib/bytes'
import { viewAsId } from '@/lib/viewAs'
import { tfb } from '@/i18n/feedback'
import { Checkbox } from '@/components/ui/checkbox'
import { Radio } from '@/components/ui/radio'
import { Reveal } from '@/components/ui/motion'

// "Send feedback" (docs/api.md, "Feedback"): a small dialog, a bottom sheet on a phone. Everything the person types or
// sees here is plain text; what is sent is exactly what the dialog shows (the page's path without query or fragment,
// and the diagnostics, in full, only when the box is ticked).

export const MAX_CHARS = 5000
export const MAX_IMAGE = 2 << 20
const IMAGE_TYPES = ['image/png', 'image/jpeg']
const KINDS: FeedbackKind[] = ['problem', 'idea', 'question']

// Whether to offer it: a signed-in person of a server with accounts, once the organization is known to have the feature
// (until then it is not offered, so that it is not offered and then taken away; the server refuses what is off). Not in a view as another person, whose requests are
// theirs to read only.
export function useFeedbackAvailable(): boolean {
  const session = useSession().data
  const on = useFeature('features.feedback')
  return session?.mode === 'accounts' && !!session.user && viewAsId() === null && on === true
}

// The most characters of a page and of a user agent the server keeps (docs/api.md, "Feedback").
const MAX_PAGE = 300
const MAX_AGENT = 300

// The page as it is sent: the path, cut so that it is no more than the server takes (as it is written: an address's
// non-ASCII characters are percent-encoded, nine characters for one of Chinese), and never inside an escape.
export function fitPage(path: string): string {
  const chars = [...path]
  if (chars.length <= MAX_PAGE) return path
  let cut = chars.slice(0, MAX_PAGE).join('')
  for (;;) {
    cut = cut.replace(/%[0-9A-Fa-f]?$/, '')
    try {
      decodeURI(cut)
      return cut
    } catch {
      // Inside a multi-byte character: take back one escape.
      cut = cut.replace(/%[0-9A-Fa-f]{2}$/, '')
      if (cut === '') return ''
    }
  }
}

// The user agent as the server keeps it: its first 300 bytes, a broken character at the end dropped.
export function keptAgent(agent: string): string {
  const bytes = new TextEncoder().encode(agent)
  if (bytes.length <= MAX_AGENT) return agent
  return new TextDecoder().decode(bytes.slice(0, MAX_AGENT)).replace(/\uFFFD+$/, '')
}

// The words a failure is told in. The server's own text for "too many" is about attempts, so the two limits get theirs.
function failure(e: unknown, uploading: boolean): string {
  if (!(e instanceof ApiError)) return tfb.errors.failed
  if (e.status === 429) return uploading ? tfb.errors.uploads : tfb.errors.limit
  if (e.code === 'feature_off') return e.message || tfb.errors.off
  if (e.code === 'image_type') return tfb.errors.imageType
  if (e.code === 'image_too_large') return tfb.screenshot.tooBig
  if (e.status === 0) return e.message || tfb.errors.network
  if (e.status === 400) return tfb.errors.invalid
  return e.message || tfb.errors.failed
}

// The browser's figures that the diagnostics carry, as the server accepts them (`WxH` in digits, a language tag).
export function browserFacts(): { screen: string; language: string } {
  const screen = `${globalThis.screen?.width ?? 0}x${globalThis.screen?.height ?? 0}`
  const language = globalThis.navigator?.language ?? ''
  return {
    screen: /^\d{1,6}x\d{1,6}$/.test(screen) ? screen : '',
    language: /^[A-Za-z0-9-]{1,35}$/.test(language) ? language : '',
  }
}

// The part of the page that the on-screen keyboard leaves: the sheet sits above it and is no taller than it (CSS
// variables the sheet reads), so the text and the Send button stay reachable. Nothing on a desktop, where there is
// no keyboard to make room for.
function useKeyboardRoom(open: boolean): CSSProperties {
  const [room, setRoom] = useState<Record<string, string>>({})
  useEffect(() => {
    const vv = window.visualViewport
    if (!open || !vv) return
    const update = () => {
      const covered = window.innerHeight - vv.height - vv.offsetTop
      // A keyboard covers far more than a browser bar; a pinch zoom is not one.
      if (vv.scale > 1.01 || window.innerHeight - vv.height < 120) setRoom({})
      else setRoom({ '--kb-bottom': `${Math.max(0, covered)}px`, '--kb-max': `${Math.max(240, vv.height - 16)}px` })
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [open])
  return room as CSSProperties
}

export function FeedbackDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const room = useKeyboardRoom(open)
  const { current } = useTenant()
  // Closing is refused while it sends: opened again it would offer the same text to be sent a second time.
  const sending = useRef(false)
  return (
    <Dialog open={open} asks onOpenChange={(o) => (o || !sending.current) && onOpenChange(o)}>
      <DialogContent
        sheet
        data-slot="feedback-dialog"
        className="sm:max-w-lg max-sm:bottom-[var(--kb-bottom,0px)] max-sm:max-h-[var(--kb-max,calc(100dvh-2rem))]"
        style={room}
      >
        <FeedbackForm key={current} sending={sending} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

// A person who is not in an organization's context has the site's administrators alone to write to.
function useTargets(): { to: FeedbackTo; label: string }[] {
  const { current, places } = useTenant()
  const org = current !== HOME_TENANT ? places.find((p) => p.id === current) : undefined
  const inOrg = current !== HOME_TENANT
  return [
    ...(inOrg ? [{ to: 'organisation' as const, label: tfb.to.organization(org?.name ?? '') }] : []),
    { to: 'site' as const, label: tfb.to.site },
  ]
}

function RadioRow<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string
  name: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <fieldset className="grid min-w-0 gap-1.5" data-slot={`feedback-${name}`}>
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      <div className="flex min-w-0 flex-wrap gap-x-4 gap-y-1">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-8 min-w-0 cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11"
          >
            <Radio name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span className="min-w-0 break-words">{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function FeedbackForm({ sending, onDone }: { sending: RefObject<boolean>; onDone: () => void }) {
  const targets = useTargets()
  // What was typed for one organization is not offered to another's administrators.
  const form = `feedback:${useTenant().current}:`
  const location = useLocation()
  const [chosenTo, setTo] = useKept<FeedbackTo>(`${form}to`, targets[0]!.to)
  // What was chosen before may not be offered here (another organization, or none).
  const to = targets.some((x) => x.to === chosenTo) ? chosenTo : targets[0]!.to
  const [kind, setKind] = useKept<FeedbackKind>(`${form}kind`, 'problem')
  const [text, setText] = useKept(`${form}text`, '')
  const [diagnostics, setDiagnostics] = useKept(`${form}diagnostics`, false)
  const [shotOn, setShotOn] = useKept(`${form}shotOn`, false)
  const [file, setFile] = useKept<File | null>(`${form}file`, null)
  const [fileError, setFileError] = useState('')
  // The screenshot's upload, kept for a second try after a refusal of the feedback itself.
  const uploaded = useRef<{ file: File; id: string } | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  useTold(sending, pending)
  const textId = useId()
  const countId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const facts = useMemo(() => browserFacts(), [])
  // The page as the person sees it: the path, never the query or the fragment.
  const page = useMemo(() => fitPage(location.pathname), [location.pathname])

  const publicUrl = useQuery({
    queryKey: ['settings', 'feedback-public-url'],
    queryFn: async ({ signal }) => {
      const v = (await api.settings(undefined, signal)).settings.find((s) => s.key === 'feedback.publicUrl')?.effective
      return typeof v === 'string' ? v : ''
    },
    staleTime: 60_000,
  }).data
  // An address of the site's own setting, offered only when it is an https one.
  const link = publicUrl && /^https:\/\//i.test(publicUrl) ? publicUrl : ''

  const preview = useMemo(
    () => (file && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : ''),
    [file],
  )
  useEffect(() => () => (preview ? URL.revokeObjectURL?.(preview) : undefined), [preview])

  const chars = [...text].length
  const tooLong = chars > MAX_CHARS
  const ready = text.trim() !== '' && !tooLong && !pending && (!shotOn || file !== null)

  const choose = (f: File | undefined) => {
    setError('')
    if (!f) return
    if (!IMAGE_TYPES.includes(f.type)) return void (setFile(null), setFileError(tfb.screenshot.wrongType))
    if (f.size > MAX_IMAGE) return void (setFile(null), setFileError(tfb.screenshot.tooBig))
    setFileError('')
    setFile(f)
  }
  const dropFile = () => {
    setFile(null)
    setFileError('')
    uploaded.current = null
    if (fileInput.current) fileInput.current.value = ''
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    setError('')
    setPending(true)
    // Both requests are the person's and for the organization it was written in, whatever changes during the upload.
    const madeFor = keepMadeFor()
    let uploading = false
    try {
      let screenshot: string | undefined
      if (shotOn && file) {
        if (uploaded.current?.file === file) screenshot = uploaded.current.id
        else {
          uploading = true
          screenshot = (await madeFor(() => api.uploadFeedbackScreenshot(file))).id
          uploaded.current = { file, id: screenshot }
          uploading = false
        }
      }
      const input: FeedbackInput = {
        to,
        kind,
        text: text.trim(),
        ...(page ? { page } : {}),
        ...(diagnostics
          ? {
              diagnostics: true as const,
              ...(facts.screen ? { screen: facts.screen } : {}),
              ...(facts.language ? { language: facts.language } : {}),
            }
          : {}),
        ...(screenshot ? { screenshot } : {}),
      }
      await madeFor(() => api.sendFeedback(input))
      dropKept(form)
      toast.success(tfb.sent)
      onDone()
    } catch (err) {
      // The server answered 400 to a send that named the screenshot: its upload is gone (it waits an hour), so the next
      // send uploads the picture again.
      if (err instanceof ApiError && err.status === 400 && !uploading) uploaded.current = null
      setError(failure(err, uploading))
      setPending(false)
    }
  }

  const unknown = tfb.diagnostics.unknown
  return (
    <form onSubmit={(e) => void submit(e)} className="flex min-w-0 flex-col gap-4" data-slot="feedback-form">
      <DialogHeader>
        <DialogTitle>{tfb.title}</DialogTitle>
        <DialogDescription>{tfb.description}</DialogDescription>
      </DialogHeader>

      <RadioRow
        legend={tfb.to.label}
        name="to"
        value={to}
        options={targets.map((x) => ({ value: x.to, label: x.label }))}
        onChange={setTo}
      />
      <RadioRow
        legend={tfb.kind.label}
        name="kind"
        value={kind}
        options={KINDS.map((k) => ({ value: k, label: tfb.kind[k] }))}
        onChange={setKind}
      />

      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor={textId}>{tfb.text.label}</Label>
        <Textarea
          id={textId}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={tfb.text.placeholder}
          rows={5}
          aria-invalid={tooLong || undefined}
          aria-describedby={countId}
          className="max-h-[40dvh] min-h-24 break-words"
        />
        <p
          id={countId}
          data-slot="feedback-count"
          className={`text-xs ${tooLong ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {tooLong ? `${tfb.text.tooLong(MAX_CHARS)} ` : ''}
          {tfb.text.counter(chars, MAX_CHARS)}
        </p>
      </div>

      <div className="grid min-w-0 gap-1" data-slot="feedback-page">
        <span className="text-xs font-medium text-muted-foreground">{tfb.page.label}</span>
        <code className="min-w-0 rounded bg-muted px-2 py-1 text-xs break-all">{page}</code>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11">
          <Checkbox checked={diagnostics} onChange={(e) => setDiagnostics(e.target.checked)} />
          {tfb.diagnostics.label}
        </label>
        <Reveal open={diagnostics}>
          <div className="grid min-w-0 gap-1.5 rounded-lg border p-3 text-xs" data-slot="feedback-diagnostics">
            <p className="text-muted-foreground">{tfb.diagnostics.help}</p>
            <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
              <dt className="text-muted-foreground">{tfb.diagnostics.userAgent}</dt>
              <dd className="break-words">{keptAgent(globalThis.navigator?.userAgent ?? '') || unknown}</dd>
              <dt className="text-muted-foreground">{tfb.diagnostics.screen}</dt>
              <dd className="break-words">{facts.screen || unknown}</dd>
              <dt className="text-muted-foreground">{tfb.diagnostics.language}</dt>
              <dd className="break-words">{facts.language || unknown}</dd>
            </dl>
          </div>
        </Reveal>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11">
          <Checkbox checked={shotOn} onChange={(e) => setShotOn(e.target.checked)} />
          {tfb.screenshot.label}
        </label>
        <Reveal open={shotOn}>
          <div className="flex min-w-0 flex-col gap-2 rounded-lg border p-3" data-slot="feedback-screenshot">
            <p className="text-xs text-muted-foreground">{tfb.screenshot.help}</p>
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg"
              className="sr-only"
              tabIndex={-1}
              aria-label={tfb.screenshot.choose}
              onChange={(e) => choose(e.target.files?.[0])}
            />
            {file ? (
              <div className="pb-fade flex min-w-0 items-center gap-3">
                {preview && (
                  <img
                    src={preview}
                    alt={tfb.screenshot.preview}
                    className="size-14 shrink-0 rounded border object-cover"
                  />
                )}
                <span className="min-w-0 flex-1 text-xs break-all" data-slot="feedback-file">
                  {file.name} ({formatBytes(file.size)})
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={tfb.screenshot.remove}
                  onClick={dropFile}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                onClick={() => fileInput.current?.click()}
              >
                <ImagePlus aria-hidden="true" />
                {tfb.screenshot.choose}
              </Button>
            )}
            <Reveal open={!!fileError}>
              <FormMessage>{fileError}</FormMessage>
            </Reveal>
          </div>
        </Reveal>
      </div>

      {link && (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="pb-fade min-h-6 self-start text-sm text-brand underline underline-offset-4 touch-hit-y"
        >
          {tfb.publicLink}
        </a>
      )}

      <Reveal open={!!error}>
        <FormMessage>{error}</FormMessage>
      </Reveal>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            dropKept(form)
            onDone()
          }}
          disabled={pending}
        >
          {tfb.cancel}
        </Button>
        <Button type="submit" disabled={!ready}>
          {pending ? <Spinner /> : null}
          {pending ? tfb.sending : tfb.send}
        </Button>
      </DialogFooter>
    </form>
  )
}
