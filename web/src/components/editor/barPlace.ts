import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { useIsMobile, useTouchPhone } from '@/hooks/use-mobile'
import { keyboardSeen, useKeyboardOpen, useWindowTall } from '@/hooks/use-visual-viewport'
import { KEYBOARD_REST_MS, keyboardMove, keyboardTold, onKeyboardMove, whenStill } from '@/lib/keyboardMove'
import { hasEvent } from '@/lib/shell'
import { useHardwareKeyboard } from '@/hooks/use-hardware-keyboard'
import { motionOk } from '@/lib/motion'
import { typedIn } from '@/lib/typedIn'

// Where the editing bar is, which the size of the window says, not the kind of device. A window 768 px wide and
// TOP_MIN_HEIGHT tall or more has it at the top of the page, keyboard or not: it stays where it is while the keyboard
// comes and goes. A narrower or lower one has it above the on-screen keyboard while there is one. A narrow touch window
// has none at the top, and keeps it at the bottom of the page where the keyboard stays away (a keyboard of its own).

// The height, without the keyboard, from which five lines of text are left beside the bar at the top (keyboards up to
// about 390 px).
export const TOP_MIN_HEIGHT = 600

export type Place = 'top' | 'keyboard' | 'none'

export function barPlace({
  narrow,
  touch,
  tall,
  keyboard,
  editing,
  settled,
}: {
  // Narrower than 768 px.
  narrow: boolean
  // A touch screen that narrow.
  touch: boolean
  // TOP_MIN_HEIGHT or more without the keyboard.
  tall: boolean
  keyboard: boolean
  // The editor is being written in.
  editing: boolean
  // The keyboard has come, or has had its time to.
  settled: boolean
}): Place {
  if (editing && keyboard && (narrow || !tall)) return 'keyboard'
  if (narrow && touch) return editing && settled ? 'keyboard' : 'none'
  return 'top'
}

// How long the keyboard may take to begin to go once nothing has the focus any more.
const KEYBOARD_GOES_MS = 400

// (An app that goes to the background, or a window another one is used beside, takes the focus from the page as a whole, and
// the editor hears that it lost it. It is still where the text will go on, and where the focus comes back to.)
const hasFocus = (editor: Editor) => {
  if (editor.isDestroyed) return false
  const at = document.activeElement
  return editor.isFocused || (!!at && (editor.view.dom.contains(at) || !!at.closest('[data-editor-bar]')))
}

// Whether the editor is being written in: it has the focus (or something of the bar, a box for a link, does). Where the
// focus went to nothing that is typed in with the keyboard up, the keyboard goes now, and the writing is over when it is down: the page
// and the bar go with it (keyboardShell.ts). Without motion there is nothing to wait for.
function useEditing(editor: Editor | null): boolean {
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    if (!editor) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopWaiting: (() => void) | null = null
    let written = false
    const settle = (now: boolean) => {
      stopWaiting?.()
      stopWaiting = null
      setEditing((written = now))
    }
    const waitForKeyboard = () => {
      const end = () => settle(false)
      let stop = whenStill(end, KEYBOARD_GOES_MS)
      const news = () => {
        stop()
        const { at, ms } = keyboardMove()
        const left = keyboardSeen() ? KEYBOARD_GOES_MS : Math.max(0, at + ms + KEYBOARD_REST_MS - performance.now())
        stop = whenStill(end, left)
      }
      if (!keyboardSeen()) news()
      const unhear = onKeyboardMove(news)
      window.visualViewport?.addEventListener('resize', news)
      stopWaiting = () => {
        stop()
        unhear()
        window.visualViewport?.removeEventListener('resize', news)
      }
    }
    const check = () => {
      clearTimeout(timer)
      // Focus is between two elements for a moment when it moves; what it settled on is what counts.
      timer = setTimeout(() => {
        const now = hasFocus(editor)
        const nowhere = !typedIn()
        // (It may be on its way down already, when it was the keyboard that took the focus away.)
        const { at, ms } = keyboardMove()
        const goes = keyboardSeen() || at + ms > performance.now()
        if (stopWaiting && !now && nowhere) return
        if (!now && written && nowhere && goes && !editor.isDestroyed && motionOk()) waitForKeyboard()
        else settle(now)
      }, 0)
    }
    editor.on('focus', check)
    editor.on('blur', check)
    document.addEventListener('focusin', check)
    document.addEventListener('focusout', check)
    // (A press on the text of a page that still slides in has given the editor the focus before this listens.)
    check()
    return () => {
      clearTimeout(timer)
      stopWaiting?.()
      editor.off('focus', check)
      editor.off('blur', check)
      document.removeEventListener('focusin', check)
      document.removeEventListener('focusout', check)
    }
  }, [editor])
  return editing
}

// How long the keyboard on the screen may take to come up. Not there by then, it stays away: a phone with a keyboard of
// its own. (Shown at once, the bar would be seen at the bottom first, and then jump up with the keyboard.)
const KEYBOARD_COMES_MS = 800
// An app says when one comes, and is waited for: after its start the first took up to 1.9 s, and the bar was at the bottom
// before it, over an empty page, and then went to the keyboard. There the bar comes without a keyboard where the app says
// that there is one on the desk (at once) or that nothing is covered, where a key is heard that is not on the screen, or after this long without a word.
export const TOLD_MS = 4000
// Less than this covered is no keyboard on the screen, but the row of keys of another.
const KEYBOARD_MIN = 120

