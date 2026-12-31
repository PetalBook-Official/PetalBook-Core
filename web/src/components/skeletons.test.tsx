// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactElement } from 'react'
import { t } from '@/i18n'
import { ROW_ONE, ROW_TWO } from '@/lib/listRow'
import { installDomShims } from '@/testing/harness'
import { en } from '@/i18n/en-US'
import { zhCN } from '@/i18n/zh-CN'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import {
  ADMIN_MAIN,
  ADMIN_MAX,
  ADMIN_READABLE,
  editorColumn,
  editorToolbarColumn,
  HISTORY_COLUMN,
  sourceColumn,
  HOME_COLUMN,
  IMPORT_COLUMN,
  LIST_COLUMN,
  NARROW_COLUMN,
  SETTINGS_BODY,
} from '@/components/layout/frames'
import {
  AdminPagePlaceholder,
  AdminPageSkeleton,
  BorderedListSkeleton,
  PageEntriesSkeleton,
  PersonCardsSkeleton,
  CardRowsSkeleton,
  CardsSkeleton,
  EditorSkeleton,
  HistorySkeleton,
  HomeSkeleton,
  ListSkeleton,
  PanelSkeleton,
  RolesSkeleton,
  RouteSkeleton,
  SectionSkeleton,
  SettingsRowsSkeleton,
  SettingsTableSkeleton,
  SourceSkeleton,
  StackSkeleton,
  StepsCardSkeleton,
  TableSkeleton,
} from './skeletons'
import { CARD_PAIRS, columns } from './admin/home/tileColumns'
import { PAGE_WIDTHS } from '@/lib/pageWidth'
import { SettingsRow, SettingsRows, SettingsSection } from './settings/SettingsParts'
import { SETTING_COLS, SETTING_CTL, SETTING_HEAD, SETTING_ROW_SPACE } from './admin/settings/rowLayout'

// The loading shapes stand where the real page will be: the same container, width and padding, taken from the one
// constant the real component also uses, so they cannot drift apart.

const tokens = (c: string) => c.split(/\s+/).filter(Boolean)
const has = (el: Element | null, constant: string) => {
  expect(el).not.toBeNull()
  const have = tokens(el!.getAttribute('class') ?? '')
  for (const c of tokens(constant)) expect(have, `${c} in ${el!.getAttribute('class')}`).toContain(c)
}

beforeAll(installDomShims)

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
    ['admin-frame', createElement(AdminPagePlaceholder)],
    ['cards', createElement(CardsSkeleton)],
    ['section', createElement(SectionSkeleton)],
    ['settings-table', createElement(SettingsTableSkeleton)],
    ['table', createElement(TableSkeleton)],
    ['card-rows', createElement(CardRowsSkeleton)],
    ['steps', createElement(StepsCardSkeleton)],
    ['roles', createElement(RolesSkeleton)],
    ['panel', createElement(PanelSkeleton)],
    ['list', createElement(ListSkeleton)],
    ['home', createElement(HomeSkeleton)],
    ['source', createElement(SourceSkeleton)],
    ['history', createElement(HistorySkeleton)],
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
    ['admin frame (a page and its cards inside)', createElement(AdminPagePlaceholder)],
    [
      'admin frame with a table',
      createElement(AdminPagePlaceholder, {
        shape: { tabs: true, content: 'table', wide: true, actions: false, detail: false },
      }),
    ],
    [
      'admin frame with a form',
      createElement(AdminPagePlaceholder, {
        shape: { tabs: true, content: 'form', wide: false, actions: false, detail: false },
      }),
    ],
    ['cards', createElement(CardsSkeleton)],
    ['section', createElement(SectionSkeleton)],
    ['sections', createElement(SectionSkeleton, { sections: 3 })],
    ['settings table', createElement(SettingsTableSkeleton)],
    ['table', createElement(TableSkeleton)],
    ['card rows', createElement(CardRowsSkeleton)],
    ['steps', createElement(StepsCardSkeleton)],
    ['roles', createElement(RolesSkeleton)],
    [
      'a stack of shapes',
      createElement(
        StackSkeleton,
        null,
        createElement(SectionSkeleton, { rows: 1, help: true }),
        createElement(SectionSkeleton, { table: true, description: false }),
      ),
    ],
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
    has(slot(h, 'editor'), editorColumn('standard'))
  })
  it('has the toolbar strip in the real column only when asked', () => {
    const h = draw(createElement(EditorSkeleton, { toolbar: true }))
    has(h.querySelector('[data-skeleton="editor-toolbar"] > div'), editorToolbarColumn('standard'))
    act(() => root!.render(createElement(EditorSkeleton)))
    expect(h.querySelector('[data-skeleton="editor-toolbar"]')).toBeNull()
  })
  for (const width of PAGE_WIDTHS)
    it(`stands in the ${width} column, toolbar and text alike`, () => {
      const h = draw(createElement(EditorSkeleton, { toolbar: true, width }))
      has(slot(h, 'editor'), editorColumn(width))
      has(h.querySelector('[data-skeleton="editor-toolbar"] > div'), editorToolbarColumn(width))
    })
  it('the three widths are three different columns', () => {
    expect(new Set(PAGE_WIDTHS.map(editorColumn)).size).toBe(3)
    expect(editorColumn('standard')).toContain('max-w-[39rem]')
    expect(editorColumn('wide')).toContain('max-w-[52rem]')
    expect(editorColumn('full')).toContain('max-w-none')
    // On a phone every width is the whole pane.
    for (const w of ['standard', 'wide'] as const) expect(editorColumn(w)).toContain('max-md:max-w-none')
  })
})

