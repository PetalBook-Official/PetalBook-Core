// A page as a reader who has only that page sees it: the cover, the title, the day it changed and the text. No folder,
// no properties, nothing of the space.

import { useEffect, useMemo, useRef, useState, type MouseEvent, type Ref } from 'react'
import { useNavigate } from 'react-router'
import { EditorContent, useEditor } from '@tiptap/react'
import type { SharedPage } from '@/api/types'
import { CodeBlockWithView } from '@/components/editor/code/codeBlock'
import { MathBlockWithView, MathInlineWithView } from '@/components/editor/math/mathExtensions'
import { arrive } from '@/components/ui/arrive'
import { AnchorMaker } from '@/lib/anchors'
import { linkOpening } from '@/lib/fileAddress'
import { openAddress, pressedFile } from '@/lib/openFile'
import { createExtensions, markdownToDoc } from '@/markdown'
import { forReading } from '@/markdown/kept'
import { tgu } from '@/i18n/guests'
import { tps } from '@/i18n/pageSharing'
import { SharedCover } from './SharedCover'
import { Updated } from './Updated'
import { sharedDoc, type SharedAt } from './sharedDoc'

export function SharedBody({
  space,
  data,
  pageHref,
  titleRef,
}: {
  space: string
  data: SharedPage
  pageHref: SharedAt['pageHref']
  // The big title, for a bar that says it once it has scrolled away.
  titleRef?: Ref<HTMLHeadingElement>
}) {
  const navigate = useNavigate()
  const at = useMemo<SharedAt>(
    () => ({ space, page: data.id, openLinks: data.openLinks, pageHref }),
    [space, data.id, data.openLinks, pageHref],
  )
  const content = useMemo(() => sharedDoc(at, forReading(markdownToDoc(data.body))), [at, data.body])
  const [extensions] = useState(() =>
    createExtensions({
      linkOpensOnClick: false,
      codeBlock: CodeBlockWithView,
      mathInline: MathInlineWithView,
      mathBlock: MathBlockWithView,
    }),
  )
  const editor = useEditor({
    extensions,
    content,
    editable: false,
    editorProps: { attributes: { class: 'pb-prose', 'aria-label': tps.reader.content } },
  })
  const shown = useRef(content)
  const box = useRef<HTMLDivElement>(null)
  // A newer text comes in where it stands, so the reader stays where they were; only what changed fades in.
  useEffect(() => {
    if (!editor || shown.current === content) return
    shown.current = content
    const root = box.current?.querySelector('.ProseMirror')
    const before = new Set([...(root?.children ?? [])].map((c) => c.outerHTML))
    editor.commands.setContent(content)
    arrive([...(root?.children ?? [])].filter((c) => !before.has(c.outerHTML)))
  }, [editor, content])

  // Nothing here changes the address of the page: on a link's page it holds the key.
  const open = (e: MouseEvent) => {
    const a = (e.target as Element).closest('a[href]')
    const href = a?.getAttribute('href')
    if (!a || href === null || href === undefined) return
    const newWindow = e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1
    if (href.startsWith('#')) {
      e.preventDefault()
      scrollToHeading(box.current!, href.slice(1))
    } else if (/^\/(s|shared)\//.test(href)) {
      if (newWindow) return
      e.preventDefault()
      void navigate(href)
    } else if ('download' in linkOpening(href)) {
      e.preventDefault()
      openAddress(href)
    } else pressedFile(e, href)
  }

  return (
    <article data-slot="shared-page" className="mx-auto w-full max-w-[39rem] min-w-0 px-5 pt-8 pb-16">
      <SharedCover at={at} address={data.cover} />
      <header>
        {/* (What stands for a missing title is not printed.) */}
        <h1 ref={titleRef} className={`pb-title [overflow-wrap:anywhere] ${data.title ? '' : 'print:hidden'}`}>
          {data.title || tps.reader.untitled}
        </h1>
        <Updated at={data.updated} viewOnly={data.access === 'read'} />
        {(data.readOnly || data.guestEdit === 'full') && (
          <p className="mb-4 text-sm text-muted-foreground">
            {data.guestEdit === 'full'
              ? tgu.page.paused
              : data.readOnly === 'quota'
                ? tps.editing.quota
                : tps.editing.whole}
          </p>
        )}
      </header>
      <div ref={box} onClick={open} className="min-w-0 [overflow-wrap:anywhere]">
        {editor && <EditorContent editor={editor} />}
      </div>
    </article>
  )
}

function scrollToHeading(root: HTMLElement, raw: string) {
  let name = raw
  try {
    name = decodeURIComponent(raw)
  } catch {
    // Taken as written.
  }
  const anchors = new AnchorMaker()
  for (const h of root.querySelectorAll('h1, h2, h3, h4, h5, h6'))
    if (anchors.next(h.textContent ?? '') === name) return h.scrollIntoView({ block: 'start' })
}
