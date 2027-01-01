// The editor features that exist. Each one has a Markdown form in toMdast.ts
// and fromMdast.ts; adding one here without a form there loses content.

import { Extension, Mark, Node, type AnyExtension, type Attribute, type NodeViewRenderer } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { CodeBlock } from '@tiptap/extension-code-block'
import { TableCell, TableHeader, TableKit } from '@tiptap/extension-table'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { DOMSerializer, Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { alertAttributes, alertKind } from './alerts'
import { isDefinitions, isEmptyLink, isUnseen } from './kept'
import { MappedImage, type ResolveSrc } from './imageView'
import { CjkBold, CjkCode, CjkItalic, CjkStrike } from './inputRules'
import { blockParser } from './processors'
import type { MdNode } from './types'

// One tag or declaration inside a line, as CommonMark has it. A pattern and not the parser, whose time on pasted text
// has no useful bound.
const INLINE_TAG = new RegExp(
  '^<(?:' +
    [
      `[A-Za-z][A-Za-z0-9-]*(?:[ \\t\\r\\n]+[A-Za-z_:][\\w.:-]*(?:[ \\t\\r\\n]*=[ \\t\\r\\n]*(?:[^ \\t\\r\\n"'=<>\`]+|'[^']*'|"[^"]*"))?)*[ \\t\\r\\n]*/?>`,
      '/[A-Za-z][A-Za-z0-9-]*[ \\t\\r\\n]*>',
      '![A-Za-z][^>]*>',
    ].join('|') +
    ')$',
)
// Comments, instructions and CDATA end at the first end mark. Found by search: a pattern runs out of stack on a long one.
const MARKED = [
  ['<!--', '-->'],
  ['<![CDATA[', ']]>'],
  ['<?', '?>'],
]
function isInlineHtml(value: string): boolean {
  const marked = MARKED.find(([open]) => value.startsWith(open))
  if (!marked) return INLINE_TAG.test(value)
  if (value.startsWith('<!-->') || value.startsWith('<!--->')) return value === '<!-->' || value === '<!--->'
  const [open, end] = marked
  const at = value.indexOf(end, open.length)
  return at >= 0 && at === value.length - end.length
}

// Where the HTML block that `text` starts can end before a blank line does: after this mark.
function endMark(text: string): RegExp | null {
  if (/^ {0,3}<(?:script|pre|style|textarea)(?=[ \t\n>]|$)/i.test(text)) return /<\/(?:script|pre|style|textarea)>/gi
  if (/^ {0,3}<!--/.test(text)) return /-->/g
  if (/^ {0,3}<\?/.test(text)) return /\?>/g
  if (/^ {0,3}<!\[CDATA\[/.test(text)) return /\]\]>/g
  return /^ {0,3}<![A-Za-z]/.test(text) ? />/g : null
}

// Whether `value` is one piece of HTML: a chip inside a line, or a block of its own.
export function isHtml(value: string, inline: boolean): boolean {
  // A blank line would end the paragraph a chip is in.
  if (inline) return isInlineHtml(value) && !/\n[ \t]*\r?\n/.test(value)
  // Cheap first, for large pastes.
  if (!/^ {0,3}</.test(value)) return false
  const text = value.replace(/\r\n?/g, '\n')
  // The parser is asked about the first line only, whether it starts a block of HTML. Where that block ends is
  // searched for here: what came after it would be other blocks, which can be very slow to read.
  const { children } = blockParser.parse(text.split('\n', 1)[0]) as MdNode
  if (children?.[0]?.type !== 'html') return false
  const mark = endMark(text)
  // `<!-->` ends with the dashes it starts with.
  if (mark) mark.lastIndex = text.indexOf('<') + 2
  const end = mark ? (mark.exec(text) ? mark.lastIndex : -1) : text.search(/\n[ \t]*\n/)
  if (end < 0) return true
  const rest = mark ? text.indexOf('\n', end) : end
  return rest < 0 || !/[^ \t\n]/.test(text.slice(rest))
}

// Raw HTML is kept verbatim and shown as an opaque chip/block; so is what kept.ts names.
// A copied chip is read back with its HTML, ahead of the plain `pre` and `code` rules; what is not HTML is left to
// those.
const isRaw = (value: string, inline: boolean) =>
  isHtml(value, inline) || (inline ? isEmptyLink(value) : isDefinitions(value))
const rawFromHtml = (tag: string, inline: boolean) => () => [
  { tag, priority: 100, getAttrs: (el: HTMLElement) => (isRaw(el.textContent ?? '', inline) ? null : false) },
]
// From the text only: an attribute named `value` is not the HTML.
const rawValue = () => ({ value: { default: '', parseHTML: (el: HTMLElement) => el.textContent ?? '' } })
// What a reader of the page is not shown (kept.ts) is drawn while the page can be edited. Where it cannot, or no longer,
// the element is empty, so that there is nothing to see, to select or to find.
const rawView = (): NodeViewRenderer | null => (props) => {
  const { node, editor } = props
  const { dom } = DOMSerializer.renderSpec(document, node.type.spec.toDOM!(node)) as { dom: HTMLElement }
  if (!isUnseen(node.type.name, node.attrs.value)) return { dom }
  const draw = () => {
    if (dom.hidden === !editor.isEditable) return
    dom.hidden = !editor.isEditable
    dom.textContent = dom.hidden ? '' : node.attrs.value
  }
  draw()
  editor.on('transaction', draw)
  editor.on('update', draw)
  return {
    dom,
    destroy() {
      editor.off('transaction', draw)
      editor.off('update', draw)
    },
  }
}
function seen(content: Fragment): Fragment {
  const nodes: PMNode[] = []
  content.forEach((node) => {
    if (!isUnseen(node.type.name, node.attrs.value)) nodes.push(node.isLeaf ? node : node.copy(seen(node.content)))
  })
  return Fragment.fromArray(nodes)
}
const RawBlock = Node.create({
  name: 'rawBlock',
  group: 'block',
  atom: true,
  addAttributes: rawValue,
  parseHTML: rawFromHtml('pre[data-raw-block]', false),
  // Definitions are marked: they are drawn quietly (index.css). (A comparison says with attributes what became of a block.)
  renderHTML: ({ node, HTMLAttributes }) => [
    'pre',
    {
      ...HTMLAttributes,
      value: null,
      'data-raw-block': '',
      ...(isDefinitions(node.attrs.value) ? { 'data-definitions': '' } : {}),
    },
    node.attrs.value,
  ],
  addNodeView: rawView,
  // Nor does it go along with a copy of what is around it.
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        transformCopied: (slice, view) =>
          view.editable ? slice : new Slice(seen(slice.content), slice.openStart, slice.openEnd),
      },
    }),
  ],
})
const RawInline = Node.create({
  name: 'rawInline',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: rawValue,
  parseHTML: rawFromHtml('code[data-raw-inline]', true),
  renderHTML: ({ node }) => [
    'code',
    { 'data-raw-inline': '', ...(isEmptyLink(node.attrs.value) ? { 'data-empty-link': '' } : {}) },
    node.attrs.value,
  ],
  addNodeView: rawView,
})
// The words after "```" may be more than a language ("js title=a.js"), which a class name cannot carry: a copied
// block takes them along whole.
export const CodeBlockInfo = CodeBlock.extend({
  addAttributes() {
    const { language } = this.parent!() as { language: Attribute }
    return {
      language: {
        ...language,
        rendered: true,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-info') ?? language.parseHTML!(el),
        renderHTML: (attrs) => (/\s/.test(attrs.language ?? '') ? { 'data-info': attrs.language } : {}),
      },
    }
  },
})
// A task list that was numbered keeps its number, to be written with it.
const NumberedTaskList = TaskList.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      start: {
        default: null,
        parseHTML: (el) => (el.hasAttribute('data-start') ? Number(el.getAttribute('data-start')) : null),
        renderHTML: (attrs) => (attrs.start === null ? {} : { 'data-start': attrs.start }),
      },
    }
  },
})

