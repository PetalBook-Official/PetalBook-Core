import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { Editor } from '@tiptap/core'
import { useKeyboardOpen } from '@/hooks/use-visual-viewport'
import { scrollerOf, viewOf } from '@/lib/keepPlace'
import { toolbarOf } from './toolbarOf'

// While the page is written in with the keyboard on the screen, wherever the editing bar is (barPlace.ts), the
// editor's page is laid out inside what the keyboard leaves in view, and nothing of it is placed by script while the
// page scrolls.
//
// The page's shell (the top bar, the page, and the row for the bar above the keyboard at its end) is fixed to the top of the layout
// viewport and is exactly as tall as the visual viewport (`--vvh`, written only when that height changes: the
// keyboard opening or closing, the phone turning). The page scrolls inside it, in its own scroller, and the bar is
// the shell's last row, in the normal flow: the browser's own scrolling moves nothing of it. The document cannot
// scroll then (`html[data-keyboard-shell]` hides its overflow, and the shell is out of the flow); iOS still pans
// the visual viewport to show the cursor when the keyboard opens, and so does Chrome on Android, so a pan is put back
// at once (rare and cheap once the document cannot scroll).
//
// A phone's bar is there without the keyboard too, when a keyboard of its own is used: the shell is then as tall as the
// window, and follows the height as an on-screen keyboard comes and goes.
//
// Off again the moment the writing is over or the keyboard is gone (the editor loses the focus, the page can no longer
// be written, the page is left): the attributes go, and the document is scrolled to show what the scroller showed.
// Where there is no visual viewport there is no keyboard, and nothing is done.
//
// The shell is placed across the room the page has in the flow (its parent), or, given a `host` (the panel of a side
// peek), across that. How far down it begins (`--kb-top`) is the stylesheet's: a panel's bar has nothing of the window's
// top in it, so its shell starts under that (edges.css).

export const SHELL_ATTR = 'data-keyboard-shell'

// What is placed against the text by others (the bubble over a selection, a link's and an image's popover) looks again
// when the window scrolls. When the page scrolls in a scroller of its own and not in the window, they are told when
// that scroller scrolls instead, once a frame. Returns what stops it.
export function forwardScroll(scroller: HTMLElement): () => void {
  let told = 0
  const onScroll = () => {
    if (told) return
    told = requestAnimationFrame(() => {
      told = 0
      window.dispatchEvent(new Event('scroll'))
    })
  }
  scroller.addEventListener('scroll', onScroll, { passive: true })
  return () => {
    scroller.removeEventListener('scroll', onScroll)
    cancelAnimationFrame(told)
  }
}

// In frames: how long a pan must stay the same before it counts as left there, and how long it is watched.
const SAME = 5
const WATCHED = 10
// The view of a browser that left a pan there and took it back when the shell was shown: from then on one frame is enough.
const leaves = new WeakSet<VisualViewport>()

