// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureServer } from '@/api/fixtures/server'
import type { PageSummary } from '@/api/types'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { DETAILS, DETAILS_KEY, detailsFor, foundLines, secondLine, setListDetail, type Detail } from '@/lib/listDetails'
import { FolderList, RecentList, TagList } from '@/pages/Lists'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// The row of a list of pages: one height, no rule, and what it says besides the title and the date only when asked for.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
let restore: (() => void) | undefined
afterEach(async () => {
  await m?.unmount()
  restore?.()
  m = restore = undefined
})

// Under 768 px, where a list has one form.
function asPhone(): () => void {
  const real = window.matchMedia
  window.matchMedia = ((query: string) =>
    ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }) as unknown as MediaQueryList) as typeof window.matchMedia
  return () => void (window.matchMedia = real)
}

const shell = (
  <SidebarProvider>
    <QuickCaptureProvider>
      <Routes>
        {[
          ['recent', <RecentList key="r" />] as const,
          ['f/*', <FolderList key="f" />] as const,
          ['t/*', <TagList key="t" />] as const,
        ].map(([path, el]) => (
          <Route key={path} path={`/s/:space/${path}`} element={<FileOpsProvider>{el}</FileOpsProvider>} />
        ))}
      </Routes>
    </QuickCaptureProvider>
  </SidebarProvider>
)

function seed(server: FixtureServer) {
  const post = (path: string, body: unknown) =>
    server.handle('POST', `/api/spaces/default${path}`, JSON.stringify(body))
  post('/folders', { path: 'Notes' })
  post('/pages', {
    folder: 'Notes',
    meta: { title: 'Alpha', tags: ['x'], source: ['Film'] },
    body: 'First words\nmore\n',
  })
  post('/pages', { folder: 'Notes', meta: { title: 'Bravo', tags: ['x'], subtitle: 'About it' }, body: 'Text\n' })
  post('/pages', { folder: 'Notes', meta: { tags: ['x'] }, body: 'No title here\n' })
}

const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="entry-rows"] > li')]
const row = (name: string) => rows().find((r) => r.querySelector('a')!.textContent!.includes(name))!
const second = (name: string) => row(name).querySelector('[data-slot="row-second"]')?.textContent ?? null
const heights = () => new Set(rows().map((r) => r.className.match(/(?:pointer-coarse:)?min-h-\S+/g)!.join(' ')))

async function open(path: string) {
  m = await mount(shell, { fixtures: true, entries: (server) => (seed(server), [path]) })
  await settle(() => rows().length >= 3, 'the rows')
}
async function choose(...ds: Detail[]) {
  // "…"; where the bar has folded to one button, that one, which has the views' name.
  const menu = (label: string) => document.querySelector(`header button[aria-haspopup="menu"][aria-label="${label}"]`)
  await click(menu(t.editor.more) ?? menu(t.view.label))
  await settle(() => document.querySelector('[data-detail]') !== null, 'the choices')
  for (const d of ds) await click(document.querySelector(`[data-detail="${d}"]`))
}