// The bar's place for this editor, and whether the page is laid out inside what the keyboard leaves (keyboardShell.ts):
// it is while the page is written in under a keyboard, wherever the bar is, and while the bar is at the bottom. The bar
// comes with the keyboard, stays while the device is turned, and goes when the writing ends (at once) or the keyboard is
// really gone (use-visual-viewport.ts).
// `stays` says whether the bar is still there once the keyboard on the screen is down, `comes` whether the bar would be
// above the keyboard if there were one.
export function useBarPlace(
  editor: Editor | null,
  writable: boolean,
): { place: Place; shell: boolean; stays: () => boolean; comes: boolean } {
  const narrow = useIsMobile()
  const touch = useTouchPhone()
  const tall = useWindowTall(TOP_MIN_HEIGHT)
  const keyboard = useKeyboardOpen()
  const editing = useEditing(editor)
  const [settled, setSettled] = useState(false)
  // Writing that ends is over at once; the next time waits for the keyboard again.
  if (settled && !editing) setSettled(false)
  // (With a keyboard on the desk none comes on the screen.)
  const hardware = useHardwareKeyboard()
  if (!settled && editing && (keyboard || hardware)) setSettled(true)
  useEffect(() => {
    if (!touch || !editing || settled) return
    const settle = () => setSettled(true)
    const says = hasEvent('keyboard')
    let timer = setTimeout(settle, says ? TOLD_MS : KEYBOARD_COMES_MS)
    const heard = () => {
      if (!says || (keyboardTold() ?? Infinity) >= KEYBOARD_MIN) return
      // (It may be the last word of a keyboard that went, with another on its way.)
      clearTimeout(timer)
      timer = setTimeout(settle, KEYBOARD_COMES_MS)
    }
    const unhear = onKeyboardMove(heard)
    // (A keyboard on the screen has no codes, or is seen before it is typed on.)
    const onKey = (e: KeyboardEvent) => e.code && e.code !== 'Unidentified' && settle()
    document.addEventListener('keydown', onKey, true)
    return () => {
      clearTimeout(timer)
      unhear()
      document.removeEventListener('keydown', onKey, true)
    }
  }, [touch, editing, settled])

  const writing = !!editor && editing && writable && editor.isEditable
  const place = barPlace({ narrow, touch, tall, keyboard, editing: writing, settled })

  // Whether the focus was last in the format bar or a menu of the bar. Without a keyboard on the screen nothing is
  // being written in then, and the focus is given back to the text all the same when that bar goes.
  const inBar = useRef(false)
  useEffect(() => {
    const at = (e: Event) => {
      const el = e.target instanceof Element ? e.target : null
      inBar.current = !!el?.closest('[data-editor-toolbar], [data-editor-menu]')
    }
    // (A press elsewhere ends it too: what takes no focus says nothing of it.)
    document.addEventListener('focusin', at)
    document.addEventListener('pointerdown', at, true)
    return () => {
      document.removeEventListener('focusin', at)
      document.removeEventListener('pointerdown', at, true)
    }
  }, [])

  // The bar that goes may have had the focus (a button of it, an open menu): the text takes it, before the check above
  // finds that nothing is being written in.
  const was = useRef(place)
  useLayoutEffect(() => {
    if (was.current === place) return
    was.current = place
    if (!editor || !writable || !editor.isEditable || !(writing || inBar.current)) return
    const at = document.activeElement
    const bars = '[data-editor-toolbar], [data-editor-bar] [role="toolbar"], [data-slot="dropdown-menu-content"]'
    if (!at || at === document.body || at.closest(bars)) editor.view.focus()
  }, [place, writing, writable, editor])

  const stays = useCallback(() => narrow && touch && !!editor && hasFocus(editor), [narrow, touch, editor])
  const comes = !!editor && writable && (narrow || !tall)
  return { place, shell: writing && (keyboard || place === 'keyboard'), stays, comes }
}

// How long after the page was opened, or the bar has gone, the next one is made.
export const BAR_AHEAD_MS = 1000

// Whether the bar above the keyboard is to be there, out of sight, before it is wanted (`on`: it may be; `up`: it is).
// Drawn and measured only as the keyboard comes, it takes the first frames of that movement: all its tools are drawn twice
// where they are fitted to the row, as on a phone on its side. One that has been up goes for good, and another is made.
export function useBarAhead(on: boolean, up: boolean): boolean {
  const [made, setMade] = useState(false)
  const [was, setWas] = useState(up)
  if (was !== up) setWas(up)
  if (made && (!on || (was && !up))) setMade(false)
  useEffect(() => {
    if (!on || up) return
    let timer: ReturnType<typeof setTimeout>
    const make = () => {
      // (Not while a keyboard may be on its way.)
      const { at, ms } = keyboardMove()
      if ((typedIn() && !keyboardSeen()) || at + ms + KEYBOARD_REST_MS > performance.now()) wait()
      else startTransition(() => setMade(true))
    }
    const wait = () => void (timer = setTimeout(make, BAR_AHEAD_MS))
    wait()
    return () => clearTimeout(timer)
  }, [on, up])
  return made
}
