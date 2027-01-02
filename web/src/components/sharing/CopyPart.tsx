// "Send a copy" of the Share dialog (docs/design/apps.md §7.11): the page as a PDF, as a file or as text, or files of
// it. A way is chosen among the rows, and what can be done with it stands in the foot: the system's sheet where there is
// one, a download, the print view. Where nothing may leave as a copy (lib/sendOut noCopies), the part says only why.

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileCode2, FileText, FileType2, Paperclip, Text, type LucideIcon } from 'lucide-react'
import { ApiError, exportUrl, spaceApi } from '@/api/client'
import type { SpaceInfo } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Choice, problemText } from '@/components/export/ExportChoices'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { Reveal, Swap } from '@/components/ui/motion'
import { formatBytes } from '@/lib/bytes'
import { isShownName } from '@/lib/fileTypes'
import { forceLight, printReady } from '@/lib/printReady'
import {
  canSendOut,
  cutName,
  failureWords,
  FILES_MAX,
  fileName,
  noCopies,
  noCopiesWords,
  rectOf,
  sendOut,
  sendsFiles,
  textToSend,
  type Attachment,
} from '@/lib/sendOut'
import { printsHere, type ShareOut } from '@/lib/shell'
import { t } from '@/i18n'
import { tso } from '@/i18n/sendOut'
import { LayerFoot } from '@/components/ui/layerHead'

export interface PageCopy {
  space: string
  page: string
  // The page's title, '' for none.
  title: string
  // The text of the body as it is on screen, unsaved changes too.
  readMarkdown: () => string
  // Changes that are not saved: the server's exports lack them.
  unsaved: boolean
  // The files the page's text shows or links to, where they can be sent.
  files: Attachment[]
  // Whether the shell makes a PDF of what is shown (not of a page in a peek: the page under it is shown too).
  sheetPdf: boolean
  onPrint: () => void
}

export type CopyFormat = 'pdf' | 'md' | 'html' | 'text'

interface Row {
  id: CopyFormat
  icon: LucideIcon
  label: string
  hint: string
}

// A file of the server's that could not be planned: without a connection that is all there is to say.
const planProblem = (e: unknown, page: string) =>
  e instanceof ApiError && e.lost && !e.answered ? tso.why.offline : problemText(e, { page })

