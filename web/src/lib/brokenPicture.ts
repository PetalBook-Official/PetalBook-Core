// A picture of a page whose file cannot be shown: in place of the system's question mark, a box of the picture's size
// that says which case it is, with a way to try again. It is drawn beside the <img> and is nothing of the page's text:
// the editor's node view and the reading view both put their <img> in a frame and have it watched here.

import { buttonVariants } from '@/components/ui/button'
import { t } from '@/i18n'
import { connection } from '@/api/exchange'

export type PictureFault = 'missing' | 'forbidden' | 'offline' | 'unshowable'

// The name the file was given: of a file of the space without the digits the store added (engine GivenName). "" where
// the address carries none.
export function pictureName(src: string): string {
  if (/^(data|blob):/i.test(src)) return ''
  const path = src.split(/[?#]/, 1)[0]!
  let name = path.slice(path.lastIndexOf('/') + 1)
  try {
    name = decodeURIComponent(name)
  } catch {
    // Taken as it is written.
  }
  if (!/\.[a-z0-9]{1,5}$/i.test(name)) return ''
  return /\/files\/assets\/[^/]+\/[^/]+$/.test(path) ? name.replace(/-[0-9a-f]{8}(?=\.[^.]+$)/, '') : name
}

// An <img> says only that it failed. A file of this site can be asked why; another site cannot (and is not asked).
async function faultOf(src: string): Promise<PictureFault> {
  if (navigator.onLine === false) return 'offline'
  // A file of this site has a path from its root; anything else is another's.
  if (!/^\/(?!\/)/.test(src)) return 'unshowable'
  try {
    const { status } = await fetch(src, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' })
    if (status === 404 || status === 410) return 'missing'
    if (status === 401 || status === 403) return 'forbidden'
    return status === 502 || status === 503 || status === 504 ? 'offline' : 'unshowable'
  } catch {
    // Nothing answered: the connection is asked about, and says when it is back.
    connection.failedOne(false)
    return 'offline'
  }
}

// lucide's "image-off", as the rest of the app draws its icons.
const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="size-5 shrink-0"><path d="M2 2l20 20M10.41 10.41a2 2 0 1 1-2.83-2.83M13.5 13.5 6 21M18 12l3 3M3.59 3.59A1.99 1.99 0 0 0 3 5v14a2 2 0 0 0 2 2h14c.55 0 1.052-.22 1.41-.59M21 15V5a2 2 0 0 0-2-2H9"/></svg>'

// Watches `img`, which stands alone in `frame`. Returns how to stop.
export function watchPicture(frame: HTMLElement, img: HTMLImageElement): { reset(): void; stop(): void } {
  let box: HTMLElement | null = null
  let line: HTMLElement | null = null
  let fault: PictureFault | null = null
  let trying = false
  // Counts the failures and the changes of address, so that a late answer about an earlier one is dropped.
  let turn = 0
  let unwatch: (() => void) | null = null

  const src = () => img.getAttribute('src') ?? ''

  const again = () => {
    if (trying || !box) return
    trying = true
    box.setAttribute('aria-busy', 'true')
    // Hidden under the box, a lazy picture would never be asked for.
    img.setAttribute('loading', 'eager')
    img.setAttribute('src', src())
  }
  const back = () => {
    if (fault === 'offline') again()
  }
  const listen = () => {
    if (unwatch) return
    const off = connection.onBack(back)
    window.addEventListener('online', back)
    unwatch = () => {
      off()
      window.removeEventListener('online', back)
    }
  }

  const clear = () => {
    turn++
    trying = false
    fault = null
    unwatch?.()
    unwatch = null
    box?.remove()
    box = line = null
    frame.removeAttribute('data-broken')
  }

  const make = () => {
    box = document.createElement('span')
    box.className = 'pb-picture-box'
    box.dataset.slot = 'broken-picture'
    box.contentEditable = 'false'
    box.setAttribute('role', 'group')
    const width = Number(img.getAttribute('width'))
    const height = Number(img.getAttribute('height'))
    if (width > 0) box.style.width = `${width}px`
    if (width > 0 && height > 0) box.style.aspectRatio = `${width} / ${height}`
    box.innerHTML = ICON
    line = document.createElement('span')
    line.className = 'pb-picture-line'
    line.setAttribute('role', 'status')
    const retry = document.createElement('button')
    retry.type = 'button'
    retry.className = buttonVariants({ variant: 'outline', size: 'lg' })
    retry.textContent = t.files.broken.retry
    retry.addEventListener('click', (e) => {
      // The picture may be a link.
      e.preventDefault()
      e.stopPropagation()
      again()
    })
    box.append(line, retry)
    frame.append(box)
    frame.setAttribute('data-broken', '')
  }

  const failed = () => {
    const at = ++turn
    trying = false
    if (!box) make()
    box!.removeAttribute('aria-busy')
    void faultOf(src()).then((why) => {
      if (at !== turn || !box || !line) return
      fault = why
      const name = pictureName(src())
      const words = name ? t.files.broken.named(t.files.broken[why], name) : t.files.broken[why]
      line.textContent = words
      line.title = words
      box.setAttribute('aria-label', [words, img.alt].filter(Boolean).join(' '))
      listen()
    })
  }
  const loaded = () => {
    if (!box) return
    clear()
    // It comes in gently, once.
    frame.setAttribute('data-returned', '')
  }

  img.addEventListener('error', failed)
  img.addEventListener('load', loaded)
  return {
    // The address changed: what was said is of the old one.
    reset() {
      clear()
      frame.removeAttribute('data-returned')
    },
    stop() {
      clear()
      img.removeEventListener('error', failed)
      img.removeEventListener('load', loaded)
    },
  }
}
