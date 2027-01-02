import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { EditorContent, useEditor } from '@tiptap/react'
import { Printer } from 'lucide-react'
import { ApiError, isNewer } from '@/api/client'
import { pageReadAfter, pageReadMark, usePage, useTypes, useActiveSpace } from '@/api/hooks'
import type { Page } from '@/api/types'
import { PageFallback } from '@/components/common'
import { coverOf } from '@/components/editor/coverOf'
import { CodeBlockWithView } from '@/components/editor/code/codeBlock'
import { MathBlockWithView, MathInlineWithView } from '@/components/editor/math/mathExtensions'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { PageIcon } from '@/components/icons/PageIcon'
import { RowMenuButton } from '@/components/layout/AppMenuButton'
import { Button } from '@/components/ui/button'
import { fieldsOf } from '@/editor/saveController'
import { createExtensions, markdownToDoc } from '@/markdown'
import { forReading } from '@/markdown/kept'
import { useWatchedPicture } from '@/hooks/use-watched-picture'
import { addressToUrl } from '@/lib/fileAddress'
import { usePageStyle } from '@/lib/icons/useStyles'
import { pageWidthOf, type PageWidth } from '@/lib/pageWidth'
import { showValue } from '@/lib/pageTypes'
import { canPrint, forceLight, printReady } from '@/lib/printReady'
import { noCopies, noCopiesWords } from '@/lib/sendOut'
import { inPhoneApp, printPage } from '@/lib/shell'
import { usePublicPageAddress } from '@/lib/publicAddress'
import { spaceUrls } from '@/lib/urls'
import { useTitleBar, useTitleRow } from '@/lib/titleBar'
import { t } from '@/i18n'

// The print view of a page (`/s/{space}/p/{id}/print`): the page as a reader sees it, with nothing of the app around it,
// and the browser's print dialog opened once everything is drawn. The same tab: a window opened by a script is blocked on
// a phone. The bar on top (not printed) prints again and goes back: an installed web app on iOS may not print at all, and
// then the bar says to open the page in Safari. Its colors are light whatever the theme, and the sheet's own rules are
// the `@media print` block of index.css.
// The column on the screen, as the page's width gives it (the same as the page's own); on paper every width is the
// printable width (index.css).
const COLUMN: Record<PageWidth, string> = {
  standard: 'max-w-[39rem] max-md:max-w-none',
  wide: 'max-w-[52rem] max-md:max-w-none',
  full: 'max-w-none',
}

export default function PrintPage() {
  const { space = '', id = '' } = useParams()
  const query = usePage(space, id)
  // The page as the cache holds it may have been read before this view opened (the editor left it there, and the person
  // typed on since): only a read that began after the view opened counts, as in the editor (EditorHost, useFreshPage).
  const [mark] = useState(pageReadMark)
  const data = query.data
  const fresh = data && pageReadAfter(data, mark) ? data : null
  const stale = !!data && !fresh
  const { refetch } = query
  useEffect(() => {
    if (stale) void refetch()
  }, [stale, refetch])
  if (fresh) {
    // What the person sees when they open the page: their own draft when they have one, else the file.
    const draft = fresh.draft && !fresh.draft.stale ? fresh.draft : null
    const page = draft ? { ...fresh, meta: draft.meta, body: draft.body } : fresh
    return <Sheet key={fresh.id} space={space} page={page} savedOnly={!!fresh.draft?.stale} />
  }
  if (query.isError && !query.isFetching) {
    // A page that is not there is the not-found page, with its way out.
    if (query.error instanceof ApiError && query.error.status === 404)
      return <NotFoundPage message={t.editor.notFound} />
    return <Failed space={space} id={id} error={query.error} onRetry={() => void refetch()} />
  }
  return <PageFallback />
}

// A page that cannot be read: why, a way back to the page (or the space, when the page is not to be had), and Retry only
// for what can pass (a request that did not get through, a server that failed).
function Failed({ space, id, error, onRetry }: { space: string; id: string; error: Error; onRetry: () => void }) {
  const refused = error instanceof ApiError && error.status >= 400 && error.status < 500
  const urls = spaceUrls(space)
  return (
    <div data-slot="print-error" className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-24 text-center">
      <p className="text-sm text-muted-foreground">{t.fmt.labeled(t.exporting.loadFailed, error.message)}</p>
      <div className="flex gap-2">
        <Link
          to={refused ? urls.home() : urls.page(id)}
          replace
          className="inline-flex h-8 items-center rounded-md border px-3 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 touch-hit"
        >
          {t.exporting.back}
        </Link>
        {!refused && !isNewer(error) && (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {t.list.retry}
          </Button>
        )}
      </div>
    </div>
  )
}

