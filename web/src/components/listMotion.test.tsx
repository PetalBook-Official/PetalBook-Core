// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Route, Routes } from 'react-router'
import type { DropItem, PropFilter } from '@/api/types'
import { addSpaces } from '@/api/fixtures/data/scenes'
import { seedDrop } from '@/api/fixtures/data/drop'
import { DropRow } from '@/components/drop/DropRow'
import DropPage from '@/components/drop/DropPage'
import { DialogTabs } from '@/components/people/ResponsiveDialog'
import { FilterChips } from '@/components/search/FilterChips'
import { emptyFilters, type SearchFilters } from '@/components/search/searchModel'
import { SearchDialogProvider } from '@/components/search/SearchDialog'
import { TableFilters } from '@/components/table/TableFilters'
import { FilterChip } from '@/components/ui/filter-chip'
import { spotOf } from '@/components/ui/arrive'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { Rows } from '@/components/ui/motion'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tdr } from '@/i18n/drop'
import { tp } from '@/i18n/props'
import { setListDetail } from '@/lib/listDetails'
import { byLabel, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { listShell, putViews, seedWork, sender } from '@/testing/listKit'
import TagsPage from '@/pages/TagsPage'
import { inLine, recordMotion } from '@/testing/motion'

// The motion of the lists and of what stands over them (docs/design/motion.md), with a recorded `animate`.

// The column of a listing is wider for the table of a folder than for its cards, and stands in the middle.
const place = inLine((el) => {
  const column = el.closest('.mx-auto')
  if (el.getAttribute('data-slot') === 'sideways' && column) return { left: column.matches('.max-w-7xl') ? 200 : 0 }
  const top = el.getAttribute('data-top')
  if (top) return { top: Number(top), bottom: Number(top) + 20 }
  // Rows of a table are under each other, higher with a second line.
  if (el.tagName === 'TR')
    return {
      left: 0,
      top: [...el.parentElement!.children].indexOf(el) * (el.closest('table')!.querySelector('a .block') ? 40 : 20),
    }
})
const motion = recordMotion()
beforeAll(installDomShims)

let root: Root | undefined
let host: HTMLElement
let m: FxMounted | undefined
beforeEach(() => {
  localStorage.clear()
  motion.start(place)
})
afterEach(async () => {
  await act(async () => root?.unmount())
  host?.remove()
  root = undefined
  await m?.unmount()
  m = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const show = (ui: ReactNode) => {
  if (!root) {
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  }
  return act(async () => root!.render(ui))
}
const named = (words: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(words))!
const movedWords = () => motion.moved().map((p) => p.el.textContent)

describe('rows that are the same and change their size', () => {
  const List = ({ on, a }: { on?: string; a: string }) => (
    <Rows as="div" on={on}>
      {[a, 'second', 'third'].map((words, i) => (
        <span key={i}>{words}</span>
      ))}
    </Rows>
  )
  it('move the others, once each; and nothing is measured while `on` is the same', async () => {
    await show(<List on="1" a="a" />)
    vi.mocked(Element.prototype.getBoundingClientRect).mockClear()
    await show(<List on="1" a="a long one" />)
    expect(Element.prototype.getBoundingClientRect).not.toHaveBeenCalled()
    await show(<List on="2" a="a" />)
    expect(movedWords()).toEqual(['second', 'third'])
    expect(motion.moved()[0].frames[0].transform).toBe('translate(72px, 0px)')
  })
})

it('what stands beside a list in one line is not taken for what is below it', () => {
  const line = document.createElement('div')
  line.innerHTML = '<div><b data-top="0"></b><i data-top="4">beside</i></div><p data-top="40">below</p>'
  document.body.append(line)
  expect(spotOf(line.querySelector('b')!)?.next?.el.tagName).toBe('P')
  line.querySelector('i')!.setAttribute('data-top', '20')
  expect(spotOf(line.querySelector('b')!)?.next?.el.tagName).toBe('I')
  line.remove()
})

describe('a chip that gets or loses its value', () => {
  it('in the administration: its neighbors move once, and the way to clear them all leaves a copy', async () => {
    const Bar = () => {
      const [role, setRole] = useState('')
      return (
        <ListToolbar active={role !== ''} onClear={() => setRole('')}>
          <FilterChip
            name="role"
            label="Role"
            allLabel="All"
            value={role}
            onChange={setRole}
            options={[{ value: 'a', label: 'Administrator' }]}
          />
          <button onClick={() => setRole('a')}>beside</button>
        </ListToolbar>
      )
    }
    await show(<Bar />)
    await click(named('beside'))
    expect(movedWords()).toEqual(['beside'])
    expect(document.querySelector('[data-slot="chip-text"]')!.className).toContain('pb-fade')
    motion.clear()
    await click(named(tc.chips.clearAll))
    expect(movedWords()).toEqual(['beside'])
    expect(motion.copies()).toHaveLength(1)
    await act(async () => motion.end())
    expect(motion.copies()).toHaveLength(0)
  })

  it('in the search: the chips after it move', async () => {
    const Chips = () => {
      const [filters, setFilters] = useState<SearchFilters>({ ...emptyFilters, folder: 'Work/Plans' })
      return <FilterChips filters={filters} onChange={setFilters} />
    }
    m = await mount(<Chips />, { fixtures: true, entries: ['/s/default'] })
    motion.clear()
    await click(byLabel(t.search.clear(t.search.chips.folder)))
    expect(movedWords()).toEqual([t.search.chips.tags, t.search.chips.updated, t.search.chips.created])
  })
})

it('the form for a filter comes and goes, and leaves a copy that goes', async () => {
  const Filters = () => {
    const [filters, setFilters] = useState<PropFilter[]>([])
    return <TableFilters fields={[{ key: 'a', title: 'A', kind: 'text' }]} filters={filters} onChange={setFilters} />
  }
  await show(<Filters />)
  await click(named(tp.filter.add))
  expect(motion.faded().some((p) => p.el.tagName === 'FORM')).toBe(true)
  expect(motion.copies()[0].textContent).toBe(tp.filter.add)
  await act(async () => motion.end())
  motion.clear()
  await click(named(tp.cancel))
  expect(motion.copies()).toHaveLength(1)
  expect(motion.copies()[0].querySelector('form')).not.toBeNull()
  expect(motion.faded().some((p) => p.el.isConnected && p.el.textContent === tp.filter.add)).toBe(true)
  await act(async () => motion.end())
  expect(motion.copies()).toHaveLength(0)
})

it('Delete of an item in Drop becomes its question and is Delete again by the same motion', async () => {
  vi.useFakeTimers()
  try {
    const remove = vi.fn()
    const item = { id: 'a', kind: 'text', text: 'x', created: new Date().toISOString(), pinned: false } as DropItem
    await show(<DropRow item={item} actions={{ busy: false, running: '', pin: vi.fn(), toInbox: vi.fn(), remove }} />)
    const kinds = () => [motion.faded().length, motion.copies().length]
    await click(byLabel(tdr.item.delete))
    const there = kinds()
    expect(there[1]).toBe(1)
    await act(async () => motion.end())
    motion.clear()
    await act(async () => vi.advanceTimersByTime(4100))
    expect(byLabel(tdr.item.delete)).not.toBeNull()
    expect(kinds()).toEqual(there)
    await click(byLabel(tdr.item.delete))
    await click(named(tdr.item.deleteSure))
    expect(remove).toHaveBeenCalledWith('a')
  } finally {
    vi.useRealTimers()
  }
})

it('the pill of the tabs of a dialog goes to the one chosen, and they stay tabs', async () => {
  const Tabs = () => {
    const [value, setValue] = useState('a')
    return <DialogTabs tabs={['a', 'b'].map((id) => ({ id, label: `Tab ${id}` }))} value={value} onChange={setValue} />
  }
  await show(<Tabs />)
  const pill = document.querySelector<HTMLElement>('[data-slot="segmented-indicator"]')!
  expect(pill.dataset.index).toBe('0')
  await click(named('Tab b'))
  expect(document.querySelector('[data-slot="segmented-indicator"]')).toBe(pill)
  expect(pill.dataset.index).toBe('1')
  expect(document.querySelectorAll('[role="tablist"] [role="tab"]')).toHaveLength(2)
})

describe('a listing', () => {
  const open = async () => {
    m = await mount(listShell, {
      fixtures: true,
      entries: (server) => {
        seedWork(server)
        putViews(sender(server), { folder: 'Work' }, [
          { name: 'Mine', layout: 'list', sort: '', group: '', filter: [], hidden: [] },
          { name: 'Other', layout: 'list', sort: 'title', group: '', filter: [], hidden: [] },
        ])
        return ['/s/default/f/Work']
      },
    })
    await settle(() => document.querySelectorAll('[data-file-key^="p:"]').length > 1, 'the rows')
    await settle(() => document.querySelector('[role="tab"]') !== null, 'the views')
    motion.clear()
  }
  const sideways = () => motion.moved().filter((p) => p.el.dataset.slot === 'sideways')

  it('moves its tools to their new place as another view makes the column narrower', async () => {
    await open()
    await click(byLabel(t.view.cards))
    expect(sideways().map((p) => [p.frames[0].transform, p.ms])).toEqual([['translateX(-200px)', 200]])
  })

  it('does not with less motion', async () => {
    await open()
    motion.less()
    await click(byLabel(t.view.cards))
    expect(motion.all()).toHaveLength(0)
  })

  it('leaves a copy of what there was to do with a view that is left, and the focus stays', async () => {
    await open()
    await settle(() => byLabel(t.views.rename) !== null, 'the view')
    const last = document.querySelector<HTMLElement>('[role="tab"]')!
    last.focus()
    await click(byLabel(t.view.cards))
    expect(motion.faded().some((p) => p.el.dataset.slot === 'view-changes')).toBe(true)
    expect(document.activeElement).toBe(last)
    motion.clear()
    await click(named(t.views.revert))
    expect(motion.copies().some((c) => c.textContent?.includes(t.views.revert))).toBe(true)
  })
})

it('a detail that is chosen moves the rows of the list', async () => {
  m = await mount(listShell, {
    fixtures: true,
    entries: (server) => {
      seedWork(server)
      return ['/s/default/f/Work']
    },
  })
  await settle(() => document.querySelectorAll('[data-file-key^="p:"]').length > 1, 'the rows')
  motion.clear()
  await act(async () => setListDetail('text', true))
  expect(motion.moved().length).toBeGreaterThan(1)
})

it('what lies over Drop while a file is dragged leaves one copy, which goes', async () => {
  vi.stubGlobal(
    'EventSource',
    class {
      addEventListener() {}
      close() {}
    },
  )
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/drop" element={<DropPage />} />
      </Routes>
    </SidebarProvider>,
    {
      entries: ['/drop'],
      signIn: true,
      fixtures: { mode: 'accounts', empty: true, data: (d) => seedDrop(d.drop, d.auth.users[0]!.id, Date.now()) },
    },
  )
  const over = () => document.querySelectorAll('[data-slot="drop-overlay"]')
  const drag = (name: string) => {
    const e = new Event(name, { bubbles: true, cancelable: true })
    Object.assign(e, { dataTransfer: { types: ['Files'], files: [] } })
    return act(async () => void document.querySelector('main')!.dispatchEvent(e))
  }
  await drag('dragenter')
  expect(over()).toHaveLength(1)
  await drag('dragleave')
  expect(over()).toHaveLength(1)
  expect(motion.copies()).toHaveLength(1)
  expect(motion.copies()[0].hasAttribute('inert')).toBe(true)
  await settle(() => over().length === 0, 'the copy to go')
})

it('the search over all spaces and back fades once each way, and typing does not', async () => {
  m = await mount(
    <SearchDialogProvider>
      <Routes>
        <Route path="/s/:space/*" element={<div />} />
      </Routes>
    </SearchDialogProvider>,
    { entries: ['/s/default/recent'], fixtures: { mode: 'single', data: (d) => addSpaces(d, 2) } },
  )
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }))
  })
  await settle(() => document.querySelector('[data-slot="search-scope"]') !== null, 'the scopes')
  const pane = () => motion.faded().filter((p) => p.el.querySelector('#search-results')).length
  for (const words of [t.search.scope.all, t.search.scope.here]) {
    motion.clear()
    await click(named(words))
    expect(pane()).toBe(1)
  }
  motion.clear()
  await type(document.querySelector<HTMLInputElement>('input[role="combobox"]')!, 'a')
  expect(pane()).toBe(0)
})

it('the choices of the tags page have the pill, which goes to the one chosen', async () => {
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/s/:space/tags" element={<TagsPage />} />
      </Routes>
    </SidebarProvider>,
    { fixtures: true, entries: ['/s/default/tags'] },
  )
  const pill = () => document.querySelector<HTMLElement>('[data-slot="segmented-indicator"]')
  await settle(() => pill() !== null, 'the choices')
  expect(pill()!.dataset.index).toBe('0')
  await click(named(t.tags.sort.name))
  expect(pill()!.dataset.index).toBe('1')
})

it('a button that loads more keeps its words and its width while it does', async () => {
  const sources = import.meta.glob<string>('/src/components/**/*.tsx', {
    query: '?raw',
    import: 'default',
    eager: true,
  })
  const swaps = Object.entries(sources)
    .filter(([path, text]) => !path.includes('.test.') && /\{[\w.]*isFetchingNextPage \? [\w.]+ : [\w.]+\}/.test(text))
    .map(([path]) => path)
  expect(swaps).toEqual([])
})