// Math notation, kept as written (see math.ts). The formula is an attribute, not text, so that nothing in the
// editor can reformat it; the page editor draws it with KaTeX and edits it as source. `display` is the `$$...$$`
// form inside a line of text.
export const MathInline = Node.create({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ value: { default: '' }, display: { default: false } }),
  parseHTML: () => [
    {
      tag: 'span[data-math-inline]',
      getAttrs: (el) => ({ value: el.getAttribute('data-value') ?? '', display: el.hasAttribute('data-display') }),
    },
  ],
  renderHTML: ({ node }) => [
    'span',
    {
      'data-math-inline': '',
      'data-value': node.attrs.value,
      ...(node.attrs.display ? { 'data-display': '' } : {}),
    },
    node.attrs.display ? `$$${node.attrs.value}$$` : `$${node.attrs.value}$`,
  ],
})
// `meta` is whatever followed the opening `$$` of the block; it has no use but is kept.
export const MathBlock = Node.create({
  name: 'mathBlock',
  group: 'block',
  atom: true,
  addAttributes: () => ({ value: { default: '' }, meta: { default: '' } }),
  parseHTML: () => [
    {
      tag: 'div[data-math-block]',
      getAttrs: (el) => ({ value: el.getAttribute('data-value') ?? '', meta: el.getAttribute('data-meta') ?? '' }),
    },
  ],
  renderHTML: ({ node }) => [
    'div',
    {
      'data-math-block': '',
      'data-value': node.attrs.value,
      ...(node.attrs.meta ? { 'data-meta': node.attrs.meta } : {}),
    },
    `$$\n${node.attrs.value}\n$$`,
  ],
})
// A dollar sign written `\$`. It shows as a plain `$`; the mark is what lets "\$5 and \$6" come back as it was
// written, apart from "$5 and $6".
export const EscapedDollar = Mark.create({
  name: 'escapedDollar',
  inclusive: false,
  parseHTML: () => [{ tag: 'span[data-escaped-dollar]' }],
  renderHTML: () => ['span', { 'data-escaped-dollar': '' }, 0],
})
// A footnote label as the reader takes it: up to 999 characters, no spaces, and a bracket only after a backslash.
const LABEL = /^(?:\\[\\[\]]|[^ \t\r\n[\]\\]|\\(?![\\[\]]|$))+$/
const isLabel = (id: string) => id.length <= 999 && LABEL.test(id)
const footnoteTag = (tag: string, attribute: string) => () => [
  { tag, getAttrs: (el: HTMLElement) => (isLabel(el.getAttribute(attribute) ?? '') ? null : false) },
]
const FootnoteRef = Node.create({
  name: 'footnoteRef',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({
    id: { default: '', parseHTML: (el) => el.getAttribute('data-footnote-ref') ?? '' },
  }),
  parseHTML: footnoteTag('sup[data-footnote-ref]', 'data-footnote-ref'),
  renderHTML: ({ node }) => ['sup', { 'data-footnote-ref': node.attrs.id }, node.attrs.id],
})
const FootnoteDef = Node.create({
  name: 'footnoteDef',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes: () => ({
    id: { default: '', parseHTML: (el) => el.getAttribute('data-footnote-def') ?? '' },
  }),
  parseHTML: footnoteTag('aside[data-footnote-def]', 'data-footnote-def'),
  renderHTML: ({ node }) => ['aside', { 'data-footnote-def': node.attrs.id }, 0],
})

