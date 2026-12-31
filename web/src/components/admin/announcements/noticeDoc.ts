// The body of an announcement: a small part of Markdown (docs/api.md, "Announcements", "The text") to and from the
// document it is written in. The editor holds nothing the server would refuse; what an older draft holds beside that is
// read as its plain words.
import { markdownToDoc, normalizeDoc, type DocJSON } from '@/markdown'
import { printer } from '@/markdown/processors'
import { blocksToMdast } from '@/markdown/toMdast'

// Links are always written `[words](address)`.
const notice = printer().data('settings', { resourceLink: true } as object)

const isEmpty = (n: DocJSON) => !n.content?.length

// An empty paragraph has no form in an announcement, and an empty entry of a list says nothing.
function withoutEmpty(nodes: DocJSON[] = []): DocJSON[] {
  return nodes.flatMap((n) => {
    if (n.type === 'paragraph' || n.type === 'heading') return isEmpty(n) ? [] : [n]
    const content = withoutEmpty(n.content)
    return content.length ? [{ ...n, content }] : []
  })
}

export function noticeMarkdown(doc: DocJSON): string {
  const blocks = withoutEmpty(normalizeDoc(doc).content)
  const text = notice.stringify({ type: 'root', children: blocksToMdast(blocks) } as never)
  // A line break is a line break there, without a sign.
  return text.replace(/(^|[^\\])((?:\\\\)*)\\\n/g, '$1$2\n').trimEnd()
}

const MARKS = new Set(['bold', 'italic', 'code', 'link'])
const words = (n: DocJSON): string =>
  n.text ??
  (n.attrs?.value as string | undefined) ??
  (n.attrs?.alt as string | undefined) ??
  (n.content ?? []).map(words).join('')

function inline(n: DocJSON): DocJSON[] {
  if (n.type === 'hardBreak') return [{ type: 'hardBreak' }]
  const text = words(n)
  if (!text) return []
  const marks = (n.marks ?? []).filter((m) => MARKS.has(m.type))
  // A line break in the text is shown as one.
  const parts = marks.some((m) => m.type === 'code') ? [text.replace(/\n/g, ' ')] : text.split('\n')
  return parts.flatMap((part, i) => [
    ...(i > 0 ? [{ type: 'hardBreak' }] : []),
    ...(part ? [{ type: 'text', text: part, ...(marks.length ? { marks } : {}) }] : []),
  ])
}
const paragraph = (content: DocJSON[]): DocJSON => ({ type: 'paragraph', ...(content.length ? { content } : {}) })

function blocks(nodes: DocJSON[] = []): DocJSON[] {
  return nodes.flatMap((n): DocJSON[] => {
    switch (n.type) {
      case 'paragraph':
        return [paragraph((n.content ?? []).flatMap(inline))]
      case 'heading': {
        const content = (n.content ?? []).flatMap(inline)
        return n.attrs!.level > 2 ? [paragraph(content)] : [{ ...n, content }]
      }
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
        return [
          {
            type: n.type === 'orderedList' ? 'orderedList' : 'bulletList',
            ...(n.type === 'orderedList' ? { attrs: { start: n.attrs?.start ?? 1 } } : {}),
            content: (n.content ?? []).map((item) => {
              const content = blocks(item.content)
              return {
                type: 'listItem',
                content: content[0]?.type === 'paragraph' ? content : [paragraph([]), ...content],
              }
            }),
          },
        ]
      case 'blockquote':
      case 'footnoteDef':
        return blocks(n.content)
      case 'table':
        return (n.content ?? []).map((row) =>
          paragraph([{ type: 'text', text: (row.content ?? []).map(words).join(' ') || ' ' }]),
        )
      default: {
        const text = words(n)
        return text ? [paragraph(inline({ type: 'text', text }))] : []
      }
    }
  })
}

export function noticeDoc(markdown: string): DocJSON {
  const content = blocks(markdownToDoc(markdown).content)
  return { type: 'doc', content: content.length ? content : [paragraph([])] }
}

// Where a link of an announcement may lead (the server decides).
export const linkOk = (href: string) =>
  /^https:\/\/[^\s\\]+$/i.test(href) || /^mailto:[^\s?@]+@[^\s?@]+$/i.test(href) || /^\/(?![/\\])\S*$/.test(href)
// What is typed as a link: a bare address gets its scheme. Null when an announcement may not lead there.
export function linkOf(typed: string): string | null {
  const v = typed.trim()
  const href = /^[^\s:/?#]+@[^\s:/?#]+$/.test(v)
    ? `mailto:${v}`
    : /^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith('/')
      ? v
      : `https://${v}`
  return v && linkOk(href) ? href : null
}
