import { isShownFile } from '@/lib/fileAddress'
import { useState } from 'react'
import { File, FileCode2, FileText, FileType2, Link2, Paperclip } from 'lucide-react'
import { exportUrl, spaceApi } from '@/api/client'
import { usePageSharing } from '@/api/pageSharing'
import { Choice, problemText } from '@/components/export/ExportChoices'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { Reveal, Steps } from '@/components/ui/motion'
import { formatBytes } from '@/lib/bytes'
import { linkToSend } from '@/lib/pageAddress'
import { forceLight, printReady } from '@/lib/printReady'
import { readableText } from '@/lib/readableText'
import { FILES_BYTES_MAX, FILES_MAX, fileName, sendable, sendOut, TEXT_MAX, type Attachment } from '@/lib/sendOut'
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
  // Whether the text and the page as a file may be sent (the organization lets the person export).
  text: boolean
  // Whether the shell takes files: then the page can be sent as one.
  asFile: boolean
  // Whether the shell makes a PDF of what is shown (not of a page in a peek: print shows the page under it).
  pdf: boolean
  // Changes that are not saved: the server's exports lack them.
  unsaved: boolean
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
  const [step, setStep] = useState<'choices' | 'formats' | 'files'>('choices')
  // The format being made.
  const [making, setMaking] = useState<'pdf' | 'md' | 'html' | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<string[]>(what.files.length === 1 ? [what.files[0]!.path] : [])
  const shown = what.files.filter((f) => isShownFile(f.path))
  const others = what.files.filter((f) => !isShownFile(f.path))
  // One search over both, there from ten files on.
  const from = what.files.length >= 10 ? 0 : Infinity
  const shownList = useLongList(shown, (f) => f.name, { first: 10, step: 50, from })
  const otherList = useLongList(others, (f) => f.name, { first: 10, step: 50, from })
  const [asked, setAsked] = useState(false)
  const query = shownList.query
  const search = (q: string) => {
    shownList.setQuery(q)
    otherList.setQuery(q)
  }
  // The other files are listed where there is nothing else, where they are searched, and while one of them is picked.
  const othersOpen = shown.length === 0 || asked || query.trim() !== '' || others.some((f) => picked.includes(f.path))

  const send = async (out: ShareOut, failed: string = tso.failed) => {
    setProblem('')
    setBusy(true)
    const failure = await sendOut(out)
    setBusy(false)
    if (!failure) return onClose()
    setProblem(failureWords(failed, failure))
  }
  // The server's export of the page, as "Export…" offers it, fetched by the shell.
  const sendExport = async (format: 'md' | 'html', at: ShareOut['at']) => {
    setProblem('')
    setMaking(format)
    setBusy(true)
    try {
      const plan = await spaceApi(what.space).exportPlan({ page: what.page }, format)
      if (plan.mode !== 'stream') return setProblem(t.exporting.tooLarge(plan.files))
      const path = exportUrl(what.space, { page: what.page }, format)
      const name = fileName(what.title || t.editor.untitled, plan.type === 'application/zip' ? 'zip' : format)
      await send({ title: what.title, files: [{ path, name }], at }, tso.filesFailed)
    } catch (e) {
      setProblem(problemText(e, { page: what.page }))
    } finally {
      setBusy(false)
      setMaking(null)
    }
  }
  // The shell prints what is shown into a file: the page is made ready as for paper, and stays so until it answers.
  const sendPdf = async (at: ShareOut['at']) => {
    setProblem('')
    setMaking('pdf')
    setBusy(true)
    const restore = forceLight()
    try {
      // A diagram draws itself again for the light colors: after that turn there is something to wait for.
      await new Promise<void>((done) => setTimeout(done, 0))
      await printReady(document.querySelector('[data-slot="sidebar-inset"]') ?? document.body)
      await send(
        { title: what.title, pdf: { name: fileName(what.title || t.editor.untitled, 'pdf') }, at },
        tso.filesFailed,
      )
    } finally {
      restore()
      setMaking(null)
    }
  }
  const back = () => {
    setProblem('')
    setStep('choices')
  }
  const go = (to: 'formats' | 'files') => {
    setProblem('')
    setStep(to)
  }
  const sendText = (at: HTMLElement) => {
    const made = textToSend(what)
    if ('problem' in made) return setProblem(made.problem)
    void send({ title: what.title, text: made.text, at: rectOf(at) })
  }
  const full = picked.length >= FILES_MAX
  const toggle = (path: string, on: boolean) =>
    setPicked((now) => (on ? [...now, path] : now.filter((p) => p !== path)))

  // All that is listed, drawn or not, as far as the number of files allows.
  const listed = [...shownList.found, ...(othersOpen ? otherList.found : [])].map((f) => f.path)
  const allPicked = listed.length > 0 && (full || listed.every((p) => picked.includes(p)))
  const pickAll = (on: boolean) => setPicked((now) => (on ? [...new Set([...now, ...listed])].slice(0, FILES_MAX) : []))

  const format = (id: 'pdf' | 'md' | 'html', icon: typeof File, label: string, hint: string) => (
    <Choice
      icon={icon}
      label={label}
      hint={hint}
      busy={making === id}
      onChoose={(at) => !busy && void (id === 'pdf' ? sendPdf(rectOf(at)) : sendExport(id, rectOf(at)))}
    />
  )
  const rows = (shown: Attachment[], label: string) => (
    <ul aria-label={label} className="flex flex-col">
      {shown.map((f) => (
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
  )

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && onClose()}
      // (The page stays ready for paper until the shell has its file.)
      busy={making === 'pdf'}
      title={tso.title}
      footer={
        step === 'formats' ? (
          <Button type="button" variant="outline" disabled={busy} onClick={back}>
            {tso.back}
          </Button>
        ) : step === 'files' ? (
          <>
            <Button type="button" variant="outline" onClick={back}>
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
        <Steps step={step} depth={step === 'choices' ? 0 : 1} className="flex min-w-0 flex-col">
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
              {what.text && what.asFile && (
                <Choice
                  icon={File}
                  label={tso.file}
                  hint={what.pdf ? tso.fileHint : tso.fileHintNoPdf}
                  onChoose={() => go('formats')}
                />
              )}
              {what.files.length > 0 && (
                <Choice
                  icon={Paperclip}
                  label={tso.attachments}
                  hint={tso.attachmentsHint(what.files.length)}
                  onChoose={() => go('files')}
                />
              )}
            </ul>
          ) : step === 'formats' ? (
            <div key="formats" className="flex min-w-0 flex-col gap-2">
              <ul aria-label={tso.file} className="flex flex-col gap-(--press-gap)">
                {what.pdf && format('pdf', FileType2, 'PDF', tso.pdfHint)}
                {format('md', FileText, t.exporting.markdown, t.exporting.markdownHint)}
                {format('html', FileCode2, t.exporting.html, t.exporting.htmlHint)}
              </ul>
              {what.unsaved && <p className="text-sm text-muted-foreground">{tso.savedOnly}</p>}
            </div>
          ) : (
            <div key="files" className="flex min-w-0 flex-col gap-2">
              {shownList.search || otherList.search ? (
                <ListSearch value={query} onChange={search} label={tso.search} />
              ) : null}
              {what.files.length > 1 && (
                <label className="flex min-h-11 items-center gap-3 rounded-md px-1 py-1 text-sm hover:bg-muted">
                  <Checkbox
                    data-slot="send-all"
                    checked={allPicked}
                    indeterminate={picked.length > 0 && !allPicked}
                    disabled={busy || listed.length === 0}
                    onChange={(e) => pickAll(e.target.checked)}
                  />
                  <span className="min-w-0 flex-1 font-medium">{tso.all}</span>
                  <span className="text-muted-foreground tabular-nums">{tso.picked(picked.length)}</span>
                </label>
              )}
              {shown.length > 0 && (
                <>
                  {rows(shownList.shown as Attachment[], tso.attachments)}
                  <ListEnd none={false} next={shownList.next} onMore={shownList.showMore} />
                </>
              )}
              <Reveal open={!othersOpen}>
                <Button
                  type="button"
                  variant="ghost"
                  className="-ml-1.5 text-muted-foreground"
                  onClick={() => setAsked(true)}
                >
                  {tso.otherFiles(others.length)}
                </Button>
              </Reveal>
              <Reveal open={othersOpen && others.length > 0}>
                <div className="flex min-w-0 flex-col gap-2">
                  {rows(otherList.shown as Attachment[], tso.others)}
                  <ListEnd none={false} next={otherList.next} onMore={otherList.showMore} />
                </div>
              </Reveal>
              <ListEnd
                none={(shownList.none || shown.length === 0) && (otherList.none || others.length === 0) && !!query}
                next={0}
                onMore={otherList.showMore}
              />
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
