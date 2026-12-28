// The picture that was shown here before (lib/openedFiles), as an address for an <img> while the server cannot be reached.
// That address is good in this window alone, and only for as long as it stands in: whatever leaves the window with the
// picture, and whatever goes into a page, has the server's address in its place.

import { connection } from '@/api/exchange'
import { fileHere, mayBeHere } from './openedFiles'

// The server's address by the one that stands in for it.
const standing = new Map<string, string>()

/**
 * An address for the kept picture of `url`; null where it is not here, or where the server came back while it was read.
 * Whoever asked gives it to `letGoPicture`.
 */
export async function keptPicture(url: string): Promise<string | null> {
  if (!mayBeHere(url)) return null
  let isBack = false
  const off = connection.subscribe(() => (isBack ||= connection.state() === 'good'))
  const file = await fileHere(url).finally(off)
  if (!file || isBack) return null
  const kept = URL.createObjectURL(file)
  if (standing.size === 0) document.addEventListener('copy', copied)
  standing.set(kept, url)
  return kept
}
export function letGoPicture(kept: string): void {
  URL.revokeObjectURL(kept)
  standing.delete(kept)
  if (standing.size === 0) document.removeEventListener('copy', copied)
}

// As the web view itself writes an address into a copy, so that one made without a connection is the same as any other.
function whole(url: string): string {
  const a = document.createElement('a')
  a.href = url
  return a.href
}

/** What a picture shown at `src` is to be written as; null: it has no address that is good anywhere else. */
export function lastingAddress(src: string): string | null {
  const url = standing.get(src)
  if (url !== undefined) return whole(url)
  return /^blob:/i.test(src) ? null : src
}

// A text that is read is copied as it is drawn. (The editor writes the clipboard itself, from the page.)
function copied(e: ClipboardEvent): void {
  const selection = getSelection()
  if (e.defaultPrevented || !e.clipboardData || !selection || selection.isCollapsed) return
  // In a document of its own nothing of the copy is loaded.
  const copy = document.implementation.createHTMLDocument('').createElement('div')
  for (let i = 0; i < selection.rangeCount; i++) copy.append(selection.getRangeAt(i).cloneContents())
  const pictures = [...copy.querySelectorAll('img')]
  if (!pictures.some((img) => standing.has(img.getAttribute('src') ?? ''))) return
  for (const img of pictures) img.setAttribute('src', whole(lastingAddress(img.getAttribute('src') ?? '') ?? ''))
  for (const a of copy.querySelectorAll('a[href]')) a.setAttribute('href', whole(a.getAttribute('href')!))
  e.clipboardData.setData('text/html', copy.innerHTML)
  e.clipboardData.setData('text/plain', selection.toString())
  e.preventDefault()
}
