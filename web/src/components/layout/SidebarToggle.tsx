import { useCallback } from 'react'
import { useLocation } from 'react-router'
import { movedByWidth, SidebarTrigger, useSidebar } from '@/components/ui/sidebar'
import { has } from '@/lib/shell'
import { UpdateDot } from '@/components/update/UpdateDot'
import { useUpdateWaits } from '@/lib/appUpdate'
import { tup } from '@/i18n/update'
import { flow, motionOk, SIDE } from '@/lib/motion'
import { isDocumentPath, isFolderPath } from '@/lib/navEntries'
import { t } from '@/i18n'
import { justWentBack } from './BackButton'

// The button that opens and closes the sidebar lives in two places: in the
// sidebar's own header, and in the page's top bar while the sidebar is out of
// sight (collapsed, or the off-canvas sheet on a phone). Only one is mounted at
// a time, so a click that moves it must hand focus to its other self.
let refocus = false
const hand = () => {
  refocus = true
  setTimeout(() => (refocus = false), 300)
}

// On a touch screen the two are two states that are told apart at a glance: shut, it floats in the bar like the bell;
// open, it is on, in the color of the theme. A mouse has one look for both.
type Where = 'sidebar' | 'topbar'
const LOOK: Record<Where, string> = {
  topbar:
    'bar-button pointer-coarse:rounded-lg pointer-coarse:border-input pointer-coarse:bg-background pointer-coarse:max-sm:border-transparent',
  // (`&&&&&`: it stays on under a mouse too, on a touch screen that has one; the plain button's hover is stronger than one
  // class.)
  sidebar:
    'pointer-coarse:rounded-full pointer-coarse:[&&&&&]:bg-primary/14 pointer-coarse:[&&&&&]:hover:bg-primary/20 pointer-coarse:[&&&&&]:text-primary',
}
// The plain button is filled while what it opened is there, which is for menus: the sidebar stays open, and to a mouse its
// button looks as it does shut, also under the pointer.
const PLAIN =
  'aria-expanded:bg-transparent aria-expanded:hover:bg-muted aria-expanded:active:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_8%)] dark:aria-expanded:hover:bg-muted/50 dark:aria-expanded:active:bg-muted'
const SIZE: Record<Where, string> = {
  topbar: 'size-9 shrink-0',
  sidebar: 'shrink-0 pointer-coarse:[&>svg]:size-5!',
}

// How it stood as it left, for the other one that takes its place in the same change of the page: that one goes on from
// there, with its colors and from its place.
let left: { where: Where; at: number; x: number; look: Keyframe } | null = null
const LOOKS = ['color', 'backgroundColor', 'borderColor', 'boxShadow'] as const
// (Not where the window's width moved the sidebar: the button is in its place at once then.)
const moves = () => motionOk() && !movedByWidth() && window.matchMedia('(pointer: coarse)').matches

function goOn(el: HTMLButtonElement, where: Where) {
  const from = left
  left = null
  if (!from || from.where === where || performance.now() - from.at > 100) return
  if (!moves()) return
  const by = from.x - el.getBoundingClientRect().x
  flow(el, { ...from.look, translate: `${by}px 0` }, SIDE)
}

export function SidebarToggle({
  where,
  className,
  always,
}: {
  where: Where
  className?: string
  // In the group of a window's buttons it is there on every page.
  always?: boolean
}) {
  const { isMobile, state, openMobile } = useSidebar()
  const { pathname } = useLocation()
  const waits = useUpdateWaits()
  // A phone's shell that draws the bar has no drawer: what is in it is on Home and on "Me" too. Nor has a document or
  // a folder, which has Back there (TopBar).
  const drawer = isMobile && !has('nav.bar') && (!!always || !(isDocumentPath(pathname) || isFolderPath(pathname)))
  const visible =
    where === 'sidebar' ? !isMobile && state === 'expanded' : drawer || (!isMobile && state === 'collapsed')
  // Takes focus when it appears because the other one was just clicked.
  const take = useCallback(
    (el: HTMLButtonElement | null) => {
      if (!el) return
      goOn(el, where)
      if (refocus) {
        refocus = false
        el.focus()
      }
      return () => {
        if (!moves()) return
        const now = getComputedStyle(el)
        const look = Object.fromEntries(LOOKS.map((k) => [k, now[k]]))
        left = { where, at: performance.now(), x: el.getBoundingClientRect().x, look }
      }
    },
    [where],
  )
  if (!visible) return null
  // In the top bar it is as big as the other buttons there (the 40 px tap area); in the sidebar's header it stays small.
  // A group it stands in gives it the group's size (WindowButtons).
  return (
    <SidebarTrigger
      ref={take}
      // With the sidebar shut, this leads to the card of a version that is ready.
      aria-label={waits && where === 'topbar' && !isMobile ? tup.dot(t.nav.toggleSidebar) : t.nav.toggleSidebar}
      aria-expanded={isMobile ? openMobile : state === 'expanded'}
      className={`relative ${PLAIN} ${LOOK[where]} ${className ?? SIZE[where]}`}
      onClick={hand}
      // The second press of a double press on Back lands here on a phone: it is not a press of this button. (The
      // keyboard's has no count.)
      onClickCapture={(e) => {
        if (where === 'topbar' && isMobile && e.detail > 0 && justWentBack()) e.stopPropagation()
      }}
    >
      {where === 'topbar' && !isMobile && <UpdateDot />}
    </SidebarTrigger>
  )
}
