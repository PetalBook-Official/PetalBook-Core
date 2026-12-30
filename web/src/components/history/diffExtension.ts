// What the read-only view of a comparison adds to the editor's own extensions:
// three marks for inline changes and three attributes for blocks. The names
// are the ones src/diff writes (see src/diff/doc.ts).
//
// Insertions and deletions are drawn with <ins> and <del>, which browsers and
// screen readers already know the meaning of; color is never the only signal
// (see index.css: underline, strike-through, border style), and a hidden label
// in `data-sr` is read out where the change starts.

import { Extension, Mark } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { changedLines } from '@/components/editor/code/changedLines'
import { t } from '@/i18n'
import { absoluteTime } from '@/lib/time'

const markName = (type: string): string => {
  const d = t.history.describe
  switch (type) {
    case 'bold':
      return d.bold
    case 'italic':
      return d.italic
    case 'strike':
      return d.strike
    case 'code':
      return d.code
    case 'link':
      return d.link
    default:
      return type
  }
}

// "bold, link https://…" for the old marks of a text whose formatting changed.
export function describeMarks(json: unknown): string {
  let marks: { type: string; attrs?: { href?: string } }[] = []
  try {
    marks = JSON.parse(String(json ?? '[]'))
  } catch {
    // Unreadable: say nothing about it.
  }
  const parts = marks.map((m) =>
    m.type === 'link' && m.attrs?.href ? t.history.describe.linkTo(m.attrs.href) : markName(m.type),
  )
  return parts.length ? t.fmt.list(parts) : t.history.describe.noFormat
}

const blockName = (type: string): string | undefined => {
  const d = t.history.describe
  switch (type) {
    case 'paragraph':
      return d.paragraph
    case 'bulletList':
      return d.bulletList
    case 'orderedList':
      return d.orderedList
    case 'taskList':
      return d.taskList
    case 'listItem':
      return d.listItem
    case 'blockquote':
      return d.blockquote
    default:
      return undefined
  }
}

// What a block used to be, in words.
export function describeBlock(json: unknown): string {
  const d = t.history.describe
  try {
    const old = JSON.parse(String(json)) as { type: string; attrs?: Record<string, unknown> }
    if (old.type === 'heading') return d.heading(Number(old.attrs?.level))
    if (old.type === 'taskItem') return old.attrs?.checked ? d.taskDone : d.taskOpen
    if (old.type === 'orderedList' && old.attrs?.start && old.attrs.start !== 1)
      return d.orderedFrom(Number(old.attrs.start))
    return blockName(old.type) ?? old.type
  } catch {
    return ''
  }
}

// Who made a change, when a comparison spans several versions by several people (src/diff/attribute.ts): an editor
// number, the color of that editor (0 to 11, the default avatars'), the name and the time of the version.
export interface WhoAttrs {
  editor: number
  color: number
  name: string
  at: string
}

// "2026-12-01 10:30": what the hover and the line under the legend say.
export const whenText = (iso: string) => absoluteTime(iso).replace(/:\d{2}$/, '')

const whoAttrs = (w: WhoAttrs | null) =>
  w
    ? {
        class: `pb-ed pb-ed-${w.color}`,
        'data-editor': String(w.editor),
        'data-who': w.name,
        'data-at': w.at,
      }
    : {}

const inlineMark = (name: string, tag: 'ins' | 'del' | 'span', cls: string, sr: string) =>
  Mark.create({
    name,
    inclusive: false,
    // A change can be on text that has other marks.
    excludes: '',
    addAttributes: () => ({
      old: { default: null, rendered: false },
      editor: { default: null, rendered: false },
      color: { default: null, rendered: false },
      who: { default: null, rendered: false },
      at: { default: null, rendered: false },
    }),
    renderHTML: ({ mark }) => {
      const a = mark.attrs
      const by: WhoAttrs | null =
        a.who != null ? { editor: a.editor, color: a.color, name: String(a.who), at: String(a.at) } : null
      const attrs: Record<string, string> = {
        class: cls,
        'data-diff': tag === 'ins' ? 'ins' : tag === 'del' ? 'del' : 'fmt',
        'data-sr': by ? (tag === 'ins' ? t.history.srAddedBy(by.name) : t.history.srRemovedBy(by.name)) : sr,
      }
      if (name === 'diffFmt') attrs.title = t.history.formattedWas(describeMarks(a.old))
      if (by) {
        Object.assign(attrs, whoAttrs(by), { class: `${cls} pb-ed pb-ed-${by.color}` })
        attrs.title = (tag === 'ins' ? t.history.addedBy : t.history.removedBy)(by.name, whenText(by.at))
      }
      return [tag, attrs, 0]
    },
  })

