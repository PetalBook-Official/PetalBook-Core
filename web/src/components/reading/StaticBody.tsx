import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { alertAttributes } from '@/markdown/alerts'
import { isDefinitions, isEmptyLink } from '@/markdown/kept'
import { CODE_GAP, markdownToDoc, type DocJSON } from '@/markdown'
import { addressToUrl, linkOpening } from '@/lib/fileAddress'
import { pressedFile } from '@/lib/openFile'
import { watchPicture } from '@/lib/brokenPicture'
import { currentHighlighter, loadHighlighter, type HNode, type Root } from '@/components/editor/code/highlighter'
import { isDiagramLanguage } from '@/components/editor/code/diagrams'
import { highlightWord, languageLabel } from '@/components/editor/code/languages'
import { MAX_HIGHLIGHTED_CHARS } from '@/components/editor/code/highlightPlugin'
import { useDarkTheme, useDiagram } from '@/components/editor/code/useDiagram'
import { tb } from '@/i18n/boards'
import { MathRender } from '@/components/editor/math/MathRender'
import { Checkbox } from '@/components/ui/checkbox'

// A page's text drawn as a read-only layout, for continuous reading. The Markdown is parsed to the document the
// editor would hold (the same parser, so the same reading of every construct) and drawn straight from that, with
// the classes the editor's page has, so a page looks the same here as when it is opened. No editor is mounted:
// an editor per page is what would make hundreds of them heavy.

type Node = DocJSON
type Mark = NonNullable<DocJSON['marks']>[number]