function Sheet({ space, page, savedOnly }: { space: string; page: Page; savedOnly: boolean }) {
  const navigate = useNavigate()
  const sheet = useRef<HTMLDivElement>(null)
  // In a window without a title bar the bar is the window's top row: the menu is in its corner, and the tools stay in the
  // paper's column where the corner and the controls leave it (titlebar.css).
  const titleRow = useTitleRow()
  const isRow = titleRow['data-titlebar-row'] === ''
  const covered = useTitleBar().banner
  const [ready, setReady] = useState(false)
  const [printable] = useState(canPrint)
  // The fields of the page's type are read on their own: printing waits for them as for a picture.
  const types = useTypes(!!page.effectiveType)
  const fieldsAwaited = !!page.effectiveType && types.isPending && types.fetchStatus !== 'idle'
  // Where no copy may leave, the view says so in place of the page, which is not drawn: there is nothing to print.
  const forbidden = noCopies(useActiveSpace().spaces.find((s) => s.id === space))
  const title = typeof page.meta.title === 'string' && page.meta.title.trim() !== '' ? page.meta.title.trim() : ''
  const subtitle = typeof page.meta.subtitle === 'string' ? page.meta.subtitle.trim() : ''
  const width: PageWidth = pageWidthOf(page.meta) ?? 'standard'

  // Light for the paper, and the page's name as the name of the file a "Save as PDF" proposes.
  useEffect(() => {
    const restore = forceLight()
    const was = document.title
    document.title = title || t.editor.untitled
    return () => {
      restore()
      document.title = was
    }
  }, [title])

  const [extensions] = useState(() =>
    createExtensions({
      linkOpensOnClick: false,
      resolveImageSrc: (src) => addressToUrl(space, page.folder, src),
      codeBlock: CodeBlockWithView,
      mathInline: MathInlineWithView,
      mathBlock: MathBlockWithView,
    }),
  )
  const content = useMemo(() => forReading(markdownToDoc(page.body)), [page.body])
  const editor = useEditor({
    extensions,
    content,
    editable: false,
    editorProps: { attributes: { class: 'pb-prose', 'aria-label': t.editor.bodyLabel } },
  })

  // Print once, when the page is complete (or the wait is over). Not again if the effect runs twice (development) or the
  // editor is replaced: the bar prints again by hand.
  const started = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])
  useEffect(() => {
    if (!editor || started.current || !sheet.current) return
    started.current = true
    const root = sheet.current
    // The first look at the page is after its views have mounted.
    void new Promise<void>((r) => setTimeout(r, 0))
      .then(() => printReady(root))
      .then(() => {
        if (!alive.current) return
        setReady(true)
        if (printable) void printPage()
      })
  }, [editor, printable])

  // One step back when the app has history (the page the person came from, as it was left); else to the page.
  const back = () => {
    const step = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (step > 0) void navigate(-1)
    else void navigate(spaceUrls(space).page(page.id), { replace: true })
  }
  const [copied, setCopied] = useState<'' | 'done' | 'failed'>('')
  const address = usePublicPageAddress()
  const copyLink = (link: string) =>
    void navigator.clipboard.writeText(link).then(
      () => setCopied('done'),
      () => setCopied('failed'),
    )
  const cover = coverOf(page.meta)

  return (
    <div data-slot="print-view" data-width={width} className="pb-print min-h-svh bg-background text-foreground">
      <div
        data-slot="print-bar"
        role="region"
        aria-label={t.exporting.printBar}
        className="pb-print-bar sticky top-0 z-10 border-b bg-background/95 backdrop-blur"
        {...titleRow}
      >
        {isRow && !covered && (
          <RowMenuButton className="absolute top-[calc((var(--top-row)-2.25rem)/2)] left-[max(0.75rem,var(--row-l))]" />
        )}
        <div
          data-slot="print-tools"
          className={`mx-auto flex flex-wrap items-center gap-2 px-5 py-2 ${isRow ? 'min-h-(--top-row)' : ''} ${COLUMN[width]}`}
        >
          <Button type="button" variant="outline" size="sm" onClick={back}>
            {t.exporting.back}
          </Button>
          {/* (A phone's web view prints nothing by itself: without its shell there is only the export, and no browser to
              open a copied link in.) */}
          {!forbidden && (printable || !inPhoneApp()) && (
            <Button type="button" size="sm" busy={fieldsAwaited && !ready} onClick={() => void printPage()}>
              <Printer aria-hidden="true" />
              {t.exporting.printAction}
            </Button>
          )}
          {!forbidden && !ready && printable && (
            <span role="status" className="text-xs text-muted-foreground">
              {t.exporting.preparing}
            </span>
          )}
          {forbidden && (
            <p data-slot="print-forbidden" className="basis-full text-sm text-muted-foreground">
              {noCopiesWords()}
            </p>
          )}
          {!forbidden && savedOnly && (
            <span data-slot="print-saved" className="text-xs text-muted-foreground">
              {t.exporting.savedVersion}
            </span>
          )}
          {!forbidden && !printable && (
            <div className="flex basis-full flex-wrap items-center gap-2">
              <p data-slot="print-unavailable" className="text-xs text-muted-foreground">
                {inPhoneApp() ? t.exporting.unavailableInApp : t.exporting.unavailable}
              </p>
              {address !== null && !inPhoneApp() && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-slot="print-copy-link"
                  onClick={() => copyLink(address)}
                >
                  {copied === 'done'
                    ? t.exporting.copied
                    : copied === 'failed'
                      ? t.exporting.copyFailed
                      : t.exporting.copyLink}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      {!forbidden && (
        <div
          ref={sheet}
          data-slot="print-sheet"
          className={`pb-print-sheet mx-auto w-full px-5 pt-8 pb-16 ${COLUMN[width]}`}
        >
          {cover && <Cover src={addressToUrl(space, page.folder, cover)} />}
          <header className="pb-print-head">
            <HeadIcon page={page} />
            {title !== '' && <h1 className="pb-title mt-1 [overflow-wrap:anywhere]">{title}</h1>}
            {subtitle !== '' && <p className="pb-subtitle mt-1">{subtitle}</p>}
            <Properties page={page} />
            {fieldsAwaited && <span data-asking hidden />}
          </header>
          {editor && <EditorContent editor={editor} />}
        </div>
      )}
    </div>
  )
}

// The cover across the top of the first sheet; a picture that cannot be loaded leaves no hole.
function Cover({ src }: { src: string }) {
  const { ref, failed, asking } = useWatchedPicture(src)
  return (
    <div
      data-slot="print-cover"
      data-asking={asking || undefined}
      hidden={failed}
      className="pb-print-cover mb-6 h-40 overflow-hidden rounded-lg bg-muted"
    >
      <img key={src} ref={ref} src={src} alt="" loading="eager" className="size-full object-cover" />
    </div>
  )
}

function HeadIcon({ page }: { page: Page }) {
  const icon = typeof page.meta.icon === 'string' ? page.meta.icon : undefined
  const color = typeof page.meta.color === 'string' ? page.meta.color : undefined
  const style = usePageStyle(!!page.effectiveType && !icon)({ icon, color, effectiveType: page.effectiveType })
  if (!style.icon) return null
  return <PageIcon icon={style.icon} color={style.color} className="pb-print-icon size-9 text-3xl" />
}

// The tags, the sources, the day it was made and the fields of the page's type, as one small table. None of them: none.
function Properties({ page }: { page: Page }) {
  const types = useTypes(!!page.effectiveType)
  const rows: Array<[string, string]> = []
  const fields = fieldsOf(page.meta)
  if (fields.tags.length > 0) rows.push([t.exporting.tags, fields.tags.join(', ')])
  if (fields.source.length > 0) rows.push([t.exporting.source, fields.source.join(', ')])
  if (typeof page.meta.created === 'string' && page.meta.created !== '')
    rows.push([t.exporting.created, page.meta.created])
  const type = types.data?.types.find((x) => x.name === page.effectiveType)
  for (const f of type?.fields ?? []) {
    const value = showValue(page.meta[f.key])
    if (value !== '') rows.push([f.title || f.key, value])
  }
  if (rows.length === 0) return null
  return (
    <table
      data-slot="print-properties"
      className="pb-print-props mt-4 mb-6 w-full border-y text-sm [&_td]:py-1 [&_td]:break-words [&_th]:w-28 [&_th]:py-1 [&_th]:pr-3 [&_th]:text-left [&_th]:align-top [&_th]:font-medium [&_th]:text-muted-foreground"
    >
      <caption className="sr-only">{t.exporting.properties}</caption>
      <tbody>
        {rows.map(([name, value]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
