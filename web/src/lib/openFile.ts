// A file of a space opened by a link: an attachment, mostly. With a connection the link itself does it (`linkOpening`).
// Two cases are taken from it here, as in both nothing would happen and nothing would be said:
//
//   - the engine in the app has the space (docs/api.md, "Kept spaces on a device"). An app saves what the server sends of a
//     file, whatever its type, and does the same with this one: it is read from the engine and handed over as a file the
//     page made. What the engine has not got it fetches, and says so when it cannot;
//   - the server has it, and cannot be reached: then it is the one that was opened here before (lib/openedFiles), if any.

import { toast } from 'sonner'
import { API_BASE } from '@/api/client'
import { DEVICE_BASE } from '@/api/engine'
import { tk } from '@/i18n/kept'
import { addressNow, linkOpening, nameOf } from './fileAddress'
import { cannotReach, fileHere, mayBeHere, noteOpened } from './openedFiles'
import { saveBlob } from './saveBlob'

const isFile = (url: string, base: string) =>
  (url.startsWith(`${base}/spaces/`) || url.startsWith(`${base}/shared/`)) &&
  url.split(/[?#]/, 1)[0]!.includes('/files/')

const said = (url: string) => `file:${url}`
const notHere = (url: string) => void toast.error(tk.file.notHere, { id: said(url) })

// One at a time of each: a second press while it is fetched does not save it twice.
const coming = new Set<string>()

async function saveFromDevice(url: string): Promise<void> {
  if (coming.has(url)) return
  coming.add(url)
  const id = said(url)
  const slow = setTimeout(() => toast.loading(tk.file.opening, { id }), 700)
  try {
    const res = await fetch(url, { credentials: 'same-origin' })
    const disposition = res.headers.get('Content-Disposition')
    if (res.ok && disposition !== null) {
      const file = await res.blob()
      clearTimeout(slow)
      toast.dismiss(id)
      saveBlob(nameOf(url, disposition), file)
      return
    }
    const why = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error
    clearTimeout(slow)
    if (res.status === 404) toast.error(tk.file.gone, { id })
    else if (why === 'not_cached') notHere(url)
    else toast.error(tk.file.failed, { id })
  } catch {
    clearTimeout(slow)
    toast.error(tk.file.failed, { id })
  } finally {
    coming.delete(url)
  }
}

async function saveOpened(url: string): Promise<void> {
  if (coming.has(url)) return
  coming.add(url)
  const id = said(url)
  const slow = setTimeout(() => toast.loading(tk.file.opening, { id }), 700)
  const file = await fileHere(url).finally(() => coming.delete(url))
  clearTimeout(slow)
  if (!file) return notHere(url)
  toast.dismiss(id)
  saveBlob(file.name, file)
}

/** For the press of a link to `url`. What is no file of a space, or can be reached, is left to the link. */
export function pressedFile(e: { preventDefault: () => void }, url: string): void {
  const now = addressNow(url)
  if (isFile(now, DEVICE_BASE)) {
    e.preventDefault()
    void saveFromDevice(now)
  } else if (isFile(now, API_BASE) && cannotReach()) {
    e.preventDefault()
    if (mayBeHere(now)) void saveOpened(now)
    else notHere(now)
  } else noteOpened(now)
}

/** Opens `url` where no link that leads there was pressed: the text of an editor has the address as it is written. */
export function openAddress(url: string): void {
  const now = addressNow(url)
  let taken = false
  pressedFile({ preventDefault: () => (taken = true) }, now)
  if (taken) return
  const link = document.createElement('a')
  link.href = now
  link.rel = 'noopener noreferrer'
  Object.assign(link, linkOpening(now))
  document.body.appendChild(link)
  link.click()
  link.remove()
}
