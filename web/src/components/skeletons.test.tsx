// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createElement, type ReactElement } from 'react'
import { t } from '@/i18n'
import { en } from '@/i18n/en'
import { zhCN } from '@/i18n/zh-CN'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import {
  ADMIN_MAIN,
  ADMIN_MAX,
  ADMIN_READABLE,
  EDITOR_COLUMN,
  EDITOR_TOOLBAR_COLUMN,
  HOME_COLUMN,
  IMPORT_COLUMN,
  LIST_COLUMN,
  NARROW_COLUMN,
  SETTINGS_BODY,
} from '@/components/layout/frames'
import {
  AdminFrameSkeleton,
  AdminPageSkeleton,
  CardsSkeleton,
  EditorSkeleton,
  HomeSkeleton,
  ListSkeleton,
  PanelSkeleton,
  RouteSkeleton,
  SectionSkeleton,
} from './skeletons'

// The loading shapes stand where the real page will be: the same container, width and padding, taken from the one
// constant the real component also uses, so they cannot drift apart.

const tokens = (c: string) => c.split(/\s+/).filter(Boolean)
const has = (el: Element | null, constant: string) => {
  expect(el).not.toBeNull()
  const have = tokens(el!.getAttribute('class') ?? '')
  for (const c of tokens(constant)) expect(have, `${c} in ${el!.getAttribute('class')}`).toContain(c)
}

let host: HTMLElement | undefined
let root: ReturnType<typeof createRoot> | undefined
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  host = undefined
  root = undefined
})
const draw = (el: ReactElement) => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(el))
  return host
}
const slot = (h: HTMLElement, s: string) => h.querySelector(`[data-skeleton="${s}"]`)

