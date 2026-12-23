// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import type { FixtureData } from '@/api/fixtures/data/model'
import { createFixtureServer } from '@/api/fixtures/server'
import { shapeOfPath } from '@/components/admin/adminShapes'
import { installDomShims, settle } from '@/testing/harness'
import { addPage, addSpace } from '@/testing/adminScene'
import { AdminPagePlaceholder, EditorSkeleton, HomeSkeleton, ListSkeleton, RouteSkeleton } from './skeletons'

// The real page and the shape that stands in for it are drawn, and their containers compared class by class: a container
// of the real page that is changed (or written out again by hand) without its shape fails here.

beforeAll(() => {
  installDomShims()
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  }
})

let host: HTMLElement | undefined
let root: Root | undefined
const realFetch = globalThis.fetch
beforeEach(() => localStorage.clear())
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  host?.remove()
  document.body.innerHTML = ''
  globalThis.fetch = realFetch
  markSignedIn()
  root = host = undefined
  vi.resetModules()
})

async function boot(path: string, scene?: (d: FixtureData) => void) {
  const fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts', data: (d) => void scene?.(d) })
  globalThis.fetch = fixtureFetch(fx)
  const login = await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
  })
  expect(login.status).toBe(200)
  // The tour would stand over the page.
  localStorage.setItem('pb.onboarded', '1')
  window.history.pushState({}, '', path)
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
}

// A shape on its own, outside the page that is open.
function drawn(el: ReactElement): { el: HTMLElement; done: () => void } {
  const h = document.createElement('div')
  document.body.appendChild(h)
  const r = createRoot(h)
  act(() => r.render(el))
  return {
    el: h,
    done: () => {
      act(() => r.unmount())
      h.remove()
    },
  }
}

const same = (real: Element | null, shape: Element | null, ignore: string[] = []) => {
  expect(real, 'the real container').not.toBeNull()
  expect(shape, 'the shape').not.toBeNull()
  const list = (e: Element) =>
    (e.getAttribute('class') ?? '')
      .split(/\s+/)
      .filter((c) => c && !ignore.includes(c))
      .sort()
  expect(list(shape!)).toEqual(list(real!))
}
const ready = (sel: string) => settle(() => document.querySelector(sel) !== null, sel)

describe('the console', () => {
  for (const path of ['/admin/users', '/admin/security', '/admin']) {
    it(`${path}: the page column is the skeleton's`, async () => {
      await boot(path)
      await ready('[data-slot="admin-layout"] [data-slot="admin-main"]')
      const real = document.querySelector('[data-slot="admin-layout"] [data-slot="admin-main"]')
      const s = drawn(<AdminPagePlaceholder shape={shapeOfPath(path)} />)
      same(real, s.el.querySelector('[data-skeleton="admin-main"]'))
      s.done()
    })
  }
})

describe('the editor page', () => {
  it('has the skeleton’s column', async () => {
    let id = ''
    let space = ''
    await boot('/', (d) => {
      const s = addSpace(d, 'Mine')
      space = s.info.id
      id = addPage(s, 'A page')
    })
    await act(async () => {
      window.history.pushState({}, '', `/s/${space}/p/${id}`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await ready('textarea.pb-title')
    const real = document.querySelector('textarea.pb-title')!.closest('.group\\/title')
    const s = drawn(<EditorSkeleton toolbar />)
    same(real, s.el.querySelector('[data-skeleton="editor"]'), ['group/title'])
    s.done()
  })
})

describe('the home page and the lists', () => {
  it('the home column is the skeleton’s', async () => {
    await boot('/')
    await ready('[data-slot="home"]')
    const s = drawn(<HomeSkeleton />)
    same(document.querySelector('[data-slot="home"]'), s.el.querySelector('[data-skeleton="home"]'))
    s.done()
  })
  it('the tags page column is the list skeleton’s', async () => {
    await boot('/')
    await ready('[data-slot="home"]')
    const space = window.location.pathname.split('/')[2]
    await act(async () => {
      window.history.pushState({}, '', `/s/${space}/tags`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await ready('main, input')
    await settle(
      () => [...document.querySelectorAll('div')].some((e) => /max-w-\[760px\]/.test(e.className)),
      'the column',
    )
    const real = [...document.querySelectorAll('div')].find((e) => /max-w-\[760px\]/.test(e.className))
    const s = drawn(<ListSkeleton framed />)
    same(real ?? null, s.el.querySelector('[data-skeleton="list"]'))
    s.done()
  })
})

describe('the settings dialog', () => {
  it('has the skeleton’s body and size', async () => {
    await boot('/settings/profile')
    await ready('[data-slot="settings-dialog"] section')
    const dialog = document.querySelector('[data-slot="settings-dialog"]')!
    const s = drawn(<RouteSkeleton kind="settings" />)
    const shape = s.el.querySelector('[data-skeleton="settings"]')!
    same(dialog.querySelector('.scroll-gutter > div'), shape.querySelector('.scroll-gutter > div'))
    const size = (e: Element) => [...e.classList].filter((c) => /^md:(h|w)-\[/.test(c)).sort()
    expect(size(shape)).toEqual(size(dialog))
    s.done()
  })
})