export function useKeyboardShell(
  shellRef: RefObject<HTMLElement | null>,
  scrollerRef: RefObject<HTMLElement | null>,
  on: boolean,
  // The top bar is out of the way: the page has the shell's whole height.
  low: boolean,
  hostRef?: RefObject<HTMLElement | null>,
) {
  // Only asked as the shell comes: it stays as it is while the keyboard comes and goes under the bar of a phone.
  const keyboard = useKeyboardOpen()
  const now = useRef(keyboard)
  const wasOpen = useRef(keyboard)
  useLayoutEffect(() => {
    now.current = keyboard
  }, [keyboard])
  const moved = useRef(0)
  // The bar going or coming back while the shell is on moves the scroller by its height, and not the text in it. (Before
  // the effect below, which as it turns the shell on finds the bar as it is by then.)
  useLayoutEffect(() => {
    const shell = shellRef.current
    const scroller = scrollerRef.current
    const bar = shell?.querySelector<HTMLElement>(':scope > header')
    if (!bar || !scroller || !shell?.hasAttribute(SHELL_ATTR)) return
    if (low) moved.current = bar.offsetHeight - (parseFloat(getComputedStyle(shell).paddingTop) || 0)
    scroller.scrollTop += low ? -moved.current : moved.current
    if (!low) moved.current = 0
  }, [low, shellRef, scrollerRef])
  useLayoutEffect(() => {
    const shell = shellRef.current
    const scroller = scrollerRef.current
    const vv = typeof window === 'undefined' ? null : window.visualViewport
    if (!on || !shell || !scroller || !vv) return
    const root = document.documentElement

    // Across the page's width beside a sidebar (on a tablet): the place it has in the flow, or the panel it is in.
    // A `display: contents` wrapper has no box of its own: the nearest ancestor that has one is the place.
    let host = hostRef?.current ?? shell.parentElement ?? shell
    while (host.parentElement && getComputedStyle(host).display === 'contents') host = host.parentElement
    let left = NaN
    let width = NaN
    const place = () => {
      // Inside its line and padding, which is what the place keeps clear at the window's sides (edges.css).
      const box = getComputedStyle(host)
      const edge = (side: 'Left' | 'Right') =>
        (parseFloat(box[`border${side}Width`]) || 0) + (parseFloat(box[`padding${side}`]) || 0)
      const r = host.getBoundingClientRect()
      const x = r.left + edge('Left')
      const w = r.width - edge('Left') - edge('Right')
      if (x !== left) shell.style.setProperty('--kb-left', `${(left = x)}px`)
      if (w !== width) shell.style.setProperty('--kb-width', `${(width = w)}px`)
    }
    // (In the page's own pixels: a browser may zoom the page out for a moment while the phone turns.)
    const inView = () => (vv.scale === 1 ? vv.height : vv.height * vv.scale)
    let height = inView()
    const writeHeight = () => root.style.setProperty('--vvh', `${height}px`)

    // What is on the screen stays where it is: the top of the page, seen at `seen`, is put at the same place in the
    // scroller. iOS may pan as the keyboard opens, to show the cursor: that is left out, KeyboardBar shows the cursor's
    // line. With the keyboard up before (in the title, say) the pan is where the person is looking, and is kept.
    // (`scrollY` and the client coordinates have the pan in them on iOS, and not in every browser: only their sum is used.)
    const from = now.current && !wasOpen.current ? vv.pageTop - vv.offsetTop : vv.pageTop
    const seen = scroller.getBoundingClientRect().top + window.scrollY - from
    // Back to the top of the shell. `scrollTo` also takes back the pan on iOS, where `offsetTop` still says the old value
    // for a frame or a few; in Chrome on Android it does not, and only showing an element does. So the pan is watched:
    // once it has stayed the same for SAME frames and is still there, the shell is shown, and that no more once it did
    // not help. Where it helped, the next pan is answered after one frame, so that no jump is seen. A pan that goes on
    // changing is left alone after WATCHED frames, until the view says it scrolled again.
    let looking = 0
    let frames = 0
    let stuck = false
    const toTop = () => {
      window.scrollTo(0, 0)
      frames = WATCHED
      if (looking || stuck) return
      let last = NaN
      let same = 0
      const look = () => {
        looking = 0
        const pan = vv.offsetTop
        if (pan < 1 || vv.scale > 1.01) return
        same = pan === last ? same + 1 : 1
        last = pan
        if (same < (leaves.has(vv) ? 1 : SAME)) {
          if (--frames > 0) looking = requestAnimationFrame(look)
          return
        }
        stuck = true
        shell.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' })
        stuck = vv.offsetTop >= 1
        if (!stuck) leaves.add(vv)
      }
      looking = requestAnimationFrame(look)
    }
    place()
    writeHeight()
    shell.setAttribute(SHELL_ATTR, '')
    root.setAttribute(SHELL_ATTR, '')
    toTop()
    scroller.scrollTop = Math.max(0, scroller.getBoundingClientRect().top - seen)

    const onResize = () => {
      const now = inView()
      if (now !== height) {
        height = now
        writeHeight()
      }
      place()
    }
    // The only thing done while scrolling, and only when the document was moved after all. (Zoomed in with two
    // fingers, the person moves about in it.)
    const onScroll = () => {
      if (vv.scale > 1.01) return
      if (vv.offsetTop !== 0 || window.scrollY !== 0) toTop()
    }
    // The page's place can change with no resize of the window (a sidebar opening beside it).
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    sized?.observe(host)
    // The window no longer scrolls: what is placed against the text is told when the page does (forwardScroll).
    // Nothing of the shell or the bar is moved by this.
    const stopForwarding = forwardScroll(scroller)
    vv.addEventListener('resize', onResize)
    vv.addEventListener('scroll', onScroll)
    window.addEventListener('resize', onResize)
    return () => {
      sized?.disconnect()
      stopForwarding()
      cancelAnimationFrame(looking)
      vv.removeEventListener('resize', onResize)
      vv.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      const shown = scroller.getBoundingClientRect().top - scroller.scrollTop
      shell.removeAttribute(SHELL_ATTR)
      root.removeAttribute(SHELL_ATTR)
      root.style.removeProperty('--vvh')
      shell.style.removeProperty('--kb-left')
      shell.style.removeProperty('--kb-width')
      // (A page that is being left has nothing to show.)
      if (scroller.isConnected) {
        const top = scroller.getBoundingClientRect().top + window.scrollY
        window.scrollTo(0, Math.max(0, top - shown))
      }
    }
  }, [shellRef, scrollerRef, on, hostRef])
  // After the effect above, which asks how it was before.
  useLayoutEffect(() => {
    wasOpen.current = keyboard
  }, [keyboard])
}

