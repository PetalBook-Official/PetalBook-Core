// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { stopSlide } from '@/components/ui/slide'
import { forgetPlaces } from '@/lib/navPlaces'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { click, installDomShims, settle } from '@/testing/harness'
import { recordMotion } from '@/testing/motion'
import { openApp, where, type PhoneApp } from '@/testing/phoneApp'
import type { NavPage } from '@/lib/shell'

// What an app hears of a page that slides (docs/design/apps.md, 7.6): nothing before it moves, and then all of it in its order.

beforeAll(installDomShims)
const motion = recordMotion()

let app: PhoneApp | undefined
let shell: FakeShell
// The frames that the browser has not come to yet.
let frames: FrameRequestCallback[] = []
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  shell = installFakeShell({
    platform: 'android',
    calls: ['nav.bar', 'nav.page', 'nav.back.state', 'nav.back.done'],
    events: ['nav.select', 'nav.back'],
    controls: 'none',
  })
})
afterEach(async () => {
  stopSlide()
  vi.restoreAllMocks()
  await app?.close()
  shell.remove()
  app = undefined
})

const told = () => shell.calls.filter((c) => c.name === 'nav.page' || c.name === 'nav.bar')
const names = () => told().map((c) => c.name)
const pages = () => told().flatMap((c) => (c.name === 'nav.page' ? [c.payload as NavPage] : []))
const hold = () => {
  frames = []
  vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((f) => frames.push(f))
  shell.calls.length = 0
}
// The browser draws, until the page goes.
const draw = () =>
  act(async () => {
    for (let n = 0; n < 6; n++) for (const f of frames.splice(0)) f(performance.now())
    await Promise.resolve()
  })
const row = () => document.querySelector<HTMLElement>('main a[href*="/p/"]')

describe('a page that slides', () => {
  const start = async () => {
    app = await openApp((fx) => `/s/${fx.data.spaces[0]!.info.id}/`)
    await settle(() => row() !== null && told().length > 1, 'home')
    motion.start()
    hold()
  }

  it('is told of as it begins to move, and the bar after it', async () => {
    await start()
    await click(row())
    expect(where()).toContain('/p/')
    expect(motion.moved().length).toBeGreaterThan(0)
    expect(told()).toEqual([])
    await draw()
    expect(names().slice(0, 2)).toEqual(['nav.page', 'nav.bar'])
    expect(pages()[0]).toMatchObject({ how: 'open', ms: 400, began: expect.any(Number) })
    expect(told()[1]!.payload).toMatchObject({ visible: false })
  })

  it('was never there for the app where it is left before it moved', async () => {
    await start()
    await click(row())
    await act(async () => window.history.back())
    await settle(() => !where().includes('/p/'), 'home')
    await draw()
    expect(pages().filter((p) => p.how)).toEqual([])
    expect(told().every((c) => c.name !== 'nav.bar' || (c.payload as { visible: boolean }).visible)).toBe(true)
  })
})
