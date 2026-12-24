// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { FixtureServer } from '@/api/fixtures/server'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { settle } from '@/testing/harness'
import { openApp, type PhoneApp } from '@/testing/phoneApp'

// In a phone app a page that can be written in scrolls in a box of its own from the moment it is opened (ownScroll.ts).

let app: PhoneApp | null = null
let shell: FakeShell | null = null
beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.scrollTo = (() => {}) as typeof window.scrollTo
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null)
})
afterEach(async () => {
  await app?.close()
  app = null
  shell?.remove()
  shell = null
})
const page = (fx: FixtureServer, n = 0) => `/s/${fx.data.spaces[0]!.info.id}/p/${fx.data.spaces[0]!.pages[n]!.id}`
const own = () => document.querySelector('[data-own-scroll]')
const box = () => document.querySelector<HTMLElement>('[data-keyboard-scroller]')!
const there = () => settle(() => !!document.querySelector('.ProseMirror'), 'the page')

async function open(platform: 'ios' | 'android' | 'desktop' | null) {
  if (platform) shell = installFakeShell({ platform, events: [] })
  app = await openApp((fx) => page(fx), { coarse: true })
  await there()
}

describe('a page that can be written in', () => {
  it.each(['ios', 'android'] as const)('scrolls in its own box in an app on %s', async (platform) => {
    await open(platform)
    expect(own()).not.toBeNull()
    expect(box().className).toContain('overflow-y-auto')
  })

  it.each([null, 'desktop'] as const)(
    'scrolls with the document in a browser and on a desktop (%s)',
    async (platform) => {
      await open(platform)
      expect(own()).toBeNull()
    },
  )

  it('is where it was left when it is come back to, and a page that is opened is at its top', async () => {
    await open('ios')
    const scroll = (y: number) =>
      act(async () => {
        box().scrollTop = y
        box().dispatchEvent(new Event('scroll'))
      })
    await scroll(740)
    const first = window.location.pathname
    const second = page(app!.fx, 1)
    await act(async () => {
      window.history.pushState({ key: 'second', idx: 1 }, '', second)
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
    })
    await settle(() => window.location.pathname === second && !!own() && box().scrollTop === 0, 'the second page')
    await act(async () => window.history.back())
    await settle(() => window.location.pathname === first && !!own() && box().scrollTop === 740, 'the first page again')
  })
})