export function CopyPart({
  what,
  space,
  format,
  onFormat,
  picked,
  returned,
  onFiles,
  busy,
  onBusy,
  onClose,
}: {
  what: PageCopy
  space: SpaceInfo
  format: CopyFormat | undefined
  onFormat: (format: CopyFormat) => void
  // How many attachments are ticked.
  picked: number
  // Back from the step for the attachments: the focus returns to their row.
  returned: boolean
  onFiles: () => void
  busy: boolean
  onBusy: (busy: boolean) => void
  onClose: () => void
}) {
  const forbidden = noCopies(space)
  const rows: Row[] = []
  if (what.sheetPdf) rows.push({ id: 'pdf', icon: FileType2, label: 'PDF', hint: tso.pdfHint })
  else if (printsHere()) rows.push({ id: 'pdf', icon: FileType2, label: t.exporting.print, hint: tso.pdfHint })
  rows.push(
    { id: 'md', icon: FileText, label: t.exporting.markdown, hint: t.exporting.markdownHint },
    { id: 'html', icon: FileCode2, label: t.exporting.html, hint: t.exporting.htmlHint },
  )
  if (canSendOut()) rows.push({ id: 'text', icon: Text, label: tso.text, hint: tso.textHint })
  const at = forbidden ? undefined : (rows.find((r) => r.id === format) ?? rows[0])?.id
  const [problem, setProblem] = useState('')
  const file = at === 'md' || at === 'html' ? at : null
  // Asked as soon as it is chosen, so that the download is a plain link under the press. The answer is kept by the
  // format: an older one never sets the link of a newer choice.
  const plan = useQuery({
    queryKey: ['page-copy', what.space, what.page, file],
    queryFn: ({ signal }) => spaceApi(what.space).exportPlan({ page: what.page }, file!, signal),
    enabled: file !== null,
    retry: false,
    gcTime: 0,
  })
  const ready = file && plan.data?.mode === 'stream' ? plan.data : null
  const refusal = !file
    ? ''
    : plan.error
      ? planProblem(plan.error, what.page)
      : plan.data && plan.data.mode !== 'stream'
        ? t.exporting.tooLarge(plan.data.files)
        : ''
  const href = file ? exportUrl(what.space, { page: what.page }, file) : ''

  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (returned) root.current?.querySelector<HTMLElement>(`[data-choice="${tso.attachments}"]`)?.focus()
  }, [returned])

  const open = async (out: ShareOut, failed: string) => {
    const failure = await sendOut(out)
    if (!failure) return onClose()
    setProblem(failureWords(failed, failure))
  }
  const send = async (el: HTMLElement) => {
    const where = rectOf(el)
    const { title } = what
    const name = title || t.editor.untitled
    setProblem('')
    // Nothing is waited for before the sheet of a text: a browser opens it for the press alone.
    if (at === 'text') {
      const made = textToSend(title, what.readMarkdown())
      if ('problem' in made) return setProblem(made.problem)
      return open({ title, text: made.text, at: where }, tso.failed)
    }
    onBusy(true)
    try {
      if (ready)
        return await open(
          {
            title,
            files: [{ path: href, name: fileName(name, ready.type === 'application/zip' ? 'zip' : file!) }],
            at: where,
          },
          tso.filesFailed,
        )
      // The shell prints what is shown into a file: the page is made ready as for paper, and stays so until it answers.
      const restore = forceLight()
      try {
        // A diagram draws itself again for the light colors: after that turn there is something to wait for.
        await new Promise<void>((done) => setTimeout(done, 0))
        await printReady(document.querySelector('[data-slot="sidebar-inset"]') ?? document.body)
        await open({ title, pdf: { name: fileName(name, 'pdf') }, at: where }, tso.filesFailed)
      } finally {
        restore()
      }
    } finally {
      onBusy(false)
    }
  }

  if (forbidden)
    return (
      <div ref={root} data-slot="copy-part" className="flex min-w-0 flex-1 flex-col gap-3">
        <p data-slot="no-copies" className="text-sm text-muted-foreground">
          {noCopiesWords()}
        </p>
      </div>
    )

  const printView = at === 'pdf' && !what.sheetPdf
  // The sheet takes text, a PDF of its own making and, in a shell that sends files, the server's.
  const sends = at === 'text' || (at === 'pdf' ? what.sheetPdf : file !== null && sendsFiles())
  const said = problem || refusal
  return (
    <div ref={root} data-slot="copy-part" className="flex min-w-0 flex-1 flex-col gap-3">
      <p className="text-xs text-muted-foreground">{tso.copyNote}</p>
      <ul aria-label={tso.choices} className="flex flex-col gap-(--press-gap)">
        {rows.map((r) => (
          <Choice
            key={r.id}
            icon={r.icon}
            label={r.label}
            hint={r.id === file && ready ? `${r.hint} · ${formatBytes(ready.bytes)}` : r.hint}
            selected={at === r.id}
            onChoose={() => {
              if (busy) return
              setProblem('')
              onFormat(r.id)
            }}
          />
        ))}
        {what.files.length > 0 && (
          <Choice
            icon={Paperclip}
            label={tso.attachments}
            hint={picked > 0 ? tso.picked(picked) : tso.attachmentsHint(what.files.length)}
            opens
            onChoose={() => !busy && onFiles()}
          />
        )}
      </ul>
      {what.unsaved && <p className="text-xs text-muted-foreground">{tso.savedOnly}</p>}
      <Reveal open={said !== ''}>
        <p role="alert" className="text-sm text-destructive">
          {said}
        </p>
      </Reveal>
      <LayerFoot data-slot="share-dialog-footer" className="mt-auto grid min-w-0">
        <Swap on={printView ? 'print' : sends && file ? 'both' : sends ? 'send' : 'file'}>
          <div className="dialog-foot">
            {file && (
              <Button
                type="button"
                variant={sends ? 'outline' : 'default'}
                className={sends ? 'mr-auto' : ''}
                disabled={!ready}
                nativeButton={!ready}
                render={ready ? <a href={href} download data-export-download /> : undefined}
              >
                {t.exporting.download}
              </Button>
            )}
            {printView && (
              <Button
                type="button"
                onClick={() => {
                  onClose()
                  what.onPrint()
                }}
              >
                {tso.printView}
              </Button>
            )}
            {sends && (
              <Button
                type="button"
                disabled={file !== null && !ready}
                busy={busy && tso.preparing}
                onClick={(e) => void send(e.currentTarget)}
              >
                {tso.send}
              </Button>
            )}
          </div>
        </Swap>
      </LayerFoot>
    </div>
  )
}

// A name that wraps anywhere but in its extension: the dot, what follows and the letter before stay together.
function WholeEnd({ name }: { name: string }) {
  const at = name.lastIndexOf('.') - 1
  if (at < 1 || name.length - at > 8) return name
  return (
    <>
      {name.slice(0, at)}
      <span className="whitespace-nowrap">{name.slice(at)}</span>
    </>
  )
}