// What the source view shows while it loads is lines of text in the editor's column, not the rows of a table or a list
// (the settings rows it once stood in with had blocks at the right and ran the full width).
describe('the source view while it loads', () => {
  it('is a few lines of different lengths, left to right, in the source column', () => {
    const h = draw(createElement(SourceSkeleton))
    const top = slot(h, 'source')!
    has(top, 'mx-auto w-full max-w-(--pb-source-max) px-5 pt-6')
    has(top, sourceColumn('standard'))
    const bars = [...top.querySelectorAll('[data-slot="skeleton"]')]
    expect(bars.length).toBeGreaterThanOrEqual(6)
    expect(
      new Set(bars.map((b) => tokens(b.getAttribute('class') ?? '').find((c) => c.startsWith('w-')))).size,
    ).toBeGreaterThan(3)
    // Lines of text, not a table or a list: no rows, no block at the end of a line, no divider.
    expect(top.querySelector('[data-skeleton-row]')).toBeNull()
    expect(top.querySelector('.divide-y, .rounded-lg.border, .ml-auto, .rounded-full')).toBeNull()
    // Each bar has the height of the text it stands for.
    for (const b of bars) expect(tokens(b.getAttribute('class') ?? '')).toContain('h-3.5')
  })
  for (const width of PAGE_WIDTHS)
    it(`follows the ${width} width`, () => {
      has(slot(draw(createElement(SourceSkeleton, { width })), 'source'), sourceColumn(width))
    })
  it('the real editor takes its column from the same place', () => {
    expect(src('components/editor/EditorSession.tsx')).toContain('sourceColumn(width)')
    expect(src('components/editor/EditorSession.tsx')).toContain('<SourceSkeleton')
    expect(src('source/SourceEditor.tsx')).toContain('--pb-source-max')
  })
  it('is the shape the page loads in when the person edits the source or both', () => {
    const only = draw(createElement(EditorSkeleton, { mode: 'source', width: 'wide' }))
    expect(slot(only, 'source')).not.toBeNull()
    expect(slot(only, 'editor')).toBeNull()
    const both = draw(createElement(EditorSkeleton, { mode: 'split', toolbar: true }))
    expect(slot(both, 'source')).not.toBeNull()
    expect(slot(both, 'editor')).not.toBeNull()
    expect(slot(both, 'editor-toolbar')).not.toBeNull()
    // Announced once, whatever it is made of.
    expect(both.querySelectorAll('[role="status"]')).toHaveLength(1)
  })
})

