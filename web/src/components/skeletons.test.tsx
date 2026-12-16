// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createElement, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import {
  ADMIN_MAIN,
  ADMIN_MAX,
  ADMIN_MAX_WIDE,
  EDITOR_COLUMN,
  EDITOR_TOOLBAR_COLUMN,
  HOME_COLUMN,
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
  it('frames a whole page in the console main, narrow or wide', () => {
    const h = draw(createElement(AdminFrameSkeleton))
    has(h.querySelector('[data-skeleton="admin-main"]'), `${ADMIN_MAIN} ${ADMIN_MAX}`)
    act(() => root!.render(createElement(AdminFrameSkeleton, { wide: true })))
    has(h.querySelector('[data-skeleton="admin-main"]'), `${ADMIN_MAIN} ${ADMIN_MAX_WIDE}`)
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
    ['components/admin/AdminLayout.tsx', 'ADMIN_MAX_WIDE'],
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