const reveals = new WeakMap<Editor, () => void>()
// Brings the line with the cursor into view, a frame from now, while the page is in its shell (useCaretInView).
export const revealCaret = (editor: Editor) => reveals.get(editor)?.()

// Without the shell (a computer) the bars at the top of the page, or of its pane, lie over the line as well when the
// cursor goes up to one above the view. The same margins as in the shell; the scroll padding is there only while the
// text has the focus, for it is the whole page's.
function useCaretBelowBars(editor: Editor, on: boolean) {
  useEffect(() => {
    if (!on) return
    const room = () => {
      const scroller = scrollerOf(editor.view.dom)
      const under = viewOf(scroller).top - Math.max(0, scroller?.getBoundingClientRect().top ?? 0)
      return under > 0 ? under + 8 : 0
    }
    editor.view.setProps({
      scrollThreshold: {
        get top() {
          return room()
        },
        bottom: 0,
        left: 0,
        right: 0,
      },
      scrollMargin: {
        get top() {
          return room() || 5
        },
        bottom: 5,
        left: 5,
        right: 5,
      },
    })
    let padded: HTMLElement | null = null
    const unpad = () => {
      if (padded) padded.style.scrollPaddingTop = ''
      padded = null
    }
    // (Again with each move: the page may scroll in another box by then, and the bars have another height.)
    const pad = () => {
      const box = editor.isFocused ? (scrollerOf(editor.view.dom) ?? document.documentElement) : null
      if (box !== padded) unpad()
      padded = box
      if (box) box.style.scrollPaddingTop = `${room()}px`
    }
    editor.on('focus', pad)
    editor.on('blur', unpad)
    editor.on('selectionUpdate', pad)
    pad()
    return () => {
      editor.off('focus', pad)
      editor.off('blur', unpad)
      editor.off('selectionUpdate', pad)
      unpad()
      if (!editor.isDestroyed) editor.view.setProps({ scrollMargin: 5, scrollThreshold: 0 })
    }
  }, [editor, on])
}

