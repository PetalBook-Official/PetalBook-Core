// The editor features that exist. Each one has a Markdown form in toMdast.ts
// and fromMdast.ts; adding one here without a form there loses content.

import { Mark, Node, type AnyExtension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TableCell, TableHeader, TableKit } from '@tiptap/extension-table'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { MappedImage, type ResolveSrc } from './imageView'
import { CjkBold, CjkCode, CjkItalic, CjkStrike } from './inputRules'

// Raw HTML is kept verbatim and shown as an opaque chip/block.
const RawBlock = Node.create({
  name: 'rawBlock',
  group: 'block',
  atom: true,
  addAttributes: () => ({ value: { default: '' } }),
  parseHTML: () => [{ tag: 'pre[data-raw-block]' }],
  renderHTML: ({ node }) => ['pre', { 'data-raw-block': '' }, node.attrs.value],
})
const RawInline = Node.create({
  name: 'rawInline',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ value: { default: '' } }),
  parseHTML: () => [{ tag: 'code[data-raw-inline]' }],
  renderHTML: ({ node }) => ['code', { 'data-raw-inline': '' }, node.attrs.value],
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
const FootnoteRef = Node.create({
  name: 'footnoteRef',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ id: { default: '' } }),
  parseHTML: () => [{ tag: 'sup[data-footnote-ref]' }],
  renderHTML: ({ node }) => ['sup', { 'data-footnote-ref': node.attrs.id }, node.attrs.id],
})
const FootnoteDef = Node.create({
  name: 'footnoteDef',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes: () => ({ id: { default: '' } }),
  parseHTML: () => [{ tag: 'aside[data-footnote-def]' }],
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
  // picker, colours, diagrams). The Markdown form does not depend on it.
  codeBlock?: AnyExtension
  // The same for the two math nodes (MathInline, MathBlock): drawn with KaTeX and edited as source.
  mathInline?: AnyExtension
  mathBlock?: AnyExtension
}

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
      ...(codeBlock ? { codeBlock: false as const } : {}),
      ...(linkOpensOnClick === undefined ? {} : { link: { openOnClick: linkOpensOnClick } }),
    }),
    CjkBold,
    CjkItalic,
    CjkStrike,
    CjkCode,
    ...(codeBlock ? [codeBlock] : []),
    TableKit.configure({ tableCell: false, tableHeader: false }),
    InlineTableCell,
    InlineTableHeader,
    TaskList,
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
