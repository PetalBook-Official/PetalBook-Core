// A picture of a page whose file cannot be shown: in place of the system's question mark, a box of the picture's size
// that says which case it is, with a way to try again. It is drawn beside the <img> and is nothing of the page's text:
// the editor's node view and the reading view both put their <img> in a frame and have it watched here.

import { buttonVariants } from '@/components/ui/button'
import { t } from '@/i18n'
import { DEVICE_BASE } from '@/api/engine'
import { connection } from '@/api/exchange'
import { motionOk } from '@/lib/motion'
import { addressNow } from './fileAddress'
import { onSides } from './deviceSides'
import { keptPicture, letGoPicture } from './keptPicture'
import { cannotReach, mayBeHere, noteGone, noteOpened } from './openedFiles'

export type PictureFault = 'missing' | 'forbidden' | 'offline' | 'unshowable'

// `wait`: a server or a gateway that answered "not now" leaves the connection as it is, so nothing will say when to
// ask again (milliseconds: what it asked for, if it did). `there`: it says that the picture is there.
type Finding = { why: PictureFault; wait?: number; there?: boolean }

// What is tried without anybody's word for it, and after how long at the least. Then it stays for 重试.
const WAITS = [5_000, 15_000, 45_000]
const LONGEST_WAIT = 60_000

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
async function faultOf(src: string): Promise<Finding> {
  // (What the engine in the app has is on this device.)
  const here = src.startsWith(`${DEVICE_BASE}/`)
  if (navigator.onLine === false && !here) return { why: 'offline' }
  // A file of this site has a path from its root; anything else is another's.
  if (!/^\/(?!\/)/.test(src)) return { why: 'unshowable' }
  try {
    const { status, headers } = await fetch(src, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' })
    if (status === 404 || status === 410) return { why: 'missing' }
    if (status === 401 || status === 403) return { why: 'forbidden' }
    if (status === 502 || status === 503 || status === 504) {
      return { why: 'offline', wait: (Number(headers.get('Retry-After')) || 0) * 1000 }
    }
    return { why: 'unshowable', there: status === 200 && !!headers.get('Content-Type')?.startsWith('image/') }
  } catch {
    // Nothing answered: the connection is asked about, and says when it is back.
    if (!here) connection.failedOne(false)
    return { why: 'offline' }
  }
}

// A picture that is still to come fades in when it is there, once (index.css); one that is there already is simply drawn.
export function comesIn(img: HTMLImageElement): () => void {
  if (img.complete || !motionOk()) return () => {}
  const done = (e?: Event) => {
    img.removeAttribute('data-coming')
    if (e?.type === 'load') img.setAttribute('data-came', '')
    img.removeEventListener('load', done)
    img.removeEventListener('error', done)
  }
  img.setAttribute('data-coming', '')
  img.addEventListener('load', done)
  img.addEventListener('error', done)
  return done
}

// lucide's "image-off", as the rest of the app draws its icons.
const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="size-5 shrink-0"><path d="M2 2l20 20M10.41 10.41a2 2 0 1 1-2.83-2.83M13.5 13.5 6 21M18 12l3 3M3.59 3.59A1.99 1.99 0 0 0 3 5v14a2 2 0 0 0 2 2h14c.55 0 1.052-.22 1.41-.59M21 15V5a2 2 0 0 0-2-2H9"/></svg>'

// What takes the place of a picture that cannot be shown.
export interface Instead {
  // It failed, and why is being found out.
  asking(): void
  say(why: PictureFault, src: string): void
  // It is asked for once more.
  trying(): void
  // Nothing takes its place any more. `came`: the picture is there.
  over(came: boolean): void
}
export interface Watched {
  // What the picture is asked for by, also while the one kept here is shown in its place.
  address(): string | null
  // Asks for it once more, as somebody wants it.
  retry(): void
  // The address changed.
  reset(): void
  stop(): void
}

// Watches `img`, which stands alone in `frame`, with the box for one that cannot be shown.
export function watchPicture(frame: HTMLElement, img: HTMLImageElement): Watched {
  let box: HTMLElement | null = null
  let line: HTMLElement | null = null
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
      watched.retry()
    })
    box.append(line, retry)
    frame.append(box)
    frame.setAttribute('data-broken', '')
  }
  const watched = followPicture(img, {
    asking() {
      if (!box) make()
      box!.removeAttribute('aria-busy')
    },
    say(why, src) {
      if (!box || !line) return
      const name = pictureName(src)
      const words = name ? t.files.broken.named(t.files.broken[why], name) : t.files.broken[why]
      line.textContent = words
      line.title = words
      box.setAttribute('aria-label', [words, img.alt].filter(Boolean).join(' '))
    },
    trying: () => box?.setAttribute('aria-busy', 'true'),
    over(came) {
      box?.remove()
      box = line = null
      frame.removeAttribute('data-broken')
      // It comes in gently, once.
      if (came) frame.setAttribute('data-returned', '')
      else frame.removeAttribute('data-returned')
    },
  })
  return watched
}

