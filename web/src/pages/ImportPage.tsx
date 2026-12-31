// Bring Markdown files into the space as pages: one or more .md files, or one
// .zip of files and folders. Several .md files are sent one after another, each
// as its own request, and their reports are added up.

import { fileTooLargeText } from '@/lib/fileTooLarge'
import { useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react'
import { isSettingsHop } from '@/components/settings/useSettings'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, FileText, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError, currentUserId } from '@/api/client'
import { useNoConsole } from '@/api/admin'
import { invalidateListings, useActiveSpace, useSession, useSpaceApiOf, useSpaces } from '@/api/hooks'
import { byLinkOnly, canWrite } from '@/lib/permissions'
import { can } from '@/lib/access'
import { LeftOut, useLeftOut } from '@/components/import/LeftOut'
import { SkippedList } from '@/components/import/SkippedList'
import type { ImportReport } from '@/api/types'
import { Field, FormMessage } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { IMPORT_COLUMN } from '@/components/layout/frames'
import { LeaveQuestion } from '@/components/layout/LeaveQuestion'
import { RouteSkeleton } from '@/components/skeletons'
import { PageHeading } from '@/components/layout/PageHeading'
import { BarTitle } from '@/components/layout/BarTitle'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/button'
import { formatBytes } from '@/lib/bytes'
import { checkFolderPath } from '@/lib/folders'
import { addReports, classifyFiles, emptyReport, mergeFiles } from '@/lib/importFiles'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { useMaxImport } from '@/lib/useMaxImport'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { CARD_EDGE } from '@/lib/density'
import { calledOff, patiently } from '@/lib/patiently'
import { Reveal, Rows, Swap } from '@/components/ui/motion'