// A Markdown table cell is one line of inline content (lines joined by <br>): in the editor a cell holds paragraphs
// and nothing else. This is the one place that keeps lists, headings, quotes, code blocks and rules out of a cell,
// whatever puts them there (a typed `- `, a key, a paste, a command): a change that would is not a valid document,
// and the Markdown of the page could not be written.
const CELL_CONTENT = 'paragraph+'
const InlineTableCell = TableCell.extend({ content: CELL_CONTENT })
const InlineTableHeader = TableHeader.extend({ content: CELL_CONTENT })

export interface ExtensionOptions {
  // The page UI edits links in a popover, so a click on a link must not
  // navigate away. The Markdown tests keep the library default.
  linkOpensOnClick?: boolean
  // Maps the address of an image, as written in the page, to what the browser
  // loads. Only drawing is affected; the document keeps the address.
  resolveImageSrc?: ResolveSrc
  // A code block of the same name and attributes, drawn differently (language
  // picker, colors, diagrams). The Markdown form does not depend on it.
  codeBlock?: AnyExtension
  // The same for the two math nodes (MathInline, MathBlock): drawn with KaTeX and edited as source.
  mathInline?: AnyExtension
  mathBlock?: AnyExtension
}

// A quote that is a callout (alerts.ts).
const Alerts = Extension.create({
  name: 'alerts',
  addGlobalAttributes: () => [
    {
      types: ['blockquote'],
      attributes: {
        alert: {
          default: null,
          parseHTML: (el) => alertKind(el.getAttribute('data-alert'))?.toUpperCase() ?? null,
          renderHTML: (attrs) => alertAttributes(attrs.alert),
        },
      },
    },
  ],
})

export function createExtensions({
  linkOpensOnClick,
  resolveImageSrc,
  codeBlock,
  mathInline,
  mathBlock,
}: ExtensionOptions = {}) {
  return [
    // Underline has no Markdown form; trailingNode is a UI convenience that
    // would otherwise show up as an empty paragraph in every document.
    StarterKit.configure({
      underline: false,
      trailingNode: false,
      // Replaced below by our own, whose typing shortcuts also work after a
      // Chinese character (see inputRules.ts).
      bold: false,
      italic: false,
      strike: false,
      code: false,
      codeBlock: false,
      ...(linkOpensOnClick === undefined ? {} : { link: { openOnClick: linkOpensOnClick } }),
    }),
    Alerts,
    CjkBold,
    CjkItalic,
    CjkStrike,
    CjkCode,
    codeBlock ?? CodeBlockInfo,
    TableKit.configure({ tableCell: false, tableHeader: false }),
    InlineTableCell,
    InlineTableHeader,
    NumberedTaskList,
    TaskItem.configure({ nested: true }),
    MappedImage.configure({ inline: true, resolveSrc: resolveImageSrc }),
    RawBlock,
    RawInline,
    mathInline ?? MathInline,
    mathBlock ?? MathBlock,
    EscapedDollar,
    FootnoteRef,
    FootnoteDef,
  ]
}

// Exactly the set the round-trip tests run against.
export const extensions = createExtensions()
