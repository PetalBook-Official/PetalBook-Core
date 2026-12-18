import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { EditorContent, useEditor } from '@tiptap/react'
import { Printer } from 'lucide-react'
import { usePage, useTypes } from '@/api/hooks'
import type { Page } from '@/api/types'
import { ErrorState, PageFallback } from '@/components/common'
import { coverOf } from '@/components/editor/cover'
import { CodeBlockWithView } from '@/components/editor/code/codeBlock'
import { MathBlockWithView, MathInlineWithView } from '@/components/editor/math/mathExtensions'
import { PageIcon } from '@/components/icons/PageIcon'
import { Button } from '@/components/ui/button'
import { fieldsOf } from '@/editor/saveController'
import { createExtensions, markdownToDoc } from '@/markdown'
import { addressToUrl } from '@/lib/fileAddress'
import { usePageStyle } from '@/lib/icons/useStyles'
import { pageWidthOf, type PageWidth } from '@/lib/pageWidth'
import { showValue } from '@/lib/pageTypes'
import { canPrint, forceLight, printReady } from '@/lib/printReady'
import { spaceUrls } from '@/lib/urls'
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
  // What the person sees when they open the page: their own draft when they have one, else the file.
  const read = query.data
  const page = read?.draft && !read.draft.stale ? { ...read, meta: read.draft.meta, body: read.draft.body } : read
  if (page) return <Sheet key={page.id} space={space} page={page} />
  if (query.isError)
    return (
      <ErrorState
        message={t.fmt.labeled(t.exporting.loadFailed, query.error.message)}
        onRetry={() => void query.refetch()}
      />
    )
  return <PageFallback />
}

function Sheet({ space, page }: { space: string; page: Page }) {
  const navigate = useNavigate()
  const sheet = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const [printable] = useState(canPrint)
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
  const content = useMemo(() => markdownToDoc(page.body), [page.body])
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
        if (printable) window.print()
      })
  }, [editor, printable])

  const back = () => void navigate(spaceUrls(space).page(page.id), { replace: true })
  const cover = coverOf(page.meta)

  return (
    <div data-slot="print-view" data-width={width} className="pb-print min-h-svh bg-background text-foreground">
      <div
        data-slot="print-bar"
        role="region"
        aria-label={t.exporting.printBar}
        className="pb-print-bar sticky top-0 z-10 border-b bg-background/95 backdrop-blur"
      >
        <div className={`mx-auto flex flex-wrap items-center gap-2 px-5 py-2 ${COLUMN[width]}`}>
          <Button type="button" variant="outline" size="sm" onClick={back}>
            {t.exporting.back}
          </Button>
          <Button type="button" size="sm" onClick={() => window.print()}>
            <Printer aria-hidden="true" />
            {t.exporting.printAction}
          </Button>
          {!ready && printable && (
            <span role="status" className="text-xs text-muted-foreground">
              {t.exporting.preparing}
            </span>
          )}
          {!printable && (
            <p data-slot="print-unavailable" className="basis-full text-xs text-muted-foreground">
              {t.exporting.unavailable}
            </p>
          )}
        </div>
      </div>
      <div
        ref={sheet}
        data-slot="print-sheet"
        className={`pb-print-sheet mx-auto w-full px-5 pt-8 pb-16 ${COLUMN[width]}`}
      >
        {cover && <Cover src={addressToUrl(space, page.folder, cover)} />}
        <header className="pb-print-head">
          <HeadIcon page={page} />
          <h1 className="pb-title mt-1 [overflow-wrap:anywhere]">{title || t.editor.untitled}</h1>
          {subtitle !== '' && <p className="pb-subtitle mt-1">{subtitle}</p>}
          <Properties page={page} />
        </header>
        {editor && <EditorContent editor={editor} />}
      </div>
    </div>
  )
}

// The cover across the top of the first sheet; a picture that cannot be loaded leaves no hole.
function Cover({ src }: { src: string }) {
  const [broken, setBroken] = useState(false)
  if (broken) return null
  return (
    <div data-slot="print-cover" className="pb-print-cover mb-6 h-40 overflow-hidden rounded-lg bg-muted">
      <img src={src} alt="" loading="eager" onError={() => setBroken(true)} className="size-full object-cover" />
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