describe('a list of pages', () => {
  for (const path of ['/s/default/recent', '/s/default/f/Notes', '/s/default/t/x'])
    for (const width of ['phone', 'desktop'] as const)
      it(`${path} on a ${width}: no rule and no box, and nothing from inside the pages`, async () => {
        if (width === 'phone') restore = asPhone()
        // (A folder is a table on a desktop.)
        if (width === 'desktop' && path.includes('/f/')) return
        await open(path)
        const list = document.querySelector('[data-slot="entry-rows"]')!
        expect(list.className).not.toMatch(/divide|border/)
        for (const r of rows()) expect(r.className).not.toMatch(/\bborder|\bdivide/)
        expect(document.querySelector('[data-slot="row-second"]')).toBeNull()
        expect(list.textContent).not.toContain('First words')
        expect(list.textContent).not.toContain('About it')
        expect(heights().size).toBe(1)
      })

  it('shows what is asked for in the menu of the bar, on one more line, with every row of the same height', async () => {
    restore = asPhone()
    await open('/s/default/recent')
    const before = [...heights()][0]
    await choose('text')
    expect(second('Alpha')).toBe('First words')
    expect(second('Bravo')).toBe('About it')
    // Its first line is its title already: nothing to say, and the same height all the same.
    expect(second('No title here')).toBeNull()
    expect(heights().size).toBe(1)
    expect([...heights()][0]).not.toBe(before)
    await click(document.querySelector('[data-detail="folder"]'))
    await click(document.querySelector('[data-detail="sources"]'))
    expect(second('Alpha')).toBe('Notes · Film · First words')
  })

  it('is remembered, and is one choice for every list', async () => {
    restore = asPhone()
    await open('/s/default/recent')
    await choose('tags')
    expect(JSON.parse(localStorage.getItem(DETAILS_KEY)!)).toEqual(['tags'])
    await m!.unmount()
    await open('/s/default/f/Notes')
    expect(second('Alpha')).toBe('x')
    await choose('tags')
    expect(second('Alpha')).toBeNull()
    expect(JSON.parse(localStorage.getItem(DETAILS_KEY)!)).toEqual([])
  })

  it('does not offer the folder inside a folder, where every page has the same', async () => {
    restore = asPhone()
    await open('/s/default/f/Notes')
    await choose()
    expect(document.querySelector('[data-detail="folder"]')).toBeNull()
    expect(document.querySelectorAll('[data-detail]')).toHaveLength(3)
  })

  it('makes a new page from the menu on a phone, where the bar has no button for it', async () => {
    restore = asPhone()
    await open('/s/default/f/Notes')
    expect(document.querySelector(`header button[aria-label="${t.list.newPage}"]`)).toBeNull()
    await choose()
    expect([...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent)).toContain(t.list.newPage)
  })
})

describe('the choice', () => {
  const page = {
    label: '',
    folder: 'A',
    tags: ['t'],
    source: ['s'],
    subtitle: '',
    excerpt: '\nline\nnext',
    untitled: false,
  }
  const line = (p: object, ...on: Detail[]) =>
    secondLine({ ...page, ...p } as unknown as PageSummary, new Set(on), true).map((x) => x.text)

  it('keeps one order whatever order it was made in, and leaves out what a page has not', () => {
    expect(line({}, 'text', 'sources', 'tags', 'folder')).toEqual(['A', 't', 's', 'line'])
    expect(line({ untitled: true }, 'text')).toEqual([])
    expect(line({ folder: '', tags: undefined }, 'folder', 'tags')).toEqual([])
    expect(line({})).toEqual([])
    // A text that opens with the title: the line after it.
    expect(line({ label: 'line' }, 'text')).toEqual(['next'])
  })
  it('says a task as its words: a box in a row is the one that selects it', () => {
    expect(line({ excerpt: '[x] water the plant' }, 'text')).toEqual(['water the plant'])
    expect(line({ label: 'water', excerpt: '[ ] water\n[ ] reply' }, 'text')).toEqual(['reply'])
  })
  it('ignores names it does not know', () => {
    localStorage.setItem(DETAILS_KEY, '["shoes","text"]')
    setListDetail('tags', true)
    expect(JSON.parse(localStorage.getItem(DETAILS_KEY)!)).toEqual(['tags', 'text'])
  })
  it('has the folder only for a list that spans folders', () => {
    expect(detailsFor(true)).toEqual(DETAILS)
    expect(detailsFor(false)).not.toContain('folder')
  })
})

describe('the text of a page that a search found', () => {
  const lines = (p: object) => foundLines({ excerpt: '', label: '', untitled: false, ...p } as unknown as PageSummary)

  it('leaves out the lines that only repeat the title, and the marks of tasks', () => {
    expect(lines({ label: 'Plan', excerpt: 'Plan\nfirst\n[x] done' })).toEqual(['first', 'done'])
    expect(lines({ label: 'A thought', untitled: true, excerpt: 'A thought' })).toEqual([])
    expect(lines({ label: 'Plan', excerpt: 'Plans for later' })).toEqual(['Plans for later'])
  })
  it('goes on where the title of an untitled page was cut', () => {
    expect(lines({ label: 'One two', untitled: true, excerpt: 'One two three\nfour' })).toEqual(['… three', 'four'])
  })
})
