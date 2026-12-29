// What becomes of content another app shared (docs/design/apps.md §7.11): the text of a page, what the drop area takes,
// and the lines that name the files. All of it is untrusted: HTML is only ever read, never put into the page.

import { isHeic } from './attachmentTypes'
import { escapeLabel, imageMarkdown, isImageFile } from './imageFiles'
import type { SharedFile, SharedItem } from './shell'

export const DROP_TEXT_MAX = 20_000
const DROP_URL_MAX = 2048
const DROP_TITLE_MAX = 200

const unified = (text: string) => text.replace(/\r\n?/g, '\n')
const oneLine = (text: string) => text.replace(/[\s\p{Cc}]+/gu, ' ').trim()
const characters = (text: string, most: number) => Array.from(text).slice(0, most).join('')
export const lengthOf = (text: string) => Array.from(text).length
const isAddress = (text: string) => /^https?:\/\/\S+$/i.test(text)

const BLOCKS = new Set([
  ...['address', 'article', 'aside', 'blockquote', 'div', 'dl', 'dt', 'dd', 'figure', 'footer', 'h1', 'h2', 'h3'],
  ...['h4', 'h5', 'h6', 'header', 'hr', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tr', 'ul'],
])
const SKIPPED = new Set(['script', 'style', 'noscript', 'template', 'head', 'svg', 'math', 'iframe', 'object'])

/** The words of rich text: paragraphs, line breaks, links. The document is inert: nothing in it runs or is loaded. */
export function textFromHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  let out = ''
  const breaks = (n: number) => {
    if (out === '') return
    const have = /\n*$/.exec(out)![0].length
    out = out.replace(/[ \t]+$/, '') + '\n'.repeat(Math.max(0, n - have))
  }
  const walk = (node: Node, pre: boolean) => {
    if (node.nodeType === 3) {
      const text = pre ? node.nodeValue! : node.nodeValue!.replace(/[\t\n\r ]+/g, ' ')
      out += out === '' || out.endsWith('\n') ? text.replace(/^ /, '') : text
      return
    }
    if (node.nodeType !== 1) return
    const el = node as Element
    const tag = el.tagName.toLowerCase()
    if (SKIPPED.has(tag)) return
    if (tag === 'br') return void (out += '\n')
    const block = BLOCKS.has(tag) ? 2 : tag === 'li' ? 1 : 0
    if (block) breaks(block)
    if (tag === 'li') out += '- '
    const start = out.length
    for (const child of el.childNodes) walk(child, pre || tag === 'pre')
    const href = tag === 'a' ? (el.getAttribute('href') ?? '') : ''
    if (isAddress(href)) {
      const words = out.slice(start).trim()
      if (words === '') out += href
      else if (words !== href) out += ` (${href})`
    }
    if (block) breaks(block)
  }
  walk(doc.body, false)
  return out.trim()
}

/** The text of an item as it came: its plain text, else the words of its HTML. */
export const baseText = (item: SharedItem): string =>
  unified(item.text ?? (item.html === undefined ? '' : textFromHtml(item.html)))

// The text and the address, told apart: a text that is only an address counts as a link.
function parted(item: SharedItem, text: string): { text: string; url?: string; title: string } {
  const title = oneLine(item.title ?? '')
  const bare = text.trim()
  const url = item.url ?? (isAddress(bare) ? bare : undefined)
  return { text: url !== undefined && bare === url ? '' : text, url, title }
}
export const linkOf = (item: SharedItem, text = baseText(item)) => {
  const { url, title } = parted(item, text)
  return url === undefined ? null : { url, title }
}

// Inside <…> an address ends at `>`, and a `<` or a line break ends the link.
const inAngles = (url: string) => url.replace(/[<>\\\s]/g, (c) => encodeURIComponent(c))
const linkMarkdown = (url: string, title: string) =>
  title === '' || title === url ? url : `[${escapeLabel(title)}](<${inAngles(url)}>)`

/** The body of a page, without its files: '' when there is nothing to say. */
export function pageText(item: SharedItem, edited?: string): string {
  const { text, url, title } = parted(item, unified(edited ?? baseText(item)))
  let body = text
  if (url !== undefined) {
    if (text === '') body = linkMarkdown(url, title)
    else if (!text.includes(url)) body = `${text.replace(/\s+$/, '')}\n\n${linkMarkdown(url, title)}`
  }
  body = body.replace(/\s+$/, '')
  return body.trim() === '' ? '' : `${body}\n`
}

export type DropPiece = { kind: 'text'; text: string } | { kind: 'link'; url: string; title?: string }

/** The one item of the drop area that the text and the address become; null when there are neither. */
export function dropPiece(item: SharedItem, edited?: string): DropPiece | null {
  const { text, url, title } = parted(item, unified(edited ?? baseText(item)))
  const has = text.trim() !== ''
  if (url === undefined) return has ? { kind: 'text', text } : null
  if (!has) {
    if (lengthOf(url) > DROP_URL_MAX) return { kind: 'text', text: url }
    const named = characters(title, DROP_TITLE_MAX)
    return { kind: 'link', url, ...(named && { title: named }) }
  }
  return { kind: 'text', text: text.includes(url) ? text : `${text.replace(/\n+$/, '')}\n${url}` }
}

export const isPicture = (file: { type: string; name: string }) => isImageFile(file) || isHeic(file)

const shownName = (name: string) => oneLine(name) || 'file'
/** The line of a page that names a file which was uploaded to it. */
export const fileLine = (name: string, path: string, picture: boolean) =>
  picture ? imageMarkdown(shownName(name), path) : `[${escapeLabel(shownName(name))}](<${path}>)`

/** Which of the two choices an item is remembered and started with. */
export const kindOf = (item: { files: SharedFile[] }): 'files' | 'text' => (item.files.length ? 'files' : 'text')

// What a list calls an item: its link's title, its first words, or the name of its first file.
export function nameOf(item: SharedItem, edited?: string): string {
  const words = (edited ?? baseText(item)).split('\n').find((line) => line.trim() !== '')
  return characters(oneLine(item.title || words || item.url || item.files[0]?.name || ''), 80)
}
