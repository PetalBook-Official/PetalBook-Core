import { useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { createExtensions, type DocJSON } from '@/markdown'
import { addressOnDevice, addressToUrl } from '@/lib/fileAddress'
import { withoutOldPlaces } from '@/diff'
import { CodeBlockWithView } from '@/components/editor/code/codeBlock'
import { MathBlockWithView, MathInlineWithView } from '@/components/editor/math/mathExtensions'
import { ChangeBars } from './ChangeBars'
import { diffExtensions } from './diffExtension'
import { DiffTip } from './DiffTip'
import { Folds } from './folds'

// The page's own extensions and typography, read-only, plus what draws changes.
// Images are drawn from the same mapped addresses as in the editor (see
// src/lib/fileAddress.ts), not from the raw address the page keeps.
class Where {
  space: string
  folder: string
  onDevice: boolean
  constructor(space: string, folder: string, onDevice: boolean) {
    this.space = space
    this.folder = folder
    this.onDevice = onDevice
  }
  set(space: string, folder: string) {
    this.space = space
    this.folder = folder
  }
}
const pageExtensions = (where: Where) => [
  ...createExtensions({
    linkOpensOnClick: false,
    resolveImageSrc: (src) => {
      const url = addressToUrl(where.space, where.folder, src)
      return where.onDevice ? addressOnDevice(url) : url
    },
    // Lines of code are marked too.
    codeBlock: CodeBlockWithView.extend({
      marks: 'diffIns diffDel',
      // (Said again: an extension that only inherits it adds the plugins twice.)
      addProseMirrorPlugins() {
        return this.parent?.() ?? []
      },
    }),
    mathInline: MathInlineWithView,
    mathBlock: MathBlockWithView,
  }),
  ...diffExtensions,
]

// A run of changes next to each other (a deletion and the insertion that
// replaces it) is one place to jump to. What moved is one of its own.
// With `editor`, only the changes that editor made (the numbers of src/diff/attribute.ts).
export function changeStops(root: HTMLElement, editor: number | null = null): HTMLElement[][] {
  const els = Array.from(root.querySelectorAll<HTMLElement>('[data-diff]')).filter(
    (el) => editor === null || el.dataset.editor === String(editor),
  )
  const moved = (el: HTMLElement) => el.hasAttribute('data-diff-move')
  const groups: HTMLElement[][] = []
  for (const el of els) {
    const last = groups[groups.length - 1]
    const before = last?.[last.length - 1]
    if (before?.nextElementSibling === el && !moved(before) && !moved(el)) last.push(el)
    else groups.push([el])
  }
  return groups
}

// The merged document of a comparison, shown like the page itself but not
// editable. `doc` is replaced as a whole when the comparison changes; the
// editor itself lives as long as the view.
export function DiffView({
  doc: merged,
  label,
  onRendered,
  onSpan,
  editor: only = null,
  space = '',
  folder = '',
  onDevice = false,
  fold,
}: {
  doc: DocJSON
  label: string
  onRendered: (root: HTMLElement | null) => void
  // A change was clicked or tapped (null: somewhere else), for the line that says who made it.
  onSpan?: (el: HTMLElement | null) => void
  // Only this editor's changes are drawn in full (the others quietly).
  editor?: number | null
  space?: string
  folder?: string
  // The pictures are those the device has, whoever the space is asked of now.
  onDevice?: boolean
  // For a short look: marked lightly, and what did not change in lines that open it, which this names.
  fold?: (blocks: number, inList: boolean) => string
}) {
  const doc = useMemo(() => withoutOldPlaces(merged), [merged])
  // Read when a picture is drawn, so the one editor of the view follows the page.
  const [where] = useState(() => new Where(space, folder, onDevice))
  useEffect(() => where.set(space, folder), [where, space, folder])
  const [extensions] = useState(() => [...pageExtensions(where), ...(fold ? [Folds.configure({ label: fold })] : [])])
  const root = useRef<HTMLDivElement>(null)
  const shown = useRef<DocJSON>(doc)
  const ed = useEditor({
    extensions,
    content: doc,
    editable: false,
    editorProps: {
      attributes: {
        class: `pb-prose pb-diff ${fold ? 'pb-diff-quiet' : ''}`,
        role: 'document',
        'aria-label': label,
        'aria-readonly': 'true',
      },
    },
  })

  useEffect(() => {
    if (!ed || ed.isDestroyed) return
    if (shown.current !== doc) {
      shown.current = doc
      ed.commands.setContent(doc, { emitUpdate: false })
    }
    onRendered(root.current)
  }, [ed, doc, onRendered])

  useEffect(() => {
    const el = root.current
    if (!el) return
    const dim = () => {
      for (const x of el.querySelectorAll<HTMLElement>('[data-editor]'))
        x.toggleAttribute('data-dim', only !== null && x.dataset.editor !== String(only))
    }
    dim()
    if (only === null) return
    // A block with a view of its own (code) is drawn a moment later.
    const later = new MutationObserver(dim)
    later.observe(el, { childList: true, subtree: true })
    return () => later.disconnect()
  }, [only, doc, ed])

  useEffect(() => {
    const el = root.current
    if (!el || !onSpan) return
    const click = (e: MouseEvent) =>
      onSpan((e.target as HTMLElement | null)?.closest<HTMLElement>('[data-who]') ?? null)
    el.addEventListener('click', click)
    return () => el.removeEventListener('click', click)
  }, [onSpan])

  return (
    <div ref={root} className="relative">
      {ed && <EditorContent editor={ed} />}
      <ChangeBars root={root} doc={doc} only={only} />
      <DiffTip root={root} />
    </div>
  )
}