// Which of the page's files to send: pictures and what else a page can show first, the other files behind a button.
export function CopyFiles({
  what,
  picked,
  onPick,
  onBack,
  onClose,
}: {
  what: PageCopy
  picked: string[]
  onPick: (change: (now: string[]) => string[]) => void
  onBack: () => void
  onClose: () => void
}) {
  const shown = what.files.filter((f) => isShownName(f.path))
  const others = what.files.filter((f) => !isShownName(f.path))
  // One search over both, there from ten files on.
  const from = what.files.length >= 10 ? 0 : Infinity
  const shownList = useLongList(shown, (f) => f.name, { first: 10, step: 50, from })
  const otherList = useLongList(others, (f) => f.name, { first: 10, step: 50, from })
  const [asked, setAsked] = useState(false)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => back.current?.focus(), [])
  const query = shownList.query
  const search = (q: string) => {
    shownList.setQuery(q)
    otherList.setQuery(q)
  }
  // The other files are listed where there is nothing else, where they are searched, and while one of them is picked.
  const othersOpen = shown.length === 0 || asked || query.trim() !== '' || others.some((f) => picked.includes(f.path))
  const full = picked.length >= FILES_MAX
  // All that is listed, drawn or not, as far as the number of files allows.
  const listed = [...shownList.found, ...(othersOpen ? otherList.found : [])].map((f) => f.path)
  const allPicked = listed.length > 0 && (full || listed.every((p) => picked.includes(p)))
  const send = async (el: HTMLElement) => {
    setProblem('')
    setBusy(true)
    const files = what.files.filter((f) => picked.includes(f.path))
    const failure = await sendOut({ title: what.title, files, at: rectOf(el) })
    setBusy(false)
    if (!failure) return onClose()
    setProblem(failureWords(tso.filesFailed, failure))
  }
  const rows = (files: readonly Attachment[], label: string) => (
    <ul aria-label={label} className="flex flex-col">
      {files.map((f) => (
        <li key={f.path}>
          <label className="flex min-h-11 items-center gap-3 rounded-md px-1 py-1 text-sm hover:bg-muted">
            <Checkbox
              checked={picked.includes(f.path)}
              disabled={busy || (full && !picked.includes(f.path))}
              onChange={(e) => {
                const on = e.target.checked
                onPick((now) => (on ? [...now, f.path] : now.filter((p) => p !== f.path)))
              }}
            />
            <span className="min-w-0 flex-1 break-all" title={f.name}>
              <WholeEnd name={cutName(f.name)} />
            </span>
          </label>
        </li>
      ))}
    </ul>
  )
  return (
    <div data-slot="copy-files" className="flex min-w-0 flex-col gap-3">
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug">{tso.attachments}</DialogTitle>
      </DialogHeader>
      {(shownList.search || otherList.search) && <ListSearch value={query} onChange={search} label={tso.search} />}
      <div className="flex min-w-0 flex-col">
        {what.files.length > 1 && (
          <label className="flex min-h-11 items-center gap-3 rounded-md px-1 py-1 text-sm hover:bg-muted">
            <Checkbox
              data-slot="send-all"
              checked={allPicked}
              indeterminate={picked.length > 0 && !allPicked}
              disabled={busy || listed.length === 0}
              onChange={(e) => {
                const on = e.target.checked
                onPick((now) => (on ? [...new Set([...now, ...listed])].slice(0, FILES_MAX) : []))
              }}
            />
            <span className="min-w-0 flex-1 font-medium">{tso.all}</span>
            <span className="text-muted-foreground tabular-nums">{tso.picked(picked.length)}</span>
          </label>
        )}
        {shown.length > 0 && (
          <>
            {rows(shownList.shown, tso.attachments)}
            <ListEnd none={false} next={shownList.next} onMore={shownList.showMore} />
          </>
        )}
        <Reveal open={!othersOpen && others.length > 0}>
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
            {rows(otherList.shown, tso.others)}
            <ListEnd none={false} next={otherList.next} onMore={otherList.showMore} />
          </div>
        </Reveal>
        <ListEnd
          none={(shownList.none || shown.length === 0) && (otherList.none || others.length === 0) && !!query}
          next={0}
          onMore={otherList.showMore}
        />
      </div>
      {/* In view wherever the list is scrolled to: the boxes that can no longer be ticked are all over it. */}
      <LayerFoot data-slot="share-dialog-footer" className="grid min-w-0">
        <Reveal open={full && problem === ''}>
          <p className="pb-3 text-sm text-muted-foreground">{tso.tooMany(FILES_MAX)}</p>
        </Reveal>
        <FormNotice className="mb-3">{problem}</FormNotice>
        <div className="dialog-foot">
          <Button ref={back} type="button" variant="outline" onClick={onBack}>
            {tso.back}
          </Button>
          <Button
            type="button"
            disabled={picked.length === 0}
            busy={busy && tso.preparing}
            onClick={(e) => void send(e.currentTarget)}
          >
            {tso.send}
          </Button>
        </div>
      </LayerFoot>
    </div>
  )
}