// What a link may point to: the schemes a page is expected to use. Anything else (`javascript:`, `data:`) is shown as text.
const SAFE_LINK = /^(https?:|mailto:|tel:|#|\/(?!\/)|[^:]*$)/i

interface Ctx {
  space: string
  folder: string
}

// `out`, inside the link the node sits in, if it has one that may be followed.
function linked(node: Node, ctx: Ctx, key: number, out: ReactNode): ReactNode {
  const link = node.marks?.find((m: Mark) => m.type === 'link')
  const href = String(link?.attrs?.href ?? '')
  if (link && SAFE_LINK.test(href)) {
    // A relative address is a file of the space, as it is in the editor.
    const to = /^[a-z][a-z0-9+.-]*:|^\/\/|^#/i.test(href) ? href : addressToUrl(ctx.space, ctx.folder, href)
    out = (
      <a
        href={to}
        title={(link.attrs?.title as string | null) ?? undefined}
        {...linkOpening(to)}
        rel="noopener noreferrer"
        onClick={(e) => pressedFile(e, to)}
      >
        {out}
      </a>
    )
  }
  return <Fragment key={key}>{out}</Fragment>
}

const isCode = (node?: Node) => node?.type === 'text' && !!node.marks?.some((m: Mark) => m.type === 'code')

function text(node: Node, ctx: Ctx, key: number, next?: Node): ReactNode {
  let out: ReactNode = node.text ?? ''
  const marks = node.marks ?? []
  const has = (name: string) => marks.find((m: Mark) => m.type === name)
  if (has('code')) out = <code className={isCode(next) ? CODE_GAP : undefined}>{out}</code>
  if (has('bold')) out = <strong>{out}</strong>
  if (has('italic')) out = <em>{out}</em>
  if (has('strike')) out = <s>{out}</s>
  return linked(node, ctx, key, out)
}

function Image({ node, ctx }: { node: Node; ctx: Ctx }) {
  const frame = useRef<HTMLSpanElement>(null)
  const url = addressToUrl(ctx.space, ctx.folder, String(node.attrs?.src ?? ''))
  // Before the browser can say that the file failed.
  useLayoutEffect(() => watchPicture(frame.current!, frame.current!.querySelector('img')!).stop, [url])
  return (
    <span ref={frame} className="pb-picture">
      <img
        key={url}
        src={url}
        alt={(node.attrs?.alt as string | null) ?? ''}
        title={(node.attrs?.title as string | null) ?? undefined}
        loading="lazy"
      />
    </span>
  )
}

const kids = (node: Node, ctx: Ctx): ReactNode[] =>
  (node.content ?? []).map((c, i, all) => render(c, ctx, i, all[i + 1]))

function hast(nodes: HNode[]): ReactNode[] {
  return nodes.map((n, i) => {
    if (n.type === 'text') return n.value ?? ''
    if (n.type !== 'element') return null
    const cls = n.properties?.className
    return (
      <span key={i} className={Array.isArray(cls) ? cls.map(String).join(' ') : undefined}>
        {hast(n.children ?? [])}
      </span>
    )
  })
}

// The syntax colors of a block, once the highlighter (a chunk of its own) has loaded.
function useHighlighted(code: string, language: unknown): Root | null {
  const word = highlightWord(language)
  const wanted = word !== null && code.length <= MAX_HIGHLIGHTED_CHARS
  const [ready, setReady] = useState(() => currentHighlighter() !== null)
  useEffect(() => {
    if (!wanted || ready) return
    let live = true
    loadHighlighter().then(
      () => live && setReady(true),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [wanted, ready])
  const hl = ready ? currentHighlighter() : null
  return useMemo(
    () => (wanted && hl && hl.registered(word) ? hl.highlight(word, code) : null),
    [wanted, hl, word, code],
  )
}

function CodeBlock({ node }: { node: Node }) {
  const language = (node.attrs?.language as string | null) ?? null
  const code = (node.content ?? []).map((c) => c.text ?? '').join('')
  const diagram = isDiagramLanguage(language)
  const dark = useDarkTheme()
  const picture = useDiagram(diagram ? code : '', dark)
  const colors = useHighlighted(diagram ? '' : code, language)
  // A diagram that did not draw shows its code, so the error has something to point at.
  const showCode = !diagram || (picture.error !== null && picture.url === null) || code.trim() === ''
  return (
    <div className="pb-code" data-language={languageLabel(language) ?? undefined}>
      <div className="pb-code-bar">
        {languageLabel(language) && (
          <span className="px-1.5 text-xs text-muted-foreground">{languageLabel(language)}</span>
        )}
      </div>
      {showCode && (
        <pre spellCheck={false}>
          <code style={{ whiteSpace: 'pre' }}>{colors ? hast(colors.children) : code}</code>
        </pre>
      )}
      {diagram && (
        <div className="pb-diagram">
          {picture.error && (
            <pre role="alert" className="pb-diagram-error">
              {picture.error}
            </pre>
          )}
          {picture.url ? (
            <img src={picture.url} alt={tb.reading.diagram} draggable={false} />
          ) : (
            !picture.error && picture.busy && <p className="pb-diagram-note">…</p>
          )}
        </div>
      )}
    </div>
  )
}

function render(node: Node, ctx: Ctx, key: number, next?: Node): ReactNode {
  switch (node.type) {
    case 'text':
      return text(node, ctx, key, next)
    case 'paragraph':
      return <p key={key}>{kids(node, ctx)}</p>
    case 'heading': {
      const H = `h${Math.min(6, Math.max(1, Number(node.attrs?.level) || 1))}` as 'h1'
      return <H key={key}>{kids(node, ctx)}</H>
    }
    case 'bulletList':
      return <ul key={key}>{kids(node, ctx)}</ul>
    case 'orderedList':
      return (
        <ol key={key} start={Number(node.attrs?.start) || 1}>
          {kids(node, ctx)}
        </ol>
      )
    case 'listItem':
      return <li key={key}>{kids(node, ctx)}</li>
    case 'taskList':
      return (
        <ul key={key} data-type="taskList">
          {kids(node, ctx)}
        </ul>
      )
    case 'taskItem': {
      const checked = node.attrs?.checked === true
      return (
        <li key={key} data-type="taskItem" data-checked={checked}>
          <label>
            <Checkbox checked={checked} disabled readOnly />
          </label>
          <div>{kids(node, ctx)}</div>
        </li>
      )
    }
    case 'blockquote':
      return (
        <blockquote key={key} {...alertAttributes(node.attrs?.alert)}>
          {kids(node, ctx)}
        </blockquote>
      )
    case 'codeBlock':
      return <CodeBlock key={key} node={node} />
    case 'horizontalRule':
      return <hr key={key} />
    case 'hardBreak':
      return <br key={key} />
    case 'image':
      return linked(node, ctx, key, <Image node={node} ctx={ctx} />)
    case 'table':
      return (
        <div key={key} className="tableWrapper">
          <table>
            <tbody>{kids(node, ctx)}</tbody>
          </table>
        </div>
      )
    case 'tableRow':
      return <tr key={key}>{kids(node, ctx)}</tr>
    case 'tableHeader':
    case 'tableCell': {
      const Cell = node.type === 'tableHeader' ? 'th' : 'td'
      const align = node.attrs?.align as string | null | undefined
      return (
        <Cell key={key} style={align ? { textAlign: align as 'left' } : undefined}>
          {kids(node, ctx)}
        </Cell>
      )
    }
    case 'rawBlock':
      // Markdown shows nothing of a definition.
      if (isDefinitions(String(node.attrs?.value ?? ''))) return null
      return (
        <pre key={key} data-raw-block="">
          {String(node.attrs?.value ?? '')}
        </pre>
      )
    case 'rawInline':
      // Nor anything of a link with no text.
      if (isEmptyLink(String(node.attrs?.value ?? ''))) return null
      return linked(node, ctx, key, <code data-raw-inline="">{String(node.attrs?.value ?? '')}</code>)
    case 'mathInline': {
      const display = node.attrs?.display === true
      return linked(
        node,
        ctx,
        key,
        <span className="pb-math-inline" data-display={display ? '' : undefined}>
          <span className="pb-math-view">
            <MathRender value={String(node.attrs?.value ?? '')} display={display} />
          </span>
        </span>,
      )
    }
    case 'mathBlock':
      return (
        <div key={key} className="pb-math-block">
          <div className="pb-math-view">
            <MathRender value={String(node.attrs?.value ?? '')} display block />
          </div>
        </div>
      )
    case 'footnoteRef':
      return linked(
        node,
        ctx,
        key,
        <sup data-footnote-ref={String(node.attrs?.id ?? '')}>{String(node.attrs?.id ?? '')}</sup>,
      )
    case 'footnoteDef':
      return (
        <aside key={key} data-footnote-def={String(node.attrs?.id ?? '')}>
          {kids(node, ctx)}
        </aside>
      )
    default:
      return null
  }
}

/** Blocks of a page that have been read already. */
export const StaticDoc = memo(function StaticDoc({ blocks, space, folder }: { blocks: Node[] } & Ctx) {
  return <div className="pb-prose">{kids({ type: 'doc', content: blocks }, { space, folder })}</div>
})

// `folder` is where the page lives: the addresses of its images and links are relative to it.
export const StaticBody = memo(function StaticBody({
  markdown,
  space,
  folder,
}: {
  markdown: string
  space: string
  folder: string
}) {
  const doc = useMemo(() => {
    try {
      return markdownToDoc(markdown)
    } catch {
      return null
    }
  }, [markdown])
  return (
    <div className="pb-prose" data-slot="static-body">
      {doc ? kids(doc, { space, folder }) : <p>{markdown}</p>}
    </div>
  )
})
