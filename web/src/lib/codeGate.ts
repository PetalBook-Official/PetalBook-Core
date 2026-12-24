// A move to a page whose code has not been read, while the server may not answer: the person stays on the page they are
// on, with everything typed in it, rather than being brought back to it (docs/design/connection.md, "The code of a page").
//
// - Code that was read, or a server that was heard from a moment ago: the move is made at once, as ever.
// - Else the server is asked first, which takes one short answer; the page's shape and the reading of its code follow.
//   The code itself is not asked for meanwhile: a browser keeps an `import()` that hangs for as long as the page lives.
// - No answer: nothing is moved, and that is said. Once the server answers again the page is offered, and a press goes
//   there: by then the person may be typing again.
//
// Back and Forward have moved in the browser when the app hears of them. The router is not told until it is known, and
// where the page cannot be shown the browser is sent back the same way, so the address, the page and what is before and
// after it are what they were.
//
// This stands before the router, and so before its question about unsaved text: there is none about a page that is not
// left. In an app the code is in the package, and nothing here is done.

import { resolvePath, type Location, type To } from 'react-router'
import { toast } from 'sonner'
import { connection } from '@/api/exchange'
import { textIsHere } from '@/editor/leaveRule'
import { tcn } from '@/i18n/connection'
import type { ReadCode } from './chunk'
import { isAsking, withoutAsking } from './leaving'
import { inShell } from './shell'

// The code of the page at a path inside the app; null for one that has none of its own.
export type CodeAt = (pathname: string) => ReadCode | null

export const gatePace = {
  // Heard from within this: the page is not held back. Also the first pages of the app, which come right after an answer.
  fresh: 1_000,
  // Asking for longer than this is said.
  said: 1_000,
  // Offline, how long the browser has to find the code among what it keeps.
  kept: 500,
}

const TOAST = 'code-unread'

interface Update {
  action: string
  location: Location
  delta: number | null
}
interface Router {
  state: { location: Location }
  navigate: (to: any, opts?: any) => Promise<void>
}

export function codeGate(codeAt: CodeAt, go: (by: number) => void) {
  // Counts the moves: what waits for an answer is for the last one only.
  let turn = 0
  // Back or Forward that the router has not been told of: how far the browser is from the router's page.
  let ahead = 0
  // On the way back from there.
  let undoing: (() => void) | null = null
  let undone: Promise<void> = Promise.resolve()
  let move: Router['navigate'] = () => Promise.resolve()

  const unread = (pathname: string): ReadCode | null => {
    if (inShell()) return null
    const code = codeAt(pathname)
    if (!code || code.ready()) return null
    return navigator.onLine !== false && connection.heardWithin(gatePace.fresh) ? null : code
  }

  const canBeRead = async (code: ReadCode): Promise<boolean> => {
    if (navigator.onLine === false) {
      // A hint only: the server is asked all the same. The browser may still keep the file, and refuses at once what it
      // does not.
      const reached = connection.sure()
      const kept = code.quietly().then(() => code.ready() !== null)
      return new Promise((known) => {
        void kept.then((ok) => ok && known(true))
        void reached.then((ok) => (ok ? known(true) : setTimeout(() => known(code.ready() !== null), gatePace.kept)))
      })
    }
    if (connection.state() !== 'away') return connection.sure()
    // Said at once; asked all the same, so that it is known soon when it is over.
    void connection.knock()
    return false
  }

  let shown = false
  const clear = () => {
    if (shown) toast.dismiss(TOAST)
    shown = false
  }
  function next() {
    turn++
    clear()
  }

  // `again` makes the move once more.
  function say(again: () => void) {
    const mine = turn
    shown = true
    // That the text is safe is said only when there is some, and it is written on this device.
    const description = textIsHere() ? tcn.unread.kept : undefined
    toast.error(tcn.unread.title, { id: TOAST, description, duration: 10_000, action: undefined })
    const offer = () => {
      off()
      if (mine !== turn) return
      toast.success(tcn.unread.back, {
        id: TOAST,
        description: undefined,
        duration: 15_000,
        action: { label: tcn.unread.open, onClick: again },
      })
    }
    const off = connection.onBack(offer)
  }

  async function hold(code: ReadCode, pass: () => unknown, stay: () => void) {
    const mine = turn
    const slow = setTimeout(() => {
      shown = true
      toast.loading(tcn.unread.asking, { id: TOAST, description: undefined })
    }, gatePace.said)
    const ok = await canBeRead(code)
    clearTimeout(slow)
    if (mine !== turn) return
    if (!ok) return stay()
    clear()
    return pass()
  }

  // The browser goes back to the router's page.
  function undo() {
    const by = -ahead
    ahead = 0
    undone = new Promise((done) => {
      // It arrives, as the entries are there; should it not, the next move is not kept waiting for it.
      const late = setTimeout(() => undoing?.(), 1000)
      undoing = () => {
        clearTimeout(late)
        undoing = null
        done()
      }
    })
    go(by)
  }

  return {
    /** What the history tells the router. */
    heard(u: Update, tell: (u: Update) => void) {
      if (u.action !== 'POP') return tell(u)
      if (undoing) return undoing()
      next()
      // (The router's own place in the history is not known: nothing could be undone.)
      if (u.delta === null) return tell(u)
      const held = ahead !== 0
      const by = ahead + u.delta
      ahead = by
      // Back on the router's page before it was known. (Two entries may have the same place: that is a move.)
      if (by === 0 && held) return
      const pass = () => {
        ahead = 0
        tell({ ...u, delta: by })
      }
      const code = unread(u.location.pathname)
      if (!code) return pass()
      void hold(code, pass, () => {
        undo()
        say(() => void move(by))
      })
    },
    /** The router's `navigate` (a link, a button) with the gate before it. */
    watch(router: Router) {
      move = router.navigate.bind(router)
      const gated = (to: To | number | null, opts?: object): Promise<void> => {
        next()
        if (ahead !== 0) undo()
        const quiet = !isAsking()
        const act = () => {
          let made: Promise<void> = Promise.resolve()
          const make = () => void (made = undoing ? undone.then(() => move(to, opts)) : move(to, opts))
          if (quiet) withoutAsking(make)
          else make()
          return made
        }
        const code =
          to === null || typeof to === 'number'
            ? null
            : unread(resolvePath(to, router.state.location.pathname).pathname)
        if (!code) return act()
        return hold(code, act, () => say(() => void gated(to, opts))) as Promise<void>
      }
      router.navigate = gated
    },
  }
}