// Watches `img`: finds out why it failed, asks for it again when that may help, and shows the one that is kept here while
// the server cannot be reached.
export function followPicture(img: HTMLImageElement, instead: Instead): Watched {
  let isOut = false
  let fault: PictureFault | null = null
  let trying = false
  // Counts the failures and the changes of address, so that a late answer about an earlier one is dropped.
  let turn = 0
  let unwatch: (() => void) | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  // The tries made on a guess, which are counted: a file that alone fails must not be asked for round and round.
  let guesses = 0
  let lookedTwice = false
  let stopped = false
  // Since when the server is asked for this address, at the latest.
  let began = Date.now()

  // The picture that is kept here, while it stands in for the server's: its own address, and the one it is for.
  let kept: { url: string; of: string } | null = null
  let looking = false
  let isUnfit = false
  // (After the guesses it is this file that fails, and that is said, unless nothing can be reached.)
  const mayStandIn = (of: string) => !isUnfit && (cannotReach() || guesses < WAITS.length) && mayBeHere(of)
  // The server's picture, while it is loaded beside the kept one.
  let beside: HTMLImageElement | null = null

  const address = () => (kept && img.getAttribute('src') === kept.url ? kept.of : img.getAttribute('src'))
  const src = () => address() ?? ''
  const release = () => {
    if (kept) letGoPicture(kept.url)
    kept = beside = null
  }
  const ask = (url: string) => {
    began = Date.now()
    img.setAttribute('src', addressNow(url))
  }
  // Shows the one that is kept, and says whether there is one.
  const standIn = async (): Promise<boolean> => {
    const of = src()
    if (kept || looking) return kept !== null
    looking = true
    const url = await keptPicture(of).finally(() => (looking = false))
    if (url === null) return false
    if (stopped || src() !== of) {
      letGoPicture(url)
      return false
    }
    kept = { url, of }
    // Hidden, a lazy picture would never be loaded.
    img.setAttribute('loading', 'eager')
    img.setAttribute('src', url)
    return true
  }
  // Asks for the server's while the kept one is shown, which stays until the other is there.
  const loadBeside = () => {
    if (!kept || beside || img.getAttribute('src') !== kept.url) return
    const { of } = kept
    const it = (beside = new Image())
    guesses++
    const asked = Date.now()
    it.addEventListener('load', () => {
      if (beside !== it) return
      beside = null
      // (The web view has it by now, and draws it at once.)
      ask(of)
      began = asked
    })
    it.addEventListener('error', () => void notBeside(it, of))
    it.src = addressNow(of)
  }
  const notBeside = async (it: HTMLImageElement, of: string) => {
    if (beside !== it) return
    const { why, wait } = await faultOf(addressNow(of))
    if (beside !== it) return
    beside = null
    if (why === 'offline' && wait === undefined && (cannotReach() || guesses < WAITS.length)) {
      // It may have come back while that was found out.
      if (connection.state() === 'good') loadBeside()
      return
    }
    // The server is there and this file is not to be had: the address fails once more, and says why.
    release()
    ask(of)
  }
  // Without a connection it is there at once, and with one the server's takes its place.
  let last = connection.state()
  const follow = () => {
    const before = last
    last = connection.state()
    if (kept && last === 'good') {
      if (before === 'away') guesses = 0
      loadBeside()
    } else if (!kept && cannotReach() && !(img.complete && img.naturalWidth > 0) && mayStandIn(src())) void standIn()
  }

  const again = () => {
    if (trying || !isOut) return
    clearTimeout(timer)
    trying = true
    instead.trying()
    // Hidden, a lazy picture would never be asked for.
    img.setAttribute('loading', 'eager')
    ask(src())
  }
  const back = () => {
    if (fault === 'offline') again()
  }
  const guess = () => {
    if (fault !== 'offline' || trying || guesses >= WAITS.length) return
    guesses++
    again()
  }
  const listen = () => {
    if (unwatch) return
    let was = connection.state()
    // Back after it was given up is news. A short doubt that passed is a guess: the drop may have been this file's
    // alone, and its failing is what raised the doubt.
    const off = connection.subscribe(() => {
      const before = was
      was = connection.state()
      if (was !== 'good') return
      if (before === 'away') back()
      else if (before === 'doubt') guess()
    })
    // Its space is asked of the device from now on, or of the server again.
    const offSides = onSides(back)
    window.addEventListener('online', back)
    unwatch = () => {
      off()
      offSides()
      window.removeEventListener('online', back)
    }
  }

  const clear = (came: boolean) => {
    turn++
    clearTimeout(timer)
    trying = false
    fault = null
    unwatch?.()
    unwatch = null
    isOut = false
    instead.over(came)
  }

  const failed = () => {
    const at = ++turn
    clearTimeout(timer)
    trying = false
    // (One that is kept and cannot be shown is not tried again: the address fails once more, and says why.)
    const broken = kept !== null && img.getAttribute('src') === kept.url
    const of = src()
    release()
    if (broken) {
      isUnfit = true
      return ask(of)
    }
    if (!cannotReach() || !mayStandIn(of)) return void tell(at)
    void standIn().then((is) => {
      if (!is && at === turn && !stopped) void tell(at)
    })
  }
  const tell = async (at: number) => {
    isOut = true
    instead.asking()
    const { why, wait, there } = await faultOf(src())
    if (at !== turn) return
    // The load may have been cut off by a drop that was over before the question: asked once more before the file is
    // blamed.
    if (there && !lookedTwice) {
      lookedTwice = true
      return again()
    }
    if (why === 'missing' || why === 'forbidden') noteGone(src())
    // The server is not there: the one that is kept, if any, instead of saying so.
    if (why === 'offline' && wait === undefined && mayStandIn(src()) && ((await standIn()) || at !== turn)) return
    fault = why
    instead.say(why, src())
    listen()
    if (wait !== undefined && guesses < WAITS.length) {
      timer = setTimeout(guess, Math.min(Math.max(wait, WAITS[guesses]!), LONGEST_WAIT))
    }
    // It came back before anybody listened.
    else if (wait === undefined && connection.state() === 'good') guess()
  }
  const loaded = () => {
    lookedTwice = false
    if (img.getAttribute('src') !== kept?.url) {
      guesses = 0
      release()
      isUnfit = false
      noteOpened(src(), { since: began })
    }
    if (isOut) clear(true)
  }

  img.addEventListener('error', failed)
  img.addEventListener('load', loaded)
  // (The editor gives it its address right after this.)
  let shown = () => {}
  const unfollow = connection.subscribe(follow)
  queueMicrotask(() => {
    if (stopped) return
    shown = comesIn(img)
    follow()
  })
  return {
    address,
    retry() {
      guesses = 0
      again()
    },
    // What was said is of the old one.
    reset() {
      clear(false)
      release()
      isUnfit = false
      guesses = 0
      lookedTwice = false
      began = Date.now()
    },
    stop() {
      clear(false)
      stopped = true
      release()
      unfollow()
      shown()
      img.removeEventListener('error', failed)
      img.removeEventListener('load', loaded)
    },
  }
}