export const DiffIns = inlineMark('diffIns', 'ins', 'pb-diff-ins', t.history.srAdded)
export const DiffDel = inlineMark('diffDel', 'del', 'pb-diff-del', t.history.srRemoved)
export const DiffFmt = inlineMark('diffFmt', 'span', 'pb-diff-fmt', t.history.srFormat)

const BLOCKS = [
  'paragraph',
  'heading',
  'blockquote',
  'bulletList',
  'orderedList',
  'taskList',
  'listItem',
  'taskItem',
  'codeBlock',
  'horizontalRule',
  'table',
  'tableRow',
  'tableCell',
  'tableHeader',
  'rawBlock',
  'mathBlock',
  'footnoteDef',
]

const byOf = (json: unknown): WhoAttrs | null => {
  if (typeof json !== 'string') return null
  try {
    return JSON.parse(json) as WhoAttrs
  } catch {
    return null
  }
}

// What a screen reader is told of a block.
const saidOf = (a: Record<string, unknown>): string => {
  const by = byOf(a.diffBy)
  if (a.diffMove) return a.diff === 'del' ? t.history.srMovedAway : t.history.srMovedHere
  if (by) return (a.diff === 'ins' ? t.history.srBlockAddedBy : t.history.srBlockRemovedBy)(by.name)
  if (a.diff === 'ins') return t.history.srBlockAdded
  if (a.diff === 'del') return t.history.srBlockRemoved
  return t.history.srFormatWas(describeBlock(a.diffOld))
}

export const DiffBlocks = Extension.create({
  name: 'diffBlocks',
  addGlobalAttributes: () => [
    {
      types: BLOCKS,
      attributes: {
        diff: {
          default: null,
          parseHTML: () => null,
          renderHTML: (a) => {
            if (!a.diff) return {}
            const moved = Boolean(a.diffMove)
            const by = byOf(a.diffBy)
            const sr = saidOf(a)
            const title = moved
              ? a.diff === 'del'
                ? t.history.movedFrom
                : t.history.movedTo
              : a.diff === 'fmt'
                ? t.history.formattedWasBlock(describeBlock(a.diffOld))
                : by
                  ? (a.diff === 'ins' ? t.history.addedBy : t.history.removedBy)(by.name, whenText(by.at))
                  : undefined
            return {
              'data-diff': a.diff as string,
              'data-sr': sr,
              ...(moved ? { 'data-diff-move': '' } : {}),
              ...(title ? { title } : {}),
              ...(by ? whoAttrs(by) : {}),
            }
          },
        },
        diffOld: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
        diffMove: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
        diffBy: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
      },
    },
    {
      types: ['tableRow'],
      attributes: {
        diffSaid: {
          default: null,
          parseHTML: () => null,
          renderHTML: (a) =>
            a.diff
              ? {
                  'aria-description': saidOf(a),
                  // For its first cell, which draws it.
                  ...(a.diffMove
                    ? {
                        style: `--diff-said: ${JSON.stringify(a.diff === 'del' ? t.history.movedFrom : t.history.movedTo)}`,
                      }
                    : {}),
                }
              : {},
        },
      },
    },
  ],
})

// The ground of each changed line of code: a box of its own behind the line, from one edge of the frame to the other. It
// takes no room, so the text stands as it is.
const DiffCode = Extension.create({
  name: 'diffCode',
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        decorations: ({ doc }) => {
          const grounds: Decoration[] = []
          doc.descendants((node, pos) => {
            if (node.type.name !== 'codeBlock') return
            for (const { at, mark } of changedLines(node))
              grounds.push(
                Decoration.widget(
                  pos + 1 + at,
                  () => {
                    const el = document.createElement('span')
                    const { who, color, editor } = mark.attrs
                    el.className = who != null ? `pb-diff-line pb-ed pb-ed-${color}` : 'pb-diff-line'
                    if (who != null) el.dataset.editor = String(editor)
                    el.dataset.line = mark.type.name === 'diffIns' ? 'ins' : 'del'
                    el.setAttribute('aria-hidden', 'true')
                    return el
                  },
                  { side: 1 },
                ),
              )
            return false
          })
          return DecorationSet.create(doc, grounds)
        },
      },
    }),
  ],
})

export const diffExtensions = [DiffIns, DiffDel, DiffFmt, DiffBlocks, DiffCode]