export default function ImportPage() {
  const heading = useRef<HTMLHeadingElement>(null)
  const { space = '' } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const client = useSpaceApiOf(space)
  const session = useSession().data
  const noConsole = useNoConsole()
  const spaces = useSpaces()
  // The space in use, which for an administrator may be one they are not a member of.
  const { spaces: usable, resolving } = useActiveSpace()
  const current = usable.find((s) => s.id === space)
  const maxImport = useMaxImport()
  useDocumentTitle(`${current ? t.import.pageTitle(current.name) : t.import.title} · ${t.appName}`)

  const [files, setFiles] = useState<File[]>([])
  const [folder, setFolder] = useState(params.get('folder') ?? '')
  const [dragging, setDragging] = useState(false)
  const [running, setRunning] = useState<{ at: number; of: number } | null>(null)
  const [error, setError] = useState('')
  const [report, setReport] = useState<{ total: ImportReport; folder: string } | null>(null)
  // The report of the files that went through before a failure.
  const [partial, setPartial] = useState<ImportReport | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const abort = useRef<AbortController | null>(null)
  // The server asked to wait before it takes the file.
  const [waiting, setWaiting] = useState(false)
  // Canceled: the file on its way still arrives, and no other is sent. (So a single one is canceled only while it waits.)
  const [canceling, setCanceling] = useState(false)
  const cancel = useRef<AbortController | null>(null)
  // Leaving in the middle would stop the import after some of the files: closing the tab, going elsewhere in the app
  // and signing out ask first. A page that the app takes away without asking says that the import was interrupted.
  const busyRef = useRef(false)
  const agreed = useRef(false)
  useEffect(() => {
    const owner = currentUserId()
    return () => {
      // Another person who signed in in another tab is not told of it.
      const now = currentUserId()
      const theirs = now === null || now === owner
      if (busyRef.current && !agreed.current && theirs)
        toast.error(t.import.interrupted, { id: 'import-interrupted', duration: Infinity, closeButton: true })
      abort.current?.abort()
      cancel.current?.abort()
    }
  }, [])
  useEffect(() => {
    busyRef.current = running !== null
  }, [running])
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!busyRef.current || agreed.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])
  // Whatever is drawn, also while the space is read again in the middle of an import.
  const asking = (page: ReactNode) => (
    <>
      {page}
      <LeaveQuestion
        asks={running !== null}
        lost={() => (busyRef.current ? t.import.leaveWhileRunning : null)}
        leaves={(from, to) => !isSettingsHop(from, to)}
        agreed={agreed}
        onLeave={() => (agreed.current = true)}
      />
    </>
  )

  const leftOut = useLeftOut(files, current?.attachmentTypes)
  if (!session || resolving) return asking(<RouteSkeleton kind="import" />)
  if (spaces.isError && !spaces.data)
    return asking(
      <ErrorState
        place="list"
        error={spaces.error}
        message={spaces.error.message}
        onRetry={() => void spaces.refetch()}
      />,
    )
  if (!current) return asking(<NotFoundPage message={t.editor.spaceMissing} />)
  // An import makes pages; who has the space by its link alone has no route for it.
  if (byLinkOnly(current)) return asking(<NotFoundPage message={t.editor.spaceMissing} />)
  if (!canWrite(current)) return asking(<NotFoundPage message={t.permissions.readOnlyNote} />)

  const picked = classifyFiles(files)
  const pickError = picked.kind === 'error' ? (picked.error === 'zipAlone' ? t.import.zipAlone : t.import.oneZip) : ''
  const ignoredNote = picked.ignored.length ? t.import.notImportable(t.fmt.list(picked.ignored)) : ''
  const busy = running !== null
  // Only what can be sent is listed and counted; the rest is named in the note.
  const listed = files.filter((f) => !picked.ignored.includes(f.name))

  const add = (list: FileList | File[] | null) => {
    if (!list || busy) return
    // A copy now: the input's own list is emptied right after, and a drop's is gone once the event ends.
    const added = Array.from(list)
    setFiles((prev) => mergeFiles(prev, added))
    setReport(null)
    setPartial(null)
    setError('')
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    add(e.dataTransfer.files)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (picked.kind === 'none' || picked.kind === 'error')
      return setError(picked.kind === 'error' ? pickError : t.import.noFiles)
    let target = ''
    // Nothing, or only slashes, is the root.
    if (folder.replace(/[\s/]/g, '') !== '') {
      const checked = checkFolderPath(folder)
      if ('error' in checked) return setError(checked.error)
      target = checked.path
    }
    const send = picked.kind === 'zip' ? [picked.file] : picked.files
    // Checked here so a file the server would refuse is not sent at all.
    const big = maxImport === undefined ? undefined : send.find((f) => f.size > maxImport)
    if (big && maxImport !== undefined)
      return setError(t.import.tooLarge(big.name, formatBytes(big.size), formatBytes(maxImport)))

    setError('')
    setReport(null)
    setPartial(null)
    agreed.current = false
    const ctl = new AbortController()
    abort.current = ctl
    const stop = new AbortController()
    cancel.current = stop
    setCanceling(false)
    let total = emptyReport()
    let done = 0
    let unknown = false
    try {
      for (const file of send) {
        if (stop.signal.aborted) throw new DOMException('Canceled.', 'AbortError')
        setRunning({ at: done + 1, of: send.length })
        const report = await patiently(
          async () => {
            setWaiting(false)
            try {
              return await client.importMarkdown(file, { folder: target, name: file.name }, ctl.signal)
            } catch (e) {
              setWaiting(e instanceof ApiError && e.status === 429)
              throw e
            }
          },
          { signal: stop.signal, tries: Infinity },
        )
        total = addReports(total, report)
        done++
      }
      setReport({ total, folder: target })
      setFiles([])
    } catch (err) {
      // The page was left.
      if (ctl.signal.aborted) return
      const canceled = calledOff(err)
      const tooBig = fileTooLargeText(err)
      const why = err instanceof Error ? err.message : ''
      // No answer came: it may have been imported, so it is not said to have failed, and the lists are read again.
      unknown = err instanceof ApiError && err.lost === 'unknown'
      const text = tooBig ?? (unknown ? why : t.fmt.labeled(t.import.failed, why))
      if (!canceled) setError(done > 0 ? `${text} ${t.import.failedAfter(done, send.length)}` : text)
      // What the files before it brought (and left out) is still shown.
      if (done > 0) setPartial(total)
      // What was imported before the failure is already there: those files leave
      // the list, so trying again does not import them a second time.
      if (done > 0) {
        const sent = send.slice(0, done)
        setFiles((prev) => prev.filter((f) => !sent.includes(f)))
      }
    } finally {
      setRunning(null)
      if (done > 0 || unknown) void invalidateListings(qc, space)
    }
  }

  const urls = spaceUrls(space)

  return asking(
    <>
      <TopBar>
        <BarTitle icon={PAGE_ICONS.import} of={heading}>
          {t.import.title}
        </BarTitle>
      </TopBar>
      <div className={`${IMPORT_COLUMN} space-y-6`}>
        <PageHeading ref={heading}>{t.import.title}</PageHeading>
        <Swap on={report ? 'done' : 'form'}>
          {report ? (
            <ImportDone
              report={report.total}
              onOpen={() => navigate(report.folder ? urls.folder(report.folder) : urls.recent())}
              folder={report.folder}
              onAgain={() => setReport(null)}
            />
          ) : (
            <form className="flex flex-col gap-5" onSubmit={(e) => void submit(e)} noValidate>
              <p className="text-sm text-muted-foreground">{t.import.intro}</p>
              <div className="grid gap-1.5">
                <span id="import-files" className="text-sm font-medium">
                  {t.import.filesLabel}
                </span>
                <div
                  aria-labelledby="import-files"
                  onDragOver={(e) => {
                    e.preventDefault()
                    if (!busy) setDragging(true)
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={onDrop}
                  className={`flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center text-sm transition-colors ${dragging ? 'border-brand bg-brand/5' : 'border-input'} ${busy ? 'opacity-60' : ''}`}
                >
                  <Upload className="size-5 text-muted-foreground" />
                  {dragging ? (
                    <p>{t.import.dropRelease}</p>
                  ) : (
                    <p className="text-muted-foreground">
                      {t.import.drop}{' '}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => input.current?.click()}
                        className="font-medium text-foreground underline underline-offset-2 disabled:no-underline"
                      >
                        {t.import.choose}
                      </button>
                    </p>
                  )}
                  <input
                    ref={input}
                    type="file"
                    multiple
                    hidden
                    accept=".md,.markdown,.zip"
                    onChange={(e) => {
                      add(e.target.files)
                      // The same file can be chosen again after it was cleared.
                      e.target.value = ''
                    }}
                  />
                </div>
              </div>

              <Reveal open={files.length > 0}>
                <div className="grid gap-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{t.import.chosen(listed.length)}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => (setFiles([]), setPartial(null))}
                      className="underline underline-offset-2 disabled:no-underline"
                    >
                      {t.import.clear}
                    </button>
                  </div>
                  <Rows className="max-h-40 divide-y divide-border/60 overflow-y-auto rounded-md border text-sm">
                    {listed.map((f, i) => (
                      <li
                        key={`${f.name}:${f.size}:${f.lastModified}:${i}`}
                        className={`flex items-center gap-2 px-3 py-1.5 ${CARD_EDGE}`}
                      >
                        <FileText className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">{f.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {formatBytes(f.size)}
                        </span>
                      </li>
                    ))}
                  </Rows>
                  {ignoredNote && <p className="pb-fade text-xs text-muted-foreground">{ignoredNote}</p>}
                </div>
              </Reveal>

              <Reveal open={leftOut.length > 0}>
                {leftOut.length > 0 && (
                  <LeftOut
                    names={leftOut}
                    rule={current.attachmentTypes!}
                    mayChange={!noConsole && can(session.user, 'tenant.settings.write')}
                  />
                )}
              </Reveal>

              <Field
                label={t.import.folderLabel}
                help={t.import.folderHelp}
                placeholder={t.import.folderPlaceholder}
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
              />

              <Reveal open={!!(error || pickError)}>
                <FormMessage>{error || pickError}</FormMessage>
              </Reveal>
              <Reveal open={!!partial}>
                {partial && (
                  <div className="grid gap-2">
                    <p className="text-sm text-muted-foreground">{t.import.totals(partial.pages, partial.files)}</p>
                    <SkippedList report={partial} />
                  </div>
                )}
              </Reveal>
              <Reveal open={!!running}>
                {running && (
                  <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Spinner />
                    {running.of > 1 ? t.import.progress(running.at, running.of) : t.import.progressOne}
                  </p>
                )}
              </Reveal>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" busy={busy && t.import.running} disabled={files.length === 0}>
                  {leftOut.length > 0 ? t.import.leftOut.start : t.import.start}
                </Button>
                {running && (running.of > 1 || waiting) && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={canceling}
                    onClick={() => (setCanceling(true), cancel.current?.abort())}
                  >
                    {t.import.cancel}
                  </Button>
                )}
              </div>
            </form>
          )}
        </Swap>
      </div>
    </>,
  )
}

function ImportDone({
  report,
  folder,
  onOpen,
  onAgain,
}: {
  report: ImportReport
  folder: string
  onOpen: () => void
  onAgain: () => void
}) {
  return (
    <div className="grid gap-4">
      <div role="status" className={`flex items-start gap-3 rounded-lg border p-4 ${CARD_EDGE}`}>
        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-brand" />
        <div className="grid gap-1">
          <h2 className="text-sm font-medium">{t.import.doneTitle}</h2>
          <p className="text-sm text-muted-foreground">{t.import.totals(report.pages, report.files)}</p>
        </div>
      </div>
      <SkippedList report={report} />
      <div className="flex flex-wrap gap-2">
        <Button onClick={onOpen}>{folder ? t.import.openFolder : t.import.openPages}</Button>
        <Button variant="outline" onClick={onAgain}>
          {t.import.another}
        </Button>
      </div>
    </div>
  )
}
