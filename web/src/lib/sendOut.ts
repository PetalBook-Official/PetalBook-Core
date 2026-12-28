// Sending a page to another app (docs/design/apps.md §7.11): through the shell's sheet, or the browser's where there is
// no shell. A shell without `share.open` sends nothing, and its web view's `navigator.share` is not used.

import { fileUrl } from '@/api/client'
import { collectDefinitions } from '@/markdown/fromMdast'
import { parser } from '@/markdown/processors'
import type { MdNode } from '@/markdown/types'
import { resolveAddress } from './fileAddress'
import { inShell, openShareSheet, opensShareSheet, type ShareFailure, type ShareOut } from './shell'

export const TEXT_MAX = 50_000
export const FILES_MAX = 20
export const FILES_BYTES_MAX = 100 * 1024 * 1024
const TITLE_MAX = 300
const URL_MAX = 4096

const browserShares = () => !inShell() && typeof navigator.share === 'function'
// Whether there is a sheet to send a link or a text with, and one for files.
export const canSendOut = () => opensShareSheet() || browserShares()
export const sendsFiles = () => opensShareSheet()

// What the editor shows in place: pictures. Every other file is a link in the text.
export const isPicture = (path: string) => /\.(?:png|jpe?g|gif|webp|avif|svg|bmp|ico)$/i.test(path)

// The name of the file that a page is sent as: its title without what a file name cannot hold, at most 200 bytes.
export function fileName(title: string, extension: string): string {
  const safe = Array.from(title.replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]+/gu, ' ').replace(/^[\s.]+|[\s.]+$/g, ''))
  const bytes = new TextEncoder()
  let name = ''
  for (const c of safe) {
    if (bytes.encode(name + c).length > 200 - extension.length - 1) break
    name += c
  }
  return `${name.trim() || 'page'}.${extension}`
}
export const sendable = (url: string) => url.length <= URL_MAX

// Null once it is sent or the sheet is open, and where the person closed it. Called from the press itself: a browser
// opens its sheet for nothing else, so nothing is waited for before.
export async function sendOut(out: ShareOut): Promise<ShareFailure | null> {
  const title = out.title ? Array.from(out.title).slice(0, TITLE_MAX).join('') : undefined
  const sent = { ...out, title }
  if (!title) delete sent.title
  if (opensShareSheet()) return openShareSheet(sent)
  if (!browserShares()) return 'failed'
  const data = { title: sent.title, text: sent.text, url: sent.url }
  try {
    if (navigator.canShare && !navigator.canShare(data)) return 'failed'
    await navigator.share(data)
    return null
  } catch (e) {
    return (e as { name?: unknown } | null)?.name === 'AbortError' ? null : 'failed'
  }
}

export interface Attachment {
  // The address of this place, as the page would open it.
  path: string
  // What the other app is told it is called.
  name: string
}

const extension = (name: string) => /\.[A-Za-z0-9]{1,8}$/.exec(name)?.[0] ?? ''
// No path, and no mark that is not seen or turns the direction of the text.
const clean = (name: string) => name.replace(/[\p{Cc}\p{Cf}/\\]+/gu, ' ').trim()

// The files the page's text shows or links to, each once, in the order of the text.
export function pageAttachments(markdown: string, space: string, folder: string): Attachment[] {
  const tree = parser.runSync(parser.parse(markdown)) as MdNode
  const definitions = collectDefinitions(tree)
  const found = new Map<string, string>()
  const words = (n: MdNode): string => n.value ?? n.alt ?? (n.children ?? []).map(words).join('')
  const walk = (node: MdNode) => {
    const reference = node.type === 'linkReference' || node.type === 'imageReference'
    const address: unknown = reference ? definitions.get(node.identifier)?.url : node.url
    if (typeof address === 'string' && node.type !== 'definition') {
      const file = resolveAddress(address, folder)
      // A page of the space is not an attachment.
      if (file.kind === 'file' && file.path !== '/' && !/\.md$/i.test(file.path)) {
        const path = fileUrl(space, file.path)
        if (!found.has(path)) {
          const base = file.path.slice(file.path.lastIndexOf('/') + 1)
          const said = clean(words(node))
          const name = !said ? base : extension(said) ? said : said + extension(base)
          found.set(path, Array.from(name).slice(-200).join(''))
        }
      }
    }
    node.children?.forEach(walk)
  }
  walk(tree)
  return [...found].map(([path, name]) => ({ path, name }))
}