describe('the history view while it loads', () => {
  it('is the row of its title and lines of text, not settings rows', () => {
    const h = draw(createElement(HistorySkeleton))
    const top = slot(h, 'history')!
    has(top.querySelector(':scope > div:last-child'), HISTORY_COLUMN)
    expect(top.querySelector('[data-skeleton-row]')).toBeNull()
  })
  it('the real history takes its column from the same place', () => {
    expect(src('components/history/HistoryMode.tsx')).toContain('HISTORY_COLUMN')
    expect(src('components/editor/EditorSession.tsx')).not.toMatch(/PanelSkeleton/)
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
    const h = draw(createElement(AdminPagePlaceholder, { shape: narrow }))
    has(h.querySelector('[data-skeleton="admin-main"]'), `${ADMIN_MAIN} ${ADMIN_MAX}`)
    // A form keeps the readable width for its content, at the left edge; the frame is the same.
    expect(h.querySelector('[data-skeleton="content"]')!.className).toContain(ADMIN_READABLE)
    act(() => root!.render(createElement(AdminPagePlaceholder, { shape: wide })))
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
      editor: [editorColumn('standard')],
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
    ['components/editor/EditorSession.tsx', 'editorColumn'],
    ['components/editor/EditorSession.tsx', 'editorToolbarColumn'],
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
    ['components/skeletons.tsx', 'editorColumn'],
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
    expect(src('components/editor/EditorSession.tsx')).not.toContain('max-w-[39rem]')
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
  it('none of them uses the centered standard-width PageFallback', () => {
    const left = inScope.filter((p) => /\bPageFallback\b/.test(sources[p]))
    expect(left).toEqual([])
  })
  it('none of them draws its own centered standard-width column of bars', () => {
    const left = inScope.filter(
      (p) =>
        p !== '/src/components/editor/EditorSession.tsx' &&
        /max-w-\[39rem\][^"'`]*/.test(sources[p]) &&
        /<Skeleton/.test(sources[p]),
    )
    expect(left).toEqual([])
  })
})

describe('a site administrator in a tenant’s console', () => {
  it('draws the scope bar above the frame only where the shape says so', async () => {
    const { shapeOfPath } = await import('@/components/admin/adminShapes')
    const scoped = draw(
      createElement(AdminPagePlaceholder, { shape: { ...shapeOfPath('/admin/t/acme/users'), scoped: true } }),
    )
    const bar = slot(scoped, 'scope-bar')
    expect(bar).not.toBeNull()
    expect(bar!.nextElementSibling?.contains(slot(scoped, 'admin-main'))).toBe(true)
    act(() => root?.unmount())
    host?.remove()
    // The address alone does not say it: the console sets it once the list of scopes is known.
    expect(shapeOfPath('/admin/t/acme/users').scoped).toBeFalsy()
    const own = draw(createElement(AdminPagePlaceholder, { shape: shapeOfPath('/admin/users') }))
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

describe('the section of settings', () => {
  const rowsOf = (h: HTMLElement) => [...h.querySelectorAll('[data-skeleton-row]')]

  it('is a heading with its line of help, then the rows, as many as asked, with no lines between', () => {
    const h = draw(createElement(SectionSkeleton, { rows: 4 }))
    const sections = h.querySelectorAll('[data-skeleton="settings-section"]')
    expect(sections).toHaveLength(1)
    // The heading: a title line and a line of help.
    const head = sections[0].firstElementChild!
    has(head, 'grid gap-0.5')
    expect(head.getAttribute('class')).not.toContain('border-b')
    expect(head.children).toHaveLength(2)
    // The rows: each with the name and its line on the left and the control on the right.
    expect(rowsOf(h)).toHaveLength(4)
    expect(rowsOf(h)[0].parentElement!.getAttribute('class')).not.toContain('divide-y')
    for (const r of rowsOf(h)) {
      expect(r.children).toHaveLength(2)
      expect(r.firstElementChild!.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(2)
      expect(r.lastElementChild!.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(1)
    }
  })

  it('stands several sections 32 px apart, each with its own heading and rows', () => {
    const h = draw(createElement(SectionSkeleton, { rows: 2, sections: 3 }))
    expect(h.querySelectorAll('[data-skeleton="settings-section"]')).toHaveLength(3)
    expect(rowsOf(h)).toHaveLength(6)
    has(slot(h, 'section'), 'gap-8')
  })

  it('has a "?" beside the heading where the real one has, on the title’s own line', () => {
    const plain = draw(createElement(SectionSkeleton))
    expect(plain.querySelector('[data-skeleton="settings-section"] > div:first-child .rounded-full')).toBeNull()
    act(() => root?.unmount())
    plain.remove()
    const h = draw(createElement(SectionSkeleton, { help: true }))
    expect(h.querySelector('[data-skeleton="settings-section"] > div:first-child .h-5 .rounded-full')).not.toBeNull()
  })

  it('has the real rows’ own classes: the padding, the gap and the line heights of SettingsRow', () => {
    const real = draw(
      <SettingsSection title="T" description="D">
        <SettingsRows>
          <SettingsRow title="A" help="B">
            <input />
          </SettingsRow>
        </SettingsRows>
      </SettingsSection>,
    )
    const realRow = real.querySelector('[data-slot="settings-row"]')!
    const realRows = realRow.parentElement!
    const realHead = real.querySelector('section > div')!
    act(() => root?.unmount())
    real.remove()
    const h = draw(createElement(SectionSkeleton, { rows: 1 }))
    const row = rowsOf(h)[0]
    // What the real row's box is made of is the skeleton row's too.
    for (const c of ['flex', 'items-center', 'justify-between', 'gap-6', 'py-3']) {
      expect(tokens(realRow.getAttribute('class')!)).toContain(c)
      expect(tokens(row.getAttribute('class')!)).toContain(c)
    }
    for (const c of tokens(realRows.getAttribute('class')!))
      expect(tokens(row.parentElement!.getAttribute('class')!)).toContain(c)
    for (const c of tokens(realHead.getAttribute('class')!))
      expect(
        tokens(h.querySelector('[data-skeleton="settings-section"]')!.firstElementChild!.getAttribute('class')!),
      ).toContain(c)
  })

  it('the panel is the same rows, with no heading', () => {
    const h = draw(createElement(PanelSkeleton, { rows: 2 }))
    expect(rowsOf(h)).toHaveLength(2)
    expect(h.querySelector('.border-b')).toBeNull()
  })

  it('the rows alone are the rows', () => {
    const h = draw(createElement(SettingsRowsSkeleton, { rows: 5 }))
    expect(rowsOf(h)).toHaveLength(5)
  })
})

describe('the table of settings', () => {
  it('is the layer’s heading with a "?", then each group’s name and count over a table with its head and rows', () => {
    const h = draw(createElement(SettingsTableSkeleton, { groups: [4, 2] }))
    const top = slot(h, 'settings-table')!
    expect(top.getAttribute('aria-busy')).toBe('true')
    expect(top.querySelector('.h-5 .rounded-full')).not.toBeNull()
    const groups = h.querySelectorAll('[data-skeleton="setting-group"]')
    expect(groups).toHaveLength(2)
    expect(groups[0].querySelectorAll('[data-skeleton-row]')).toHaveLength(4)
    expect(groups[1].querySelectorAll('[data-skeleton-row]')).toHaveLength(2)
    // The head of the columns (three of them) is the real one's class, and so are the rows' columns and heights.
    const head = groups[0].querySelector('.border-b.bg-muted\\/40')!
    has(head, SETTING_HEAD)
    has(head, SETTING_COLS)
    expect(head.children).toHaveLength(3)
    const row = groups[0].querySelector('[data-skeleton-row]')!
    has(row, SETTING_COLS)
    has(row, SETTING_CTL)
    has(row, SETTING_ROW_SPACE)
    expect(row.children).toHaveLength(3)
  })
})

describe('the table', () => {
  it('is the toolbar (a search field, its chips, two tools), the head of the columns and the rows', () => {
    const h = draw(createElement(TableSkeleton, { rows: 4, columns: 3, chips: 2 }))
    const top = slot(h, 'table')!
    const toolbar = top.querySelector('.flex-wrap')!
    // The search field is as tall as the real one (40 px) and the tools are square.
    expect(toolbar.querySelector('.h-10')).not.toBeNull()
    expect(toolbar.querySelectorAll('.size-10')).toHaveLength(2)
    expect(h.querySelectorAll('[data-skeleton-row]')).toHaveLength(4)
    // The rows are 56 px, divided, in a bordered box; the head over them has a column for each.
    const row = h.querySelector('[data-skeleton-row]')!
    has(row, 'h-14')
    has(row.parentElement, 'divide-y')
    has(row.parentElement!.parentElement, 'rounded-lg border')
    expect(row.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3)
    expect(row.parentElement!.previousElementSibling!.children).toHaveLength(3)
  })
  it('has the head of 57 px where columns sort and of 33 where none does, and no toolbar when told so', () => {
    const sorting = draw(createElement(TableSkeleton))
    has(sorting.querySelector('.bg-muted\\/40'), 'h-[57px]')
    act(() => root?.unmount())
    sorting.remove()
    const plain = draw(createElement(TableSkeleton, { sortable: false, toolbar: false }))
    has(plain.querySelector('.bg-muted\\/40'), 'h-[33px]')
    expect(plain.querySelector('.h-10')).toBeNull()
  })
  it('stands in a section under its heading', () => {
    const h = draw(createElement(SectionSkeleton, { table: true, description: false, rows: 3 }))
    const section = h.querySelector('[data-skeleton="settings-section"]')!
    expect(section.firstElementChild!.children).toHaveLength(1)
    expect(section.querySelectorAll('[data-skeleton-row]')).toHaveLength(3)
  })
})

describe('the other patterns', () => {
  it('a stack announces once and holds its parts 32 px apart', () => {
    const h = draw(
      createElement(StackSkeleton, null, createElement(SectionSkeleton, { rows: 1 }), createElement(TableSkeleton)),
    )
    expect(h.querySelectorAll('[role="status"]')).toHaveLength(1)
    has(slot(h, 'stack'), 'gap-8')
    expect(h.querySelector('[data-skeleton="settings-section"]')).not.toBeNull()
    expect(h.querySelector('[data-skeleton="table"]')).not.toBeNull()
  })
  it('cards in a column have a name, a line and a row of buttons each', () => {
    const h = draw(createElement(CardRowsSkeleton, { rows: 2 }))
    const cards = h.querySelectorAll('[data-skeleton-row]')
    expect(cards).toHaveLength(2)
    has(cards[0], 'rounded-lg border')
    expect(cards[0].children).toHaveLength(2)
  })
  it('a bordered list is a heading over divided rows of 52 px, with the action at the end of the heading where asked', () => {
    const h = draw(createElement(BorderedListSkeleton, { rows: 3, action: true }))
    const rows = h.querySelectorAll('[data-skeleton-row]')
    expect(rows).toHaveLength(3)
    has(rows[0], 'h-[52px]')
    has(rows[0].parentElement, 'divide-y rounded-lg border')
    expect(h.querySelector('.h-10.w-24')).not.toBeNull()
  })
  it('the roles page is a paragraph, two tabs, a paragraph and two lists', () => {
    const h = draw(createElement(RolesSkeleton))
    expect(h.querySelectorAll('[data-skeleton="paragraph"]')).toHaveLength(2)
    expect(h.querySelectorAll('[data-skeleton="tabs"]')).toHaveLength(1)
    expect(h.querySelectorAll('[data-skeleton="bordered-list"]')).toHaveLength(2)
  })
  it('the steps are a card with its title, then a numbered step each, the first open', () => {
    const h = draw(createElement(StepsCardSkeleton, { steps: 3 }))
    const card = slot(h, 'steps')!
    has(card, 'rounded-lg border')
    expect(card.querySelectorAll('.size-6.rounded-full')).toHaveLength(3)
  })
  it('the overview is its line, its figures in the columns of the real ones, one chart, and a pair of cards', () => {
    const h = draw(createElement(CardsSkeleton))
    const figures = h.querySelector('[data-skeleton-row]')!
    for (const c of tokens(columns(6))) expect(tokens(figures.className), c).toContain(c)
    expect(figures.children).toHaveLength(6)
    const parts = [...h.querySelectorAll('[data-skeleton="line"], [data-skeleton-row], [data-skeleton="chart"]')]
    expect(parts.map((e) => e.getAttribute('data-skeleton'))).toEqual(['line', null, 'chart'])
    const cards = h.querySelectorAll('[data-skeleton="card"]')
    expect(cards).toHaveLength(2)
    has(cards[0].parentElement, CARD_PAIRS)
  })
})

describe('the shapes of the second round', () => {
  it('cards of a person are a head of 56 px over a rule, then rows of 44', () => {
    const h = draw(createElement(PersonCardsSkeleton, { cards: 2, rows: 3 }))
    expect(h.querySelectorAll('[data-skeleton="person-card"]')).toHaveLength(2)
    const card = h.querySelector('[data-skeleton="person-card"]')!
    has(card.firstElementChild, 'min-h-14 border-b')
    expect(card.querySelectorAll('[data-skeleton-row]')).toHaveLength(3)
    has(card.querySelector('[data-skeleton-row]'), 'h-11')
    expect(h.querySelectorAll('[role="status"]')).toHaveLength(1)
  })
  it('a section may hold a bordered list of two lines to a row', () => {
    const h = draw(createElement(SectionSkeleton, { list: true, rows: 2 }))
    const rows = h.querySelectorAll('[data-skeleton-row]')
    expect(rows).toHaveLength(2)
    has(rows[0], 'h-11')
    has(rows[0].parentElement, 'divide-y rounded-lg border')
  })
  it('a quiet panel is only bars, marked busy, so that several waiting together announce once', () => {
    const h = draw(
      createElement(
        'div',
        null,
        createElement(PanelSkeleton, { rows: 1 }),
        createElement(PanelSkeleton, { rows: 1, quiet: true }),
      ),
    )
    expect(h.querySelectorAll('[role="status"]')).toHaveLength(1)
    expect(h.querySelectorAll('[aria-busy="true"]')).toHaveLength(2)
    expect(h.querySelectorAll('[data-skeleton="panel"] [data-skeleton-row]')).toHaveLength(2)
  })
  it('the list has a search field and a control, or the field alone, or no toolbar', () => {
    const both = draw(createElement(ListSkeleton))
    expect(both.querySelectorAll('.h-9')).toHaveLength(2)
    act(() => root?.unmount())
    both.remove()
    const field = draw(createElement(ListSkeleton, { toolbar: 'field' }))
    expect(field.querySelectorAll('.h-9.w-full')).toHaveLength(1)
    act(() => root?.unmount())
    field.remove()
    expect(draw(createElement(ListSkeleton, { toolbar: false })).querySelector('.h-9.w-full')).toBeNull()
  })
  it('the entries of a list of pages are as tall as the rows they stand for, with an icon and a title and no rule', () => {
    const h = draw(createElement(PageEntriesSkeleton, { rows: 3 }))
    const rows = h.querySelectorAll('[data-skeleton-row]')
    expect(rows).toHaveLength(3)
    for (const c of ROW_ONE.split(' ')) has(rows[0], c)
    expect(rows[0].parentElement!.className).not.toMatch(/divide|border/)
    expect(rows[0].querySelector('.size-5')).not.toBeNull()
    const two = draw(createElement(PageEntriesSkeleton, { rows: 1, height: ROW_TWO }))
    for (const c of ROW_TWO.split(' ')) has(two.querySelector('[data-skeleton-row]'), c)
  })
  it('the home page has its greeting of 36 px, the note field and two lists', () => {
    const h = draw(createElement(HomeSkeleton))
    expect(h.querySelector('.h-9')).not.toBeNull()
    // No line over the greeting: the space is named in the bar.
    expect(h.querySelector('.md\\:hidden')).toBeNull()
    expect(h.querySelector('.h-20.rounded-lg')).not.toBeNull()
    expect(h.querySelectorAll('[data-skeleton="page-lines"]')).toHaveLength(2)
  })
})

describe('no bar of a page’s own', () => {
  // A bar that waits for a page's data is a skeleton shape (or Skeleton itself), never a block that pulses by its own
  // classes: they would sit where the page's own shape does not.
  const files = import.meta.glob('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<
    string,
    string
  >
  it('no component pulses a div of its own', () => {
    const own = Object.keys(files).filter(
      (p) => !p.endsWith('.test.tsx') && !p.includes('/components/ui/') && /animate-pulse/.test(files[p]),
    )
    expect(own).toEqual([])
  })
})

describe('a placeholder that comes late', () => {
  it('goes on with its delay when it is drawn anew or after a moment of nothing, and starts one for the next wait', async () => {
    // Well after whatever the tests before drew, however long they took.
    let now = Math.ceil(performance.now()) + 100_000
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    const delay = (el: HTMLElement) =>
      el.querySelector<HTMLElement>('[data-placeholder]')!.style.getPropertyValue('--pb-late')
    const page = draw(createElement('main'))
    const show = (key: string | null) =>
      act(async () => root!.render(createElement('main', null, key && createElement(AdminPagePlaceholder, { key }))))
    await show('a')
    // Its own (the stylesheet's 150 ms).
    expect(delay(page)).toBe('')
    now += 60
    await show('b')
    expect(delay(page)).toBe('90ms')
    now += 200
    await show('c')
    // Its delay is over: it is there from its first frame.
    expect(delay(page)).toBe('-110ms')
    // A redirect passes through an empty page.
    await show(null)
    now += 40
    await show('d')
    expect(delay(page)).toBe('-150ms')
    await show(null)
    now += 1000
    await show('e')
    expect(delay(page)).toBe('')
    clock.mockRestore()
  })
})