// The line with the cursor stays in view while the page is in its shell. The format bar at the top of the page lies
// over the start of the scroller, so whatever scrolls the line into view is told to stop below it: the editor's own
// scrolling (typing, a block's move) by its scroll margin and threshold, and the browser's (an arrow key, a jump of its
// own) by the scroller's scroll padding. A move of the cursor that still ends under the bar is put right after it. And
// when the scroller gets shorter (the keyboard opening, the shell taking the page in, the phone turning) or a sheet
// comes up over the end of the page, the line is scrolled back into what is left. Never on a scroll.
export function useCaretInView(editor: Editor, on: boolean) {
  useCaretBelowBars(editor, !on)
  useEffect(() => {
    if (!on) return
    let frame = 0
    const scroller = editor.view.dom.closest<HTMLElement>('[data-keyboard-scroller]')
    // The height of the scroller's start that the bar covers: none where it is not there or is out of sight.
    const covered = () => {
      const toolbar = toolbarOf(editor)
      if (!scroller || !toolbar || getComputedStyle(toolbar).visibility === 'hidden') return 0
      return Math.max(0, toolbar.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top)
    }
    const room = () => {
      const under = covered()
      return under > 0 ? under + 8 : 0
    }
    const pad = () => {
      if (!scroller) return
      const under = room()
      scroller.style.scrollPaddingTop = under ? `${under}px` : ''
    }
    // (Read each time the editor scrolls, so the bar coming and going needs no telling. 5 is ProseMirror's own margin.)
    editor.view.setProps({
      scrollThreshold: {
        get top() {
          return room()
        },
        bottom: 0,
        left: 0,
        right: 0,
      },
      scrollMargin: {
        get top() {
          return room() || 5
        },
        bottom: 5,
        left: 5,
        right: 5,
      },
    })
    const caretNow = () => {
      if (editor.isDestroyed || !scroller) return null
      try {
        return editor.view.coordsAtPos(editor.state.selection.head)
      } catch {
        return null
      }
    }
    const show = () => {
      pad()
      const caret = caretNow()
      if (!caret || !scroller) return
      const box = scroller.getBoundingClientRect()
      // A sheet that is up covers the end of the page: the line is kept above it, where there is room.
      const sheet = document.querySelector('[data-keyboard-list]:not(.hidden)')?.getBoundingClientRect()
      const bottom = sheet && sheet.height > 0 ? Math.min(box.bottom, sheet.top) : box.bottom
      const below = caret.bottom - (bottom - 8)
      const above = box.top + Math.max(8, room()) - caret.top
      if (below > 0) scroller.scrollTop += below
      else if (above > 0) scroller.scrollTop -= above
    }
    // After a move of the cursor, only what the bar hides: a line further off is somewhere the person scrolled away
    // from, and is left to the scrolling of whoever moved the cursor.
    const clear = () => {
      pad()
      const caret = caretNow()
      const under = room()
      if (!caret || !scroller || !under) return
      const top = scroller.getBoundingClientRect().top
      const above = top + under - caret.top
      if (above > 0 && caret.bottom > top) scroller.scrollTop -= above
    }
    let after = 0
    const moved = () => {
      cancelAnimationFrame(after)
      after = requestAnimationFrame(clear)
    }
    editor.on('selectionUpdate', moved)
    editor.on('update', moved)
    reveals.set(editor, () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(show)
    })
    pad()
    // At once, before the new size is painted: a frame later the line would be seen to move a second time.
    // (Where there is no ResizeObserver, a test environment say, only the list opening is followed.)
    const ro = !scroller || typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(show)
    if (scroller) ro?.observe(scroller)
    return () => {
      reveals.delete(editor)
      editor.off('selectionUpdate', moved)
      editor.off('update', moved)
      cancelAnimationFrame(frame)
      cancelAnimationFrame(after)
      ro?.disconnect()
      if (scroller) scroller.style.scrollPaddingTop = ''
      if (!editor.isDestroyed) editor.view.setProps({ scrollMargin: 5, scrollThreshold: 0 })
    }
  }, [editor, on])
}

// What floats at the bottom of the window (a message, the label of the connection) keeps above the bar there.
export function useEditBarHeight(bar: HTMLElement | null) {
  useEffect(() => {
    if (!bar) return
    const root = document.documentElement
    const seen = new ResizeObserver(() => root.style.setProperty('--edit-bar', `${bar.offsetHeight}px`))
    seen.observe(bar)
    return () => {
      seen.disconnect()
      root.style.removeProperty('--edit-bar')
    }
  }, [bar])
}
