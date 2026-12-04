// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { click, installDomShims, mount, press, settle, type Mounted } from './harness'

// The harness acts the way a browser does, so what a test sees is what a person would.

beforeAll(installDomShims)

let m: Mounted | undefined
const realFrame = globalThis.requestAnimationFrame
afterEach(async () => {
  globalThis.requestAnimationFrame = realFrame
  await m?.unmount()
  m = undefined
})

const items = () => document.querySelectorAll('[role="menuitem"]').length

it('opens a menu once per click, so Escape closes it for good even when frames are slow', async () => {
  // A menu opens on the press, in the next animation frame. A browser's pointerdown says it came from a mouse, and
  // the click that follows is then left alone; without that the click opened the menu at once and the frame opened
  // it a second time, after an Escape pressed in between had closed it. Slow frames, as on a busy machine, leave that
  // gap open.
  globalThis.requestAnimationFrame = (cb) => realFrame(() => setTimeout(() => cb(performance.now()), 60))
  m = await mount(
    <DropdownMenu>
      <DropdownMenuTrigger aria-label="more">…</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>one</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
    { fixtures: true },
  )
  await click(document.querySelector('[aria-label="more"]'))
  await settle(() => items() > 0, 'the menu')
  await press(document.activeElement ?? document, 'Escape')
  await settle(() => items() === 0, 'the menu closed')
  await act(async () => {
    await new Promise((r) => setTimeout(r, 200))
  })
  expect(items()).toBe(0)
})
