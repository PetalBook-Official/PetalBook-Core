import { useState } from 'react'
import { FileText, Link2, Paperclip } from 'lucide-react'
import { usePageSharing } from '@/api/pageSharing'
import { Choice } from '@/components/export/ExportChoices'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { Reveal, Steps } from '@/components/ui/motion'
import { formatBytes } from '@/lib/bytes'
import { linkToSend } from '@/lib/pageAddress'
import { readableText } from '@/lib/readableText'
import { FILES_BYTES_MAX, FILES_MAX, sendable, sendOut, TEXT_MAX, type Attachment } from '@/lib/sendOut'
import type { ShareFailure, ShareOut } from '@/lib/shell'
import { t } from '@/i18n'
import { tso } from '@/i18n/sendOut'

// What "Send to another app" sends, and where it comes from.
export interface Sending {
  space: string
  page: string
  // The page's title, '' for none.
  title: string
  // The page's own address for others, null where there is none, and the public one of a server without accounts.
  own: string | null
  published?: string
  // Whether the sharing of the page is asked for who can open it.
  shared: boolean
  // The text of the body as it is on screen, unsaved changes too.
  readMarkdown: () => string
  // Whether the text may be sent (the organization lets the person export).
  text: boolean
  files: Attachment[]
}

export const whyNot = (failure: ShareFailure): string =>
  failure === 'offline' || failure === 'gone' || failure === 'disk_full'
    ? tso.why[failure]
    : failure === 'too_large'
      ? tso.why.too_large(formatBytes(FILES_BYTES_MAX))
      : ''

// "It could not be sent", and why where that is known.
export const failureWords = (failed: string, failure: ShareFailure) =>
  whyNot(failure) ? t.fmt.labeled(failed, whyNot(failure)) : failed

const rectOf = (el: Element): ShareOut['at'] => {
  const { x, y, width, height } = el.getBoundingClientRect()
  return { x, y, width, height }
}

// The text to send, or why there is none to send.
export function textToSend(what: Pick<Sending, 'title' | 'readMarkdown'>): { text: string } | { problem: string } {
  const text = readableText(what.title, what.readMarkdown())
  return text.length > TEXT_MAX ? { problem: tso.tooLong } : { text }
}

export function SendDialog({
  what,
  onManage,
  onClose,
}: {
  what: Sending
  // Opens the Share dialog; absent where there is none.
  onManage?: () => void
  onClose: () => void
}) {
  const sharing = usePageSharing(what.space, what.page, what.shared)
  // While the sharing is on its way the address may still change. Without a connection it is not waited for.
  const reading = what.shared && sharing.isPending && sharing.fetchStatus !== 'paused'
  const link = linkToSend(sharing.data, what.own, what.published)
  const offered = link && sendable(link.url) ? link : null
  const [step, setStep] = useState<'choices' | 'files'>('choices')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<string[]>(what.files.length === 1 ? [what.files[0]!.path] : [])
  const list = useLongList(what.files, (f) => f.name, { first: 10, step: 50 })

  const send = async (out: ShareOut, failed: string = tso.failed) => {
    setProblem('')
    setBusy(true)
    const failure = await sendOut(out)
    setBusy(false)
    if (!failure) return onClose()
    setProblem(failureWords(failed, failure))
  }
  const sendText = (at: HTMLElement) => {
    const made = textToSend(what)
    if ('problem' in made) return setProblem(made.problem)
    void send({ title: what.title, text: made.text, at: rectOf(at) })
  }
  const full = picked.length >= FILES_MAX
  const toggle = (path: string, on: boolean) =>
    setPicked((now) => (on ? [...now, path] : now.filter((p) => p !== path)))

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={tso.title}
      footer={
        step === 'files' ? (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setProblem('')
                setStep('choices')
              }}
            >
              {tso.back}
            </Button>
            <Button
              type="button"
              disabled={picked.length === 0}
              busy={busy && tso.preparing}
              onClick={(e) =>
                void send(
                  {
                    title: what.title,
                    files: what.files.filter((f) => picked.includes(f.path)),
                    at: rectOf(e.currentTarget),
                  },
                  tso.filesFailed,
                )
              }
            >
              {tso.send}
            </Button>
          </>
        ) : offered && onManage ? (
          <Button type="button" variant="outline" onClick={onManage}>
            {tso.manage}
          </Button>
        ) : undefined
      }
    >
      {/* Room for the focus ring of the first and last row, which the body would cut. */}
      <div data-slot="send-dialog" className="py-0.75">
        <Steps step={step} depth={step === 'files' ? 1 : 0} className="flex min-w-0 flex-col">
          {step === 'choices' ? (
            <ul key="choices" aria-label={tso.choices} className="flex flex-col gap-(--press-gap)">
              {offered && (
                <Choice
                  icon={Link2}
                  label={tso.link}
                  hint={
                    reading
                      ? ''
                      : offered.reach === 'organization'
                        ? tso.reach.organization(sharing.data?.organization?.name ?? '')
                        : // A server without accounts has nothing to ask: the page's own address is for its person.
                          tso.reach[!what.shared && offered.reach === 'unknown' ? 'members' : offered.reach]
                  }
                  busy={reading}
                  onChoose={(at) => !reading && void send({ title: what.title, url: offered.url, at: rectOf(at) })}
                />
              )}
              {what.text && <Choice icon={FileText} label={tso.text} hint={tso.textHint} onChoose={sendText} />}
              {what.files.length > 0 && (
                <Choice
                  icon={Paperclip}
                  label={tso.attachments}
                  hint={tso.attachmentsHint(what.files.length)}
                  onChoose={() => {
                    setProblem('')
                    setStep('files')
                  }}
                />
              )}
            </ul>
          ) : (
            <div key="files" className="flex min-w-0 flex-col gap-2">
              {list.search && <ListSearch value={list.query} onChange={list.setQuery} label={tso.search} />}
              <ul aria-label={tso.attachments} className="flex flex-col">
                {list.shown.map((f) => (
                  <li key={f.path}>
                    <label className="flex min-h-11 items-center gap-3 rounded-md px-1 py-1 text-sm hover:bg-muted">
                      <Checkbox
                        checked={picked.includes(f.path)}
                        disabled={busy || (full && !picked.includes(f.path))}
                        onChange={(e) => toggle(f.path, e.target.checked)}
                      />
                      <span className="min-w-0 flex-1 break-all">{f.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <ListEnd none={list.none} next={list.next} onMore={list.showMore} />
              {/* In view wherever the list is scrolled to: the boxes that can no longer be ticked are all over it. */}
              <div className="sticky bottom-0 bg-popover">
                <Reveal open={full}>
                  <p className="py-1 text-sm text-muted-foreground">{tso.tooMany(FILES_MAX)}</p>
                </Reveal>
              </div>
            </div>
          )}
        </Steps>
        <Reveal open={problem !== ''}>
          <p role="alert" className="pt-3 text-sm text-destructive">
            {problem}
          </p>
        </Reveal>
      </div>
    </ResponsiveDialog>
  )
}
