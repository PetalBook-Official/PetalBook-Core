// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MS } from '@/lib/motion'
import { SidebarProvider } from '@/components/ui/sidebar'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { FileOpsProvider } from '@/components/files/FileOps'
import { AdminGate } from '@/components/admin/AdminGate'
import { installPageShims } from '@/components/editor/editorPageKit'
import PageEditor from '@/pages/PageEditor'
import { sharedSpace } from '@/api/fixtures/data/model'
import { t } from '@/i18n'
import { addPlan, tenancyOn } from '@/testing/adminScene'
import { click, mount, settle, type FxMounted } from '@/testing/harness'
import { exitGhostSwitch } from './exitGhost'
import { PageWithin } from './PageWithin'
import { sliding, stopSlide } from './slide'

// What takes the place of a page without an address of its own: the history of a document, a plan.

let played: { el: Element; frames: Keyframe[]; ms: number; finish: () => void }[] = []
let less = false
let phone = true
const W = window.innerWidth
const x = (px: number) => ({ transform: `translateX(${px}px)` })
const main = () => document.querySelector('main')!
const ways = () => played.filter((p) => p.el === main()).map((p) => p.frames)
const finish = () => [...played].forEach((p) => p.finish())
const copies = () => document.querySelectorAll('[data-page-copy]')

beforeAll(() => {
  installPageShims()
  exitGhostSwitch.off = false
  Object.assign(Element.prototype, {
    animate(this: Element, frames: Keyframe[], { duration }: { duration: number }) {
      const m = {
        onfinish: null as (() => void) | null,
        currentTime: 0,
        startTime: 0,
        playState: 'running',
        ready: Promise.resolve(),
        cancel: () => {},
        pause: () => {},
        play: () => {},
      }
      played.push({ el: this, frames, ms: duration, finish: () => m.onfinish?.() })
      return Object.assign(m, { finish: () => {}, finished: new Promise(() => {}) })
    },
  })
})
afterAll(() => {
  exitGhostSwitch.off = true
  delete (Element.prototype as { animate?: unknown }).animate
})
beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  played = []
  less = false
  phone = true
  window.dispatchEvent(new Event('pointerdown'))
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (media: string) =>
      ({
        matches: media.includes('reduced-motion') ? less : phone && /max-width: (767|639)/.test(media),
        media,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  )
  vi.spyOn(window, 'scrollTo').mockImplementation(
    ((o: ScrollToOptions) => void Object.assign(window, { scrollY: o.top })) as typeof window.scrollTo,
  )
})
afterEach(() => {
  stopSlide()
  vi.restoreAllMocks()
  Object.assign(window, { scrollY: 0 })
})

describe('a page within a page', () => {
  let root: Root
  let show: (on: boolean) => void
  function Two() {
    const [on, set] = useState(false)
    useEffect(() => void (show = set), [])
    return (
      <div>
        <main>
          <PageWithin open={on} />
          <p>{on ? 'inner' : 'outer'}</p>
        </main>
      </div>
    )
  }
  beforeEach(async () => {
    root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => root.render(<Two />))
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    document.body.innerHTML = ''
  })
  const turn = (on: boolean) => act(async () => show(on))
  const pop = (drawn: boolean | undefined, on: boolean) =>
    act(async () => {
      const e = new PopStateEvent('popstate')
      if (drawn !== undefined) Object.defineProperty(e, 'hasUAVisualTransition', { value: drawn })
      window.dispatchEvent(e)
      show(on)
    })

  it('opens from the right and goes back there, as every page does', async () => {
    expect(played).toEqual([])
    await turn(true)
    expect(ways()).toEqual([[x(W), x(0)]])
    expect(copies()[0]!.textContent).toBe('outer')
    expect(new Set(played.map((p) => p.ms))).toEqual(new Set([MS.page]))
    finish()
    await turn(false)
    expect(ways()[1]).toEqual([x(-W / 3), x(0)])
    finish()
    expect(copies()).toHaveLength(0)
    expect(sliding()).toBe(false)
  })

  it('begins at its top, and leaves the page as far down as it was', async () => {
    Object.assign(window, { scrollY: 420 })
    await turn(true)
    expect(window.scrollY).toBe(0)
    Object.assign(window, { scrollY: 90 })
    await turn(false)
    expect(window.scrollY).toBe(420)
  })

  it.each([
    ['has drawn', true, 0],
    ['does not say', undefined, 0],
    ['says it drew nothing of', false, 1],
  ])('is not drawn twice for a step that the browser %s', async (_what, drawn, count) => {
    await turn(true)
    finish()
    played = []
    await pop(drawn, false)
    expect(ways()).toHaveLength(count)
    await act(async () => void (await new Promise((r) => setTimeout(r, 5))))
    // Its own button is no such step, whatever the last one was.
    await turn(true)
    expect(ways()).toHaveLength(count + 1)
  })

  it('moves nothing with less motion, and nothing in a wide window', async () => {
    less = true
    await turn(true)
    await turn(false)
    less = false
    phone = false
    Object.assign(window, { scrollY: 300 })
    await turn(true)
    expect(window.scrollY).toBe(300)
    await turn(false)
    expect(played).toEqual([])
    expect(copies()).toHaveLength(0)
  })
})

describe('the pages that are such', () => {
  let m: FxMounted | undefined
  afterEach(async () => {
    await m?.unmount()
    m = undefined
  })
  const within = (page: React.ReactNode) => (
    <SidebarProvider>
      <main>{page}</main>
    </SidebarProvider>
  )

  it('the history of a document', async () => {
    m = await mount(null, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const space = sharedSpace(fx.data, 'editor').info.id
        const page = fx.on(space)('POST', '/pages', { folder: 'Notes', meta: { title: 'A page' }, body: 'text' })
          .body as { id: string }
        return [{ pathname: `/s/${space}/p/${page.id}`, state: { openHistory: true } }] as unknown as string[]
      },
      routes: [
        {
          path: '/s/:space/p/:id',
          element: within(
            <QuickCaptureProvider>
              <FileOpsProvider>
                <PageEditor />
              </FileOpsProvider>
            </QuickCaptureProvider>,
          ),
        },
      ],
    })
    const back = () =>
      [...(document.querySelector('main')?.querySelectorAll('button') ?? [])].find(
        (b) => b.textContent === t.history.back,
      )
    await settle(() => back() !== undefined && document.querySelector('.pb-prose') !== null, 'the history')
    played = []
    await click(back())
    expect(back()).toBeUndefined()
    expect(ways()).toEqual([[x(-W / 3), x(0)]])
    // The page is all that comes: nothing in it fades in besides.
    expect(played.filter((p) => 'opacity' in p.frames[0]!)).toHaveLength(1)
  })

  it('a plan of the administration', async () => {
    m = await mount(within(<AdminGate />), {
      signIn: true,
      entries: ['/admin/tenants/plans'],
      fixtures: {
        mode: 'accounts',
        empty: true,
        data: (d) => {
          tenancyOn(d)
          addPlan(d, 'team', 'Team')
        },
      },
    })
    const row = () =>
      document.querySelector('main')?.querySelector('[data-slot="data-cards"] li[data-row] button') ?? null
    await settle(() => row() !== null, 'the plans')
    played = []
    await click(row())
    expect(main().querySelector('[data-slot="plan-detail"]')).not.toBeNull()
    expect(ways()).toEqual([[x(W), x(0)]])
    finish()
    await click(main().querySelector('[data-slot="bar-back"]'))
    expect(main().querySelector('[data-slot="plan-detail"]')).toBeNull()
    expect(ways()[1]).toEqual([x(-W / 3), x(0)])
  })
})