describe('every shape', () => {
  const shapes: [string, ReactElement][] = [
    ['editor', createElement(EditorSkeleton)],
    ['admin-page', createElement(AdminPageSkeleton)],
    ['admin-frame', createElement(AdminFrameSkeleton)],
    ['cards', createElement(CardsSkeleton)],
    ['section', createElement(SectionSkeleton)],
    ['panel', createElement(PanelSkeleton)],
    ['list', createElement(ListSkeleton)],
    ['home', createElement(HomeSkeleton)],
  ]
  for (const [name, el] of shapes)
    it(`${name} is busy and is made of skeleton bars`, () => {
      const h = draw(el)
      const top = slot(h, name)
      expect(top).not.toBeNull()
      expect(top!.getAttribute('aria-busy')).toBe('true')
      expect(h.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(1)
    })
})

describe('the loading label', () => {
  const trees: [string, ReactElement][] = [
    ['editor', createElement(EditorSkeleton, { toolbar: true })],
    ['admin page', createElement(AdminPageSkeleton, { tabs: true })],
    ['admin frame (a page and its cards inside)', createElement(AdminFrameSkeleton)],
    [
      'admin frame with a table',
      createElement(AdminFrameSkeleton, {
        shape: { tabs: true, content: 'table', wide: true, actions: false, detail: false },
      }),
    ],
    [
      'admin frame with a form',
      createElement(AdminFrameSkeleton, {
        shape: { tabs: true, content: 'form', wide: false, actions: false, detail: false },
      }),
    ],
    ['cards', createElement(CardsSkeleton)],
    ['section', createElement(SectionSkeleton)],
    ['panel', createElement(PanelSkeleton)],
    ['list', createElement(ListSkeleton)],
    ['home', createElement(HomeSkeleton)],
    ['route: editor', createElement(RouteSkeleton, { kind: 'editor' })],
    ['route: home', createElement(RouteSkeleton, { kind: 'home' })],
    ['route: list', createElement(RouteSkeleton, { kind: 'list' })],
    ['route: narrow', createElement(RouteSkeleton, { kind: 'narrow' })],
    ['route: import', createElement(RouteSkeleton, { kind: 'import' })],
    ['route: settings', createElement(RouteSkeleton, { kind: 'settings' })],
    ['route: admin', createElement(RouteSkeleton, { kind: 'admin' })],
  ]
  for (const [name, el] of trees)
    it(`${name} is announced once, in words`, () => {
      const h = draw(el)
      const status = h.querySelectorAll('[role="status"]')
      expect(status).toHaveLength(1)
      expect(h.querySelectorAll('[aria-busy="true"]')).toHaveLength(1)
      expect(status[0].querySelector('.sr-only')?.textContent).toBe(t.common.loading)
      expect(status[0].getAttribute('aria-busy')).toBe('true')
    })
  it('the label is in the other language too', () => {
    expect(zhCN.common.loading).not.toBe(en.common.loading)
    expect(zhCN.common.loading).not.toBe('')
  })
})

describe('the editor page', () => {
  it('has the editor column of the real page', () => {
    const h = draw(createElement(EditorSkeleton))
    has(slot(h, 'editor'), EDITOR_COLUMN)
  })
  it('has the toolbar strip in the real column only when asked', () => {
    const h = draw(createElement(EditorSkeleton, { toolbar: true }))
    has(h.querySelector('[data-skeleton="editor-toolbar"] > div'), EDITOR_TOOLBAR_COLUMN)
    act(() => root!.render(createElement(EditorSkeleton)))
    expect(h.querySelector('[data-skeleton="editor-toolbar"]')).toBeNull()
  })
})

describe('the console', () => {
  it('fills the content it stands in, with no column of its own', () => {
    const h = draw(createElement(AdminPageSkeleton, { tabs: true }))
    const top = slot(h, 'admin-page')!
    expect(top.className).not.toMatch(/max-w-/)
    expect(top.className).not.toMatch(/\bmx-auto\b/)
    expect(h.querySelector('[data-skeleton="tabs"]')).not.toBeNull()
  })
  it('frames a whole page in the one console main, its content narrow or wide', () => {
    const narrow = {
      tabs: false,
      content: 'form',
      wide: false,
      actions: false,
      detail: false,
    } as const
    const wide = {
      tabs: true,
      content: 'table',
      wide: true,
      actions: false,
      detail: false,
    } as const
    const h = draw(createElement(AdminFrameSkeleton, { shape: narrow }))
    has(h.querySelector('[data-skeleton="admin-main"]'), `${ADMIN_MAIN} ${ADMIN_MAX}`)
    // A form keeps the readable width for its content, at the left edge; the frame is the same.
    expect(h.querySelector('[data-skeleton="content"]')!.className).toContain(ADMIN_READABLE)
    act(() => root!.render(createElement(AdminFrameSkeleton, { shape: wide })))
    has(h.querySelector('[data-skeleton="admin-main"]'), `${ADMIN_MAIN} ${ADMIN_MAX}`)
    expect(h.querySelector('[data-skeleton="content"]')!.className).not.toContain(ADMIN_READABLE)
  })
})

describe('the other shapes', () => {
  it('the home page has the home column', () => {
    has(slot(draw(createElement(HomeSkeleton)), 'home'), HOME_COLUMN)
  })
  it('a list page has the list column when it frames itself', () => {
    has(slot(draw(createElement(ListSkeleton, { framed: true })), 'list'), LIST_COLUMN)
  })
  it('a list inside a column adds none', () => {
    const top = slot(draw(createElement(ListSkeleton)), 'list')!
    expect(top.className).not.toMatch(/max-w-|mx-auto/)
  })
  it('a panel and a section fill the width they are given', () => {
    const h = draw(createElement('div', null, createElement(PanelSkeleton), createElement(SectionSkeleton)))
    for (const s of ['panel', 'section']) {
      const c = slot(h, s)!.className
      expect(c).not.toMatch(/max-w-|mx-auto|py-10/)
    }
  })
})

describe('a route', () => {
  it('draws the top bar and the shape of its kind', () => {
    const kinds = {
      editor: [EDITOR_COLUMN],
      home: [HOME_COLUMN],
      list: [LIST_COLUMN],
      narrow: [NARROW_COLUMN],
      import: [IMPORT_COLUMN],
      settings: [SETTINGS_BODY],
    } as const
    for (const [kind, classes] of Object.entries(kinds)) {
      const h = draw(createElement(RouteSkeleton, { kind: kind as keyof typeof kinds }))
      expect(slot(h, 'topbar') !== null).toBe(kind !== 'settings')
      expect(h.querySelector('[aria-busy="true"]')).not.toBeNull()
      for (const c of classes) {
        const hit = [...h.querySelectorAll('[class]')].some((e) => tokens(c).every((t) => e.classList.contains(t)))
        expect(hit, `${kind} has ${c}`).toBe(true)
      }
      act(() => root!.unmount())
      host!.remove()
    }
    host = undefined
    root = undefined
  })
})

// The real components use the same constants as their skeletons.
const sources = import.meta.glob('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>
const src = (path: string) => sources[`/src/${path}`] ?? ''

describe('the real layout and its skeleton share one constant', () => {
  const pairs: [string, string][] = [
    ['components/editor/EditorSession.tsx', 'EDITOR_COLUMN'],
    ['components/editor/EditorSession.tsx', 'EDITOR_TOOLBAR_COLUMN'],
    ['components/admin/AdminLayout.tsx', 'ADMIN_MAIN'],
    ['components/admin/AdminLayout.tsx', 'ADMIN_MAX'],
    ['components/skeletons.tsx', 'ADMIN_MAX'],
    ['components/admin/AdminPageHeader.tsx', 'ADMIN_HEADER_ROW'],
    ['components/skeletons.tsx', 'ADMIN_HEADER_ROW'],
    ['components/admin/AdminPageHeader.tsx', 'ADMIN_HEADER_LINE'],
    ['components/skeletons.tsx', 'ADMIN_HEADER_LINE'],
    ['components/settings/SettingsRoute.tsx', 'SETTINGS_BODY'],
    ['components/home/HomePage.tsx', 'HOME_COLUMN'],
    ['pages/TagsPage.tsx', 'LIST_COLUMN'],
    ['pages/AllFoldersPage.tsx', 'LIST_COLUMN'],
    ['components/spaces/AllSpacesPage.tsx', 'LIST_COLUMN'],
    ['components/skeletons.tsx', 'EDITOR_COLUMN'],
    ['components/skeletons.tsx', 'ADMIN_MAIN'],
    ['components/skeletons.tsx', 'SETTINGS_BODY'],
    ['components/skeletons.tsx', 'HOME_COLUMN'],
    ['components/skeletons.tsx', 'LIST_COLUMN'],
  ]
  for (const [file, name] of pairs)
    it(`${file} uses ${name}`, () => {
      const text = src(file)
      expect(text).not.toBe('')
      expect(text).toContain(name)
    })

  it('the real columns no longer spell the widths out', () => {
    expect(src('components/editor/EditorSession.tsx')).not.toContain('max-w-[720px]')
    expect(src('components/home/HomePage.tsx')).not.toContain('max-w-3xl')
    expect(src('components/settings/SettingsRoute.tsx')).not.toContain('max-w-2xl')
  })
})

describe('no generic page skeleton where a shape is known', () => {
  const inScope = Object.keys(sources).filter(
    (p) =>
      /^\/src\/components\/(admin|settings|peek|organizations|spaces|notifications|drop|editor)\//.test(p) &&
      !p.endsWith('.test.tsx'),
  )
  it('finds the components', () => expect(inScope.length).toBeGreaterThan(50))
  it('none of them uses the centred 720px PageFallback', () => {
    const left = inScope.filter((p) => /\bPageFallback\b/.test(sources[p]))
    expect(left).toEqual([])
  })
  it('none of them draws its own centred 720px column of bars', () => {
    const left = inScope.filter(
      (p) =>
        p !== '/src/components/editor/EditorSession.tsx' &&
        /max-w-\[720px\][^"'`]*/.test(sources[p]) &&
        /<Skeleton/.test(sources[p]),
    )
    expect(left).toEqual([])
  })
})

describe('a site administrator in a tenant’s console', () => {
  it('draws the scope bar above the frame only where the shape says so', async () => {
    const { shapeOfPath } = await import('@/components/admin/adminShapes')
    const scoped = draw(
      createElement(AdminFrameSkeleton, { shape: { ...shapeOfPath('/admin/t/acme/users'), scoped: true } }),
    )
    const bar = slot(scoped, 'scope-bar')
    expect(bar).not.toBeNull()
    expect(bar!.nextElementSibling?.contains(slot(scoped, 'admin-main'))).toBe(true)
    act(() => root?.unmount())
    host?.remove()
    // The address alone does not say it: the console sets it once the list of scopes is known.
    expect(shapeOfPath('/admin/t/acme/users').scoped).toBeFalsy()
    const own = draw(createElement(AdminFrameSkeleton, { shape: shapeOfPath('/admin/users') }))
    expect(slot(own, 'scope-bar')).toBeNull()
  })
})

describe('the page of one person or one tenant', () => {
  it('waits for its data with the detail shape (a way back, a picture)', async () => {
    const files = [
      (await import('@/components/admin/TenantPage.tsx?raw')).default,
      (await import('@/components/admin/users/PersonPage.tsx?raw')).default,
    ]
    for (const src of files) {
      const uses = src.match(/<AdminPageSkeleton[^>]*\/>/g) ?? []
      expect(uses.length).toBeGreaterThan(0)
      for (const u of uses) expect(u).toMatch(/\bdetail\b/)
    }
  })
})
