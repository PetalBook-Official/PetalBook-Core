// @vitest-environment jsdom
import { moveKey } from '@/testing/drag'
import { useState } from 'react'
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataTable, RowAction, type Column, type DataTableSort } from '@/components/ui/data-table'
import { readPrefs, sanitize, useTablePrefs, orderIds, PAGE_SIZES } from '@/lib/tablePrefs'
import { tc } from '@/i18n/console'
import { click, installDomShims, mount, press, settle, type, type FxMounted } from '@/testing/harness'

// The table that every long list of the administration is made of: its columns, widths, density and page size are
// the reader's, kept in this browser only; what does not fit leaves by priority, and the rest scrolls in its own box.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

interface Row {
  id: string
  name: string
  role: string
  mail: string
  seen: string
}
const ROWS: Row[] = [
  { id: 'a', name: 'Ann', role: 'admin', mail: 'ann@x.test', seen: 'today' },
  { id: 'b', name: 'Bo', role: 'member', mail: 'bo@x.test', seen: 'never' },
]
const COLUMNS: Column<Row>[] = [
  { id: 'name', header: 'Name', required: true, min: 120, sortKey: 'name', cell: (r) => r.name },
  { id: 'role', header: 'Role', min: 100, priority: 2, cell: (r) => r.role },
  { id: 'mail', header: 'Mail', min: 160, priority: 4, cell: (r) => r.mail },
  { id: 'seen', header: 'Seen', min: 100, priority: 3, sortKey: 'seen', cell: (r) => r.seen },
]

function Probe(props: {
  rows?: Row[]
  columns?: Column<Row>[]
  bare?: boolean
  onSort?: (s: DataTableSort) => void
  onPage?: (d: 'next' | 'prev') => void
  hasNext?: boolean
  hasPrev?: boolean
  selected?: Set<string>
  onSelect?: (s: Set<string>) => void
  error?: string
  card?: boolean
  descendingOnly?: boolean
}) {
  const prefs = useTablePrefs('probe')
  const [sort, setSort] = useState<DataTableSort>({ key: 'name', order: 'asc' })
  return (
    <>
      <output data-testid="size">{prefs.prefs.pageSize}</output>
      <DataTable
        prefs={prefs}
        columns={props.columns ?? COLUMNS}
        rows={props.rows ?? ROWS}
        rowId={(r) => r.id}
        rowLabel={(r) => r.name}
        empty="Nobody."
        error={props.error}
        paging={{
          page: 1,
          hasPrev: props.hasPrev ?? false,
          hasNext: props.hasNext ?? false,
          onPrev: () => props.onPage?.('prev'),
          onNext: () => props.onPage?.('next'),
        }}
        sort={sort}
        onSort={(s) => {
          setSort(s)
          props.onSort?.(s)
        }}
        descendingOnly={props.descendingOnly}
        selection={props.onSelect ? { selected: props.selected ?? new Set(), onChange: props.onSelect } : undefined}
        bulk={<div data-slot="bulk">{props.selected?.size ?? 0}</div>}
        actions={props.bare ? undefined : (r) => <button type="button">act {r.name}</button>}
        toolbar={props.bare ? <div /> : undefined}
        card={props.card ? { render: (r) => r.name } : undefined}
      />
    </>
  )
}

const headers = () => [...document.querySelectorAll('thead th[data-column]')].map((h) => h.getAttribute('data-column'))
const open = async () => {
  await click(document.querySelector('[data-slot="table-settings"]'))
  await settle(() => document.querySelector('[data-slot="popover-content"]') !== null, 'the settings')
}
const saved = () => JSON.parse(localStorage.getItem('pb.table.probe') ?? 'null')

// Height classes that apply on a fine pointer: the ones without a variant prefix.
const desktopHeights = (el: Element) => el.className.split(/\s+/).filter((c) => /^(h|size|min-h)-(9|10|11)$/.test(c))

describe('the table', () => {
  it('shows the columns and a row each, the actions at the right end, and a ghost icon for the settings', async () => {
    m = await mount(<Probe />, { fixtures: true })
    expect(headers()).toEqual(['name', 'role', 'mail', 'seen'])
    expect(document.querySelectorAll('tbody tr[data-row]')).toHaveLength(2)
    expect([...document.querySelectorAll('tbody tr')[0].querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'act Ann',
    ])
    const settings = document.querySelector('[data-slot="table-settings"]')!
    // No border or fill until hovered: a plain icon, 40px for a finger.
    const plain = settings.className.split(/\s+/).filter((c) => !c.includes(':'))
    expect(plain.filter((c) => /^(border|bg-|ring)/.test(c))).toEqual([])
    // A mouse gets the default control size: no desktop height class, only coarse-pointer ones.
    expect(desktopHeights(settings)).toEqual([])
    expect(settings.className).toContain('size-8')
    expect(settings.className).toContain('pointer-coarse:size-9')
    expect(settings.getAttribute('aria-label')).toBe(tc.table.settings)
  })

  it('has a compact header, rows that are a least height and never a fixed one, and room above and below a cell', async () => {
    m = await mount(<Probe selected={new Set()} onSelect={() => {}} />, { fixtures: true })
    // The header: 36px for a mouse, the sort button filling it; 40px on a touch screen, where the button keeps a 44px
    // tap area through touch-hit-y instead of a taller row.
    const head = document.querySelector('thead tr')!
    expect(head.className).toContain('h-9')
    expect(head.className).toContain('pointer-coarse:h-10')
    expect(head.className).not.toMatch(/(^|\s)h-(10|11|14)/)
    for (const th of document.querySelectorAll('thead th[data-column]')) {
      expect(th.className).toContain('py-0')
      expect(th.className).not.toMatch(/(^|\s)(pointer-coarse:)?py-[1-9]/)
    }
    // Nothing else in the header row (the tick, the settings cell) is taller than the row.
    expect(document.querySelector('thead th input[type="checkbox"]')!.parentElement!.className).toContain('size-9')
    expect(document.querySelector('thead th label')).toBeNull()
    expect(document.querySelector('thead th:last-child')!.className).toContain('py-0')
    const sort = document.querySelector('thead th[data-column] button')!
    expect(sort.className).toContain('h-9')
    expect(sort.className).toContain('pointer-coarse:h-8')
    expect(sort.className).toContain('pointer-coarse:touch-hit-y')
    // A row is as tall as its density says at least (a table row grows with its cell, never clips it); the cells have
    // their own room, so a row of several lines does not touch its borders.
    const row = document.querySelector('tbody tr')!
    expect(row.className).toContain('h-14')
    expect(row.className).not.toMatch(/(^|\s)(max-h|overflow)/)
    for (const cell of document.querySelectorAll('tbody tr[data-row] > :is(td, th)[data-column]')) {
      expect(cell.className).toContain('py-2.5')
      expect(cell.className).not.toMatch(/(^|\s)(h-|max-h|overflow)/)
    }
  })

  it('says so when there is nothing, and what went wrong with a way to try again', async () => {
    m = await mount(<Probe rows={[]} />, { fixtures: true })
    expect(document.body.textContent).toContain('Nobody.')
    await m.unmount()
    m = await mount(<Probe rows={[]} error="Could not load." />, { fixtures: true })
    expect(document.body.textContent).toContain('Could not load.')
  })

  it('hides and shows a column from the settings, and keeps the choice in this browser only', async () => {
    m = await mount(<Probe />, { fixtures: true })
    await open()
    const box = (name: string) =>
      [...document.querySelectorAll<HTMLLabelElement>('[data-slot="popover-content"] label')]
        .find((l) => l.textContent === name)!
        .querySelector<HTMLInputElement>('input')!
    // The column that cannot go has a tick that cannot be taken away.
    expect(box('Name').disabled).toBe(true)
    await click(box('Mail'))
    expect(headers()).toEqual(['name', 'role', 'seen'])
    expect(saved().hidden).toEqual(['mail'])
    await click(box('Mail'))
    expect(headers()).toEqual(['name', 'role', 'mail', 'seen'])
    expect(saved().hidden).toEqual([])
  })

  it('sizes every control of the settings panel for a mouse, with only coarse-pointer enlargements', async () => {
    m = await mount(<Probe />, { fixtures: true })
    await open()
    const panel = document.querySelector('[data-slot="popover-content"]')!
    const controls = panel.querySelectorAll('button, select')
    expect(controls.length).toBeGreaterThan(6)
    for (const el of controls) expect(desktopHeights(el)).toEqual([])
  })

  it('reorders the columns, and a saved order is read again when the page opens', async () => {
    m = await mount(<Probe />, { fixtures: true })
    await open()
    await click(moveKey(document.querySelector('[data-sort-id="seen"]')!, -1))
    expect(headers()).toEqual(['name', 'role', 'seen', 'mail'])
    expect(saved().order).toEqual(['name', 'role', 'seen', 'mail'])
    await m.unmount()
    m = await mount(<Probe />, { fixtures: true })
    expect(headers()).toEqual(['name', 'role', 'seen', 'mail'])
  })

  it('has a density and a page size, and goes back to how it was on reset', async () => {
    m = await mount(<Probe />, { fixtures: true })
    await open()
    await click(
      [...document.querySelectorAll('[data-slot="popover-content"] button')].find(
        (b) => b.textContent === tc.table.compact,
      ),
    )
    expect(document.querySelector('table')!.getAttribute('data-density')).toBe('compact')
    expect(document.querySelector('tbody tr')!.className).toContain('h-10')
    await type(document.querySelector<HTMLSelectElement>('[data-slot="popover-content"] select')!, '100')
    expect(document.querySelector('[data-testid="size"]')!.textContent).toBe('100')
    expect(saved()).toMatchObject({ density: 'compact', pageSize: 100 })
    await click(
      [...document.querySelectorAll('[data-slot="popover-content"] button')].find(
        (b) => b.textContent === tc.table.reset,
      ),
    )
    expect(document.querySelector('table')!.getAttribute('data-density')).toBe('comfortable')
    expect(document.querySelector('[data-testid="size"]')!.textContent).toBe('50')
    expect(localStorage.getItem('pb.table.probe')).toBeNull()
  })

  it('keeps working when this browser keeps nothing', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    m = await mount(<Probe />, { fixtures: true })
    expect(headers()).toEqual(['name', 'role', 'mail', 'seen'])
    await open()
    await click(
      [...document.querySelectorAll<HTMLLabelElement>('[data-slot="popover-content"] label')]
        .find((l) => l.textContent === 'Mail')!
        .querySelector('input'),
    )
    // The choice holds for now, though it cannot be kept.
    expect(headers()).toEqual(['name', 'role', 'seen'])
  })

  it('keeps a width in pixels, one column at a time, and never below the least width', async () => {
    m = await mount(<Probe />, { fixtures: true })
    const handle = document.querySelector<HTMLElement>('[role="separator"]')!
    await press(handle, 'ArrowRight')
    await press(handle, 'ArrowRight')
    const widths = saved().widths as Record<string, number>
    // Only the column that was sized is kept.
    expect(Object.keys(widths)).toEqual(['name'])
    expect(widths.name).toBe(120 + 32)
    // The columns have their widths in pixels.
    expect(document.querySelector('col:nth-child(1)')!.getAttribute('style')).toContain('px')
  })

  it('takes its listeners off the window when it goes away in the middle of a drag', async () => {
    const added: string[] = []
    const removed: string[] = []
    const add = window.addEventListener.bind(window)
    const remove = window.removeEventListener.bind(window)
    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      if (type.startsWith('pointer')) added.push(type)
      add(type, listener, options)
    })
    vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener, options) => {
      if (type.startsWith('pointer')) removed.push(type)
      remove(type, listener, options)
    })
    m = await mount(<Probe />, { fixtures: true })
    const handle = document.querySelector<HTMLElement>('[role="separator"]')!
    await act(async () => {
      handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 100 }))
    })
    expect(added.sort()).toEqual(['pointercancel', 'pointermove', 'pointerup'])
    await m.unmount()
    m = undefined
    expect(removed.sort()).toEqual(['pointercancel', 'pointermove', 'pointerup'])
  })

  it('takes the least important columns away first when the box is narrow, and scrolls inside its own box', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(660)
    m = await mount(<Probe />, { fixtures: true })
    // 660 less the 148 + 48 of the actions and the settings leaves 464: the mail (160) is the one that does not fit.
    expect(headers()).toEqual(['name', 'role', 'seen'])
    expect(document.querySelector('[data-slot="columns-hidden"]')!.textContent).toBe(tc.table.hiddenNarrow(1))
    // What is left still has its least width, and the box is the one that scrolls.
    expect(document.querySelector('table')!.style.minWidth).toBe(`${120 + 100 + 100 + 148 + 48}px`)
    expect(document.querySelector('[data-slot="data-table"] > div.overflow-x-auto')).not.toBeNull()
    width.mockReturnValue(2000)
    window.dispatchEvent(new Event('resize'))
  })

  it('keeps a column the person switched on and scrolls, squeezes the default ones, and brings squeezing back on reset', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(660)
    localStorage.setItem('pb.table.probe', JSON.stringify({ hidden: [], shown: ['mail'], custom: true }))
    m = await mount(<Probe />, { fixtures: true })
    // The mail (160) was chosen: it stays, and the seen (priority 3) leaves instead; the box scrolls.
    expect(headers()).toEqual(['name', 'role', 'mail'])
    expect(document.querySelector('[data-slot="columns-hidden"]')!.textContent).toBe(tc.table.hiddenNarrow(1))
    expect(document.querySelector('table')!.style.minWidth).toBe(`${120 + 100 + 160 + 148 + 48}px`)
    expect(document.querySelector('[data-slot="data-table"] > div.overflow-x-auto')).not.toBeNull()
    await open()
    await click(
      [...document.querySelectorAll('[data-slot="popover-content"] button')].find(
        (b) => b.textContent === tc.table.resetColumns,
      ),
    )
    expect(saved()).toMatchObject({ shown: [], custom: false })
    expect(headers()).toEqual(['name', 'role', 'seen'])
  })

  it('records a column switched on in the settings as chosen, and one switched off as not', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(2000)
    m = await mount(<Probe />, { fixtures: true })
    await open()
    const box = (label: string) =>
      [...document.querySelectorAll<HTMLInputElement>('[data-slot="popover-content"] input[type="checkbox"]')].find(
        (i) => i.closest('label')?.textContent === label,
      )!
    await click(box('Mail'))
    expect(saved()).toMatchObject({ hidden: ['mail'], shown: [] })
    await click(box('Mail'))
    expect(saved()).toMatchObject({ hidden: [], shown: ['mail'] })
  })

  it('sorts by a header that can be sorted by, and says which way', async () => {
    const seen: DataTableSort[] = []
    m = await mount(<Probe onSort={(s) => seen.push(s)} />, { fixtures: true })
    const th = (id: string) => document.querySelector(`thead th[data-column="${id}"]`)!
    expect(th('name').getAttribute('aria-sort')).toBe('ascending')
    expect(th('role').getAttribute('aria-sort')).toBeNull()
    await click(th('name').querySelector('button'))
    await click(th('seen').querySelector('button'))
    expect(seen).toEqual([
      { key: 'name', order: 'desc' },
      { key: 'seen', order: 'asc' },
    ])
    expect(th('seen').getAttribute('aria-sort')).toBe('ascending')
  })

  it('only ever sorts from the largest down where the server has no other order', async () => {
    const seen: DataTableSort[] = []
    m = await mount(<Probe descendingOnly onSort={(s) => seen.push(s)} />, { fixtures: true })
    const th = (id: string) => document.querySelector(`thead th[data-column="${id}"]`)!
    await click(th('seen').querySelector('button'))
    expect(th('seen').getAttribute('aria-sort')).toBe('descending')
    // The column sorted by already: nothing to turn round.
    await click(th('seen').querySelector('button'))
    await click(th('name').querySelector('button'))
    expect(seen).toEqual([
      { key: 'seen', order: 'desc' },
      { key: 'name', order: 'desc' },
    ])
  })

  it('ticks rows and the whole page, and keeps the bulk bar, which goes with a motion of its own', async () => {
    const picks: Set<string>[] = []
    function Picking() {
      const [sel, setSel] = useState(new Set<string>())
      return (
        <Probe
          selected={sel}
          onSelect={(s) => {
            picks.push(s)
            setSel(s)
          }}
        />
      )
    }
    m = await mount(<Picking />, { fixtures: true })
    expect(document.querySelector('[data-slot="bulk"]')!.textContent).toBe('0')
    await click(document.querySelector(`input[aria-label="${tc.table.selectRow('Bo')}"]`))
    expect([...picks.at(-1)!]).toEqual(['b'])
    expect(document.querySelector('[data-slot="bulk"]')!.textContent).toBe('1')
    await click(document.querySelector(`input[aria-label="${tc.table.selectAll}"]`))
    expect([...picks.at(-1)!].sort()).toEqual(['a', 'b'])
    await click(document.querySelector(`input[aria-label="${tc.table.selectAll}"]`))
    expect(picks.at(-1)!.size).toBe(0)
  })

  it('moves between pages with previous and next, and the buttons are off at the ends', async () => {
    const moves: string[] = []
    m = await mount(<Probe hasNext onPage={(d) => moves.push(d)} />, { fixtures: true })
    const button = (label: string) =>
      [...document.querySelectorAll('[data-slot="table-footer"] button')].find(
        (b) => b.textContent === label,
      ) as HTMLButtonElement
    expect(button(tc.table.previous).disabled).toBe(true)
    await click(button(tc.table.next))
    expect(moves).toEqual(['next'])
    expect(document.querySelector('[data-slot="table-footer"]')!.textContent).toContain(tc.table.page(1))
    for (const el of document.querySelectorAll('[data-slot="table-footer"] select, [data-slot="table-footer"] button'))
      expect(desktopHeights(el)).toEqual([])
    expect(
      [...document.querySelectorAll('[data-slot="table-footer"] option')].map((o) => Number(o.textContent)),
    ).toEqual([...PAGE_SIZES])
  })
})

describe('the saved preferences', () => {
  it('ignores what it cannot read, field by field', () => {
    expect(sanitize(null)).toMatchObject({ hidden: [], order: [], widths: {}, density: 'comfortable', pageSize: 50 })
    expect(
      sanitize({ hidden: 'x', order: ['a', 3], widths: { a: 0.4, b: 7, c: '1', d: 0 }, density: 'huge', pageSize: 77 }),
    ).toMatchObject({ hidden: [], order: [], widths: { a: 0.4 }, density: 'comfortable', pageSize: 50 })
    localStorage.setItem('pb.table.x', '{not json')
    expect(readPrefs('x').pageSize).toBe(50)
  })
  it('orders columns by the saved order, new ones after', () => {
    expect(orderIds(['a', 'b', 'c'], ['c', 'gone', 'a'])).toEqual(['c', 'a', 'b'])
  })
  it('keeps a width saved in pixels or (from before) as a share of the table, and nothing else', () => {
    expect(sanitize({ widths: { a: 0.4, b: 180, c: 7, d: 'x', e: 9000, f: -3 } }).widths).toEqual({ a: 0.4, b: 180 })
  })
})

// Dragging, resizing and moving by keyboard. jsdom has no layout, so the headers are given places: column i is 100
// wide from i * 100, and the box and table 1000 wide where a width is wanted.
const pointer = (type: string, target: EventTarget, x: number, kind: 'mouse' | 'touch' = 'mouse') =>
  act(async () => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 0, button: 0 })
    Object.defineProperty(e, 'pointerId', { value: 1 })
    Object.defineProperty(e, 'pointerType', { value: kind })
    target.dispatchEvent(e)
  })
const th = (id: string) => document.querySelector<HTMLElement>(`thead th[data-column="${id}"]`)!
const placeHeaders = () => {
  const at = (el: HTMLElement) => [...document.querySelectorAll('thead th[data-column]')].indexOf(el)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const i = this.matches('thead th[data-column]') ? at(this) : 0
    return {
      left: i * 100,
      right: i * 100 + 100,
      top: 0,
      bottom: 40,
      width: 100,
      height: 40,
      x: i * 100,
      y: 0,
    } as DOMRect
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
}

describe('moving a column by dragging its header', () => {
  it('drags with a mouse: a ghost and a drop indicator while it goes, the new order kept when it lands', async () => {
    const onSort = vi.fn()
    m = await mount(<Probe onSort={onSort} />, { fixtures: true })
    placeHeaders()
    // Seen (the fourth, at 300 to 400) is taken by its middle and dropped before Role (100 to 200).
    await pointer('pointerdown', th('seen'), 350)
    expect(document.querySelector('[data-slot="column-ghost"]')).toBeNull()
    await pointer('pointermove', window, 340)
    expect(document.querySelector('[data-slot="column-ghost"]')?.textContent).toBe('Seen')
    await pointer('pointermove', window, 120)
    expect(document.querySelectorAll('[data-slot="drop-indicator"]')).toHaveLength(1)
    expect(th('role').querySelector('[data-slot="drop-indicator"]')).not.toBeNull()
    // (The browser makes the click right after the release, before anything else runs.)
    await act(async () => {
      const up = new MouseEvent('pointerup', { bubbles: true, clientX: 120 })
      Object.defineProperty(up, 'pointerId', { value: 1 })
      window.dispatchEvent(up)
      th('seen')
        .querySelector('button')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    })
    expect(document.querySelector('[data-slot="column-ghost"]')).toBeNull()
    expect(document.querySelector('[data-slot="drop-indicator"]')).toBeNull()
    expect(headers()).toEqual(['name', 'seen', 'role', 'mail'])
    expect(saved().order).toEqual(['name', 'seen', 'role', 'mail'])
    // The click that lets go of the header is not a sort.
    expect(onSort).not.toHaveBeenCalled()
    await m.unmount()
    m = await mount(<Probe />, { fixtures: true })
    expect(headers()).toEqual(['name', 'seen', 'role', 'mail'])
  })

  it('leaves a click alone: a press with no travel still sorts, and a drop where it was changes nothing', async () => {
    const onSort = vi.fn()
    m = await mount(<Probe onSort={onSort} />, { fixtures: true })
    placeHeaders()
    await pointer('pointerdown', th('seen'), 350)
    await pointer('pointermove', window, 352)
    await pointer('pointerup', window, 352)
    await click(th('seen').querySelector('button'))
    expect(onSort).toHaveBeenCalledTimes(1)
    await pointer('pointerdown', th('seen'), 350)
    await pointer('pointermove', window, 380)
    await pointer('pointerup', window, 380)
    expect(headers()).toEqual(['name', 'role', 'mail', 'seen'])
    expect(saved()).toBeNull()
  })

  it('stops at Escape, and a canceled touch changes nothing', async () => {
    m = await mount(<Probe />, { fixtures: true })
    placeHeaders()
    await pointer('pointerdown', th('seen'), 350)
    await pointer('pointermove', window, 100)
    expect(document.querySelector('[data-slot="column-ghost"]')).not.toBeNull()
    await press(document, 'Escape')
    expect(document.querySelector('[data-slot="column-ghost"]')).toBeNull()
    await pointer('pointerup', window, 100)
    expect(headers()).toEqual(['name', 'role', 'mail', 'seen'])
  })

  it('takes a finger only after a press, so a swipe still scrolls and the page is held still once it has hold', async () => {
    m = await mount(<Probe />, { fixtures: true })
    placeHeaders()
    vi.useFakeTimers()
    try {
      // A swipe before the press is long enough: no drag.
      await pointer('pointerdown', th('seen'), 350, 'touch')
      await pointer('pointermove', window, 300, 'touch')
      await act(async () => void vi.advanceTimersByTime(400))
      expect(document.querySelector('[data-slot="column-ghost"]')).toBeNull()
      await pointer('pointerup', window, 300, 'touch')
      // A press that stays put: the column is taken, the page does not scroll, and it can be dropped.
      await pointer('pointerdown', th('seen'), 350, 'touch')
      await act(async () => void vi.advanceTimersByTime(349))
      expect(document.querySelector('[data-slot="column-ghost"]')).toBeNull()
      await act(async () => void vi.advanceTimersByTime(2))
      expect(document.querySelector('[data-slot="column-ghost"]')).not.toBeNull()
      const scroll = new Event('touchmove', { bubbles: true, cancelable: true })
      window.dispatchEvent(scroll)
      expect(scroll.defaultPrevented).toBe(true)
      await pointer('pointermove', window, 120, 'touch')
      await pointer('pointerup', window, 120, 'touch')
      expect(headers()).toEqual(['name', 'seen', 'role', 'mail'])
      // (The guard that eats the click after a drop takes itself off on the next tick.)
      await act(async () => void vi.advanceTimersByTime(10))
    } finally {
      vi.useRealTimers()
    }
  })

  it('moves with Alt and an arrow on a header, keeps focus on it, and says where it went', async () => {
    m = await mount(<Probe />, { fixtures: true })
    await press(th('role'), 'ArrowLeft', { altKey: true })
    expect(headers()).toEqual(['role', 'name', 'mail', 'seen'])
    expect(saved().order).toEqual(['role', 'name', 'mail', 'seen'])
    expect(document.activeElement).toBe(th('role'))
    expect(document.querySelector('[role="status"]')?.textContent).toBe(tc.table.moved('Role', 1, 4))
    // At the start nothing moves; without Alt the arrow is not a move.
    await press(th('role'), 'ArrowLeft', { altKey: true })
    await press(th('name'), 'ArrowRight')
    expect(headers()).toEqual(['role', 'name', 'mail', 'seen'])
    // On a header that sorts, focus is on its button, and that moves too.
    const sortable = th('seen').querySelector('button')!
    sortable.focus()
    await press(sortable, 'ArrowLeft', { altKey: true })
    expect(headers()).toEqual(['role', 'name', 'seen', 'mail'])
    expect(document.activeElement).toBe(th('seen').querySelector('button'))
    expect(th('role').getAttribute('aria-keyshortcuts')).toContain('Alt+ArrowLeft')
  })

  it('has no tick column or actions column to move: they are not headers of the order', async () => {
    m = await mount(<Probe selected={new Set()} onSelect={() => {}} />, { fixtures: true })
    placeHeaders()
    await press(th('name'), 'ArrowLeft', { altKey: true })
    expect(headers()).toEqual(['name', 'role', 'mail', 'seen'])
    expect(document.querySelector('thead th:first-child input[type="checkbox"]')).not.toBeNull()
    expect(document.querySelector('thead th:last-child [data-slot="table-settings"]')).not.toBeNull()
    expect(document.querySelector('thead th:first-child')?.hasAttribute('data-column')).toBe(false)
    await pointer('pointerdown', document.querySelector('thead th:first-child')!, 20)
    await pointer('pointermove', window, 500)
    expect(document.querySelector('[data-slot="column-ghost"]')).toBeNull()
    await pointer('pointerup', window, 500)
  })

  it('puts the columns back from the settings without touching the density', async () => {
    m = await mount(<Probe />, { fixtures: true })
    await press(th('seen'), 'ArrowLeft', { altKey: true })
    await open()
    await click(
      [...document.querySelectorAll('[data-slot="popover-content"] button')].find(
        (b) => b.textContent === tc.table.compact,
      ),
    )
    await click(
      [...document.querySelectorAll('[data-slot="popover-content"] button')].find(
        (b) => b.textContent === tc.table.resetColumns,
      ),
    )
    expect(headers()).toEqual(['name', 'role', 'mail', 'seen'])
    expect(saved()).toMatchObject({ order: [], hidden: [], widths: {}, custom: false, density: 'compact' })
  })
})

describe('resizing a column', () => {
  const widthOf = (i: number) => parseFloat(document.querySelectorAll('col')[i].style.width)
  const all = () => [0, 1, 2, 3].map(widthOf)
  const edge = (i: number) => document.querySelectorAll<HTMLElement>('[role="separator"]')[i]
  const wide = () => vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
  // Mail is the flexible column: it lies after the role's edge.
  const MAIL_FLEX = COLUMNS.map((c) => ({ ...c, flex: c.id === 'mail' }))

  it('changes only the column whose edge is dragged: the others keep their widths', async () => {
    wide()
    m = await mount(<Probe />, { fixtures: true })
    // 804 of room: the name (flexible) takes what the others (100, 160, 100) leave.
    expect(all()).toEqual([444, 100, 160, 100])
    await pointer('pointerdown', edge(1), 300)
    await pointer('pointermove', window, 340)
    // The others keep their widths while the edge is held, so it follows the pointer: the table grows by 40px.
    expect(all()).toEqual([444, 140, 160, 100])
    expect(document.querySelector('table')!.style.width).toBe('1040px')
    await pointer('pointerup', window, 340)
    // Nothing moves on release: the others are held where they were (in memory only).
    expect(all()).toEqual([444, 140, 160, 100])
    expect(document.querySelector('table')!.style.width).toBe('1040px')
    // Only the column that was sized is kept: not the squeezed or the flexible ones.
    expect(saved().widths).toEqual({ role: 140 })
    // The same the other way, on a column further on (it is at its least width: nothing moves).
    await pointer('pointerdown', edge(3), 800)
    await pointer('pointermove', window, 760)
    await pointer('pointerup', window, 760)
    expect(all()).toEqual([444, 140, 160, 100])
    expect(saved().widths).toEqual({ role: 140 })
  })

  it('starts a second drag from the held widths, and a table drawn again or reset has none held', async () => {
    wide()
    m = await mount(<Probe />, { fixtures: true })
    await pointer('pointerdown', edge(1), 300)
    await pointer('pointermove', window, 340)
    await pointer('pointerup', window, 340)
    await pointer('pointerdown', edge(2), 600)
    await pointer('pointermove', window, 620)
    expect(all()).toEqual([444, 140, 180, 100])
    await pointer('pointerup', window, 620)
    expect(all()).toEqual([444, 140, 180, 100])
    expect(saved().widths).toEqual({ role: 140, mail: 180 })
    // A reload (a new table) has what was saved only: the flexible column takes the room.
    await m.unmount()
    m = await mount(<Probe />, { fixtures: true })
    expect(all()).toEqual([1000 - 196 - 140 - 180 - 100, 140, 180, 100])
    // The settings' reset of the widths drops what is held, too.
    await pointer('pointerdown', edge(1), 300)
    await pointer('pointermove', window, 330)
    await pointer('pointerup', window, 330)
    expect(all()[0]).toBe(1000 - 196 - 140 - 180 - 100)
    await open()
    await click(
      [...document.querySelectorAll('[data-slot="popover-content"] button')].find(
        (b) => b.textContent === tc.table.resetWidths,
      ),
    )
    expect(all()).toEqual([444, 100, 160, 100])
  })

  it('leaves the flexible column to take the remainder again when the box grows, after a drag', async () => {
    const width = wide()
    const watchers: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          watchers.push(cb)
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    m = await mount(<Probe />, { fixtures: true })
    await pointer('pointerdown', edge(1), 300)
    await pointer('pointermove', window, 340)
    await pointer('pointerup', window, 340)
    width.mockReturnValue(2000)
    await act(async () => {
      watchers.forEach((w) => w())
    })
    // 2000 less the 196: the name has what the sized role (140) and the others at their natural widths leave.
    expect(all()).toEqual([1804 - 140 - 160 - 100, 140, 160, 100])
  })

  it('drops what is held when a column is shown or hidden', async () => {
    wide()
    m = await mount(<Probe />, { fixtures: true })
    await pointer('pointerdown', edge(1), 300)
    await pointer('pointermove', window, 340)
    await pointer('pointerup', window, 340)
    expect(all()).toEqual([444, 140, 160, 100])
    await open()
    const box = (name: string) =>
      [...document.querySelectorAll<HTMLLabelElement>('[data-slot="popover-content"] label')]
        .find((l) => l.textContent === name)!
        .querySelector<HTMLInputElement>('input')!
    await click(box('Seen'))
    await click(box('Seen'))
    // Shown again: the flexible column fills (804 less 140, 160 and 100), not the 444 it was held at.
    expect(all()).toEqual([404, 140, 160, 100])
  })

  it('drops what is held when the box changes width, so the old widths do not come back with the old box', async () => {
    const width = wide()
    const watchers: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          watchers.push(cb)
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    m = await mount(<Probe />, { fixtures: true })
    await pointer('pointerdown', edge(1), 300)
    await pointer('pointermove', window, 340)
    await pointer('pointerup', window, 340)
    expect(all()).toEqual([444, 140, 160, 100])
    for (const w of [2000, 1000]) {
      width.mockReturnValue(w)
      await act(async () => {
        watchers.forEach((f) => f())
      })
    }
    expect(all()).toEqual([404, 140, 160, 100])
  })

  it('drops what is held when the table gets the preferences of another list (a folder to another)', async () => {
    wide()
    function Folders() {
      const [id, setId] = useState('probe')
      const prefs = useTablePrefs(id)
      return (
        <>
          <button type="button" data-testid="next" onClick={() => setId('other')} />
          <DataTable
            prefs={prefs}
            columns={COLUMNS}
            rows={ROWS}
            rowId={(r) => r.id}
            rowLabel={(r) => r.name}
            empty="Nobody."
            actions={(r) => <button type="button">act {r.name}</button>}
          />
        </>
      )
    }
    m = await mount(<Folders />, { fixtures: true })
    await pointer('pointerdown', edge(1), 300)
    await pointer('pointermove', window, 340)
    await pointer('pointerup', window, 340)
    expect(all()).toEqual([444, 140, 160, 100])
    await click(document.querySelector('[data-testid="next"]'))
    expect(all()).toEqual([404, 140, 160, 100])
  })

  it('does not widen a table with no actions column past its columns: an edge stays under the pointer', async () => {
    wide()
    m = await mount(<Probe bare />, { fixtures: true })
    expect(all()).toEqual([1000 - 360, 100, 160, 100])
    // The flexible column is narrowed by hand: the table is narrower than its box, and no column takes the slack.
    await pointer('pointerdown', edge(0), 600)
    await pointer('pointermove', window, 500)
    await pointer('pointerup', window, 500)
    expect(all()).toEqual([540, 100, 160, 100])
    expect(document.querySelector('table')!.style.width).toBe('900px')
    // The edge after it is dragged: that column changes, the others do not, and the table ends where the edge is.
    await pointer('pointerdown', edge(1), 640)
    await pointer('pointermove', window, 680)
    expect(document.querySelector('table')!.style.width).toBe('940px')
    await pointer('pointerup', window, 680)
    expect(all()).toEqual([540, 140, 160, 100])
    expect(document.querySelector('table')!.style.width).toBe('940px')
  })

  it('keeps every other column as it is while an edge is held, on a table with no actions column too', async () => {
    wide()
    m = await mount(<Probe bare />, { fixtures: true })
    await pointer('pointerdown', edge(1), 300)
    await pointer('pointermove', window, 340)
    // The table is as wide as its columns: the edge is under the pointer, and nothing else grew.
    expect(all()).toEqual([640, 140, 160, 100])
    expect(document.querySelector('table')!.style.width).toBe('1040px')
    await pointer('pointerup', window, 340)
  })

  it('lets go of a drag when the window loses focus or is hidden: nothing is saved, the cursor comes back', async () => {
    wide()
    m = await mount(<Probe />, { fixtures: true })
    await pointer('pointerdown', edge(1), 300)
    await pointer('pointermove', window, 340)
    expect(document.documentElement.style.cursor).toBe('col-resize')
    await act(async () => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(document.documentElement.style.cursor).toBe('')
    expect(document.documentElement.style.userSelect).toBe('')
    expect(all()).toEqual([444, 100, 160, 100])
    await pointer('pointerup', window, 400)
    expect(saved()).toBeNull()
    // Hidden tab: the same (a press elsewhere, not the second half of a double click).
    await pointer('pointerdown', edge(2), 700)
    await pointer('pointermove', window, 740)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(document.documentElement.style.cursor).toBe('')
    await pointer('pointerup', window, 400)
    expect(saved()).toBeNull()
  })

  it('has the flexible column give the room when it lies after the edge, and take it back', async () => {
    wide()
    m = await mount(<Probe columns={MAIL_FLEX} />, { fixtures: true })
    expect(all()).toEqual([120, 100, 484, 100])
    await pointer('pointerdown', edge(1), 300)
    await pointer('pointermove', window, 340)
    expect(all()).toEqual([120, 140, 444, 100])
    await pointer('pointerup', window, 340)
    // The flexible column was not fixed: it keeps taking the slack.
    expect(saved().widths).toEqual({ role: 140 })
    await pointer('pointerdown', edge(1), 340)
    await pointer('pointermove', window, 300)
    await pointer('pointerup', window, 300)
    expect(all()).toEqual([120, 100, 484, 100])
  })

  it('scrolls the table in its own box once the flexible column is at its least width, and not before', async () => {
    wide()
    m = await mount(<Probe columns={MAIL_FLEX} />, { fixtures: true })
    const table = document.querySelector('table')!
    expect(table.style.width).toBe('1000px')
    // Pulled far past what the flexible column (least 160) can give: the column stops at its most, 640.
    await pointer('pointerdown', edge(1), 300)
    await pointer('pointermove', window, 5000)
    await pointer('pointerup', window, 5000)
    expect(all()).toEqual([120, 640, 160, 100])
    expect(table.style.width).toBe(`${120 + 640 + 160 + 100 + 196}px`)
    expect(document.querySelector('[data-slot="data-table"] > div.overflow-x-auto')).not.toBeNull()
  })

  it('holds a column between its least width and 640, wherever the pointer goes', async () => {
    wide()
    m = await mount(<Probe />, { fixtures: true })
    await pointer('pointerdown', edge(2), 500)
    await pointer('pointermove', window, -5000)
    expect(widthOf(2)).toBe(160)
    await pointer('pointermove', window, 5000)
    expect(widthOf(2)).toBe(640)
    await pointer('pointerup', window, 5000)
    expect(saved().widths.mail).toBe(640)
  })

  it('has the page show the resize cursor, and pick up no text, only while the edge is held', async () => {
    wide()
    m = await mount(<Probe />, { fixtures: true })
    await pointer('pointerdown', edge(1), 300)
    expect(document.documentElement.style.cursor).toBe('col-resize')
    expect(document.documentElement.style.userSelect).toBe('none')
    await pointer('pointerup', window, 300)
    expect(document.documentElement.style.cursor).toBe('')
    expect(document.documentElement.style.userSelect).toBe('')
  })

  it('moves an edge with the arrows (16px, Shift 64px) and says where it is', async () => {
    wide()
    m = await mount(<Probe />, { fixtures: true })
    expect(edge(1).getAttribute('aria-valuenow')).toBe('100')
    expect(edge(1).getAttribute('aria-valuemin')).toBe('100')
    expect(edge(1).getAttribute('aria-valuemax')).toBe('640')
    await press(edge(1), 'ArrowRight')
    expect(widthOf(1)).toBe(116)
    await press(edge(1), 'ArrowRight', { shiftKey: true })
    expect(widthOf(1)).toBe(180)
    await press(edge(1), 'ArrowLeft')
    // The edge stays where the key put it: the others are held, and the table is wider by the 16 + 64 - 16.
    expect(all()).toEqual([444, 164, 160, 100])
    expect(edge(1).getAttribute('aria-valuenow')).toBe('164')
    // At the least width nothing is saved and nothing moves.
    await press(edge(2), 'ArrowLeft')
    expect(widthOf(2)).toBe(160)
  })

  it('turns widths saved as shares of the table into pixels of the room it has now', async () => {
    wide()
    localStorage.setItem(
      'pb.table.probe',
      JSON.stringify({ widths: { name: 0.25, role: 0.25, mail: 0.25, seen: 0.25 }, custom: true }),
    )
    m = await mount(<Probe />, { fixtures: true })
    expect(all()).toEqual([201, 201, 201, 201])
    // Changing one writes pixels for all of them.
    await press(edge(1), 'ArrowRight')
    expect(saved().widths).toEqual({ name: 201, role: 217, mail: 201, seen: 201 })
  })

  it('lifts a saved width that is below the least, and clips one over the most', async () => {
    wide()
    localStorage.setItem(
      'pb.table.probe',
      JSON.stringify({ widths: { name: 40, role: 30, mail: 5000, seen: 150 }, custom: true }),
    )
    m = await mount(<Probe />, { fixtures: true })
    expect(all()).toEqual([120, 100, 640, 150])
  })

  it('goes back to the usual widths from the table settings, and leaves the other settings alone', async () => {
    wide()
    m = await mount(<Probe />, { fixtures: true })
    await press(edge(1), 'ArrowRight')
    expect(all()[1]).toBe(116)
    await open()
    await click(
      [...document.querySelectorAll('[data-slot="popover-content"] button')].find(
        (b) => b.textContent === tc.table.resetWidths,
      ),
    )
    expect(all()).toEqual([444, 100, 160, 100])
    expect(saved().widths).toEqual({})
  })

  it('has an edge on every column, the last one too', async () => {
    m = await mount(<Probe />, { fixtures: true })
    expect(document.querySelectorAll('[role="separator"]')).toHaveLength(4)
  })

  it('takes a press with no travel for nothing, and does not save it', async () => {
    m = await mount(<Probe />, { fixtures: true })
    await pointer('pointerdown', edge(0), 100)
    await pointer('pointerup', window, 100)
    expect(saved()).toBeNull()
  })

  it('ends with the table where nothing follows the last column: its grip gives a touch screen no two pixels to scroll', async () => {
    m = await mount(<Probe bare />, { fixtures: true })
    const grips = [...document.querySelectorAll('[role="separator"]')]
    expect(grips.at(-1)!.className).toContain('right-0')
    expect(grips.at(-1)!.className).not.toContain('-right-')
    expect(grips[0].className).toContain('pointer-coarse:-right-0.5')
  })

  it('has a hit area a finger can use, takes no scroll of the page, and shows its grip on hover or focus of the header', async () => {
    m = await mount(<Probe />, { fixtures: true })
    const grip = edge(0)
    expect(grip.className).toContain('touch-none')
    // On a touch screen the hit area reaches into its own column, and hardly into the next one (a sort button's label).
    expect(grip.className).toContain('pointer-coarse:w-8')
    expect(grip.className).toContain('pointer-coarse:-right-0.5')
    expect(grip.className).not.toContain('touch-hit')
    expect(grip.className).toContain('w-4')
    expect(grip.className).toContain('cursor-col-resize')
    const bar = grip.firstElementChild as HTMLElement
    expect(bar.className).toContain('opacity-0')
    expect(bar.className).toContain('group-hover/head:opacity-100')
    expect(bar.className).toContain('group-hover/grip:bg-primary')
    expect(bar.className).toContain('group-focus-within/head:opacity-100')
  })

  it('drags with a finger the same as with a mouse', async () => {
    wide()
    m = await mount(<Probe />, { fixtures: true })
    await pointer('pointerdown', edge(1), 300, 'touch')
    await pointer('pointermove', window, 350, 'touch')
    await pointer('pointerup', window, 350, 'touch')
    expect(widthOf(1)).toBe(150)
  })
})

describe('no vertical lines', () => {
  const VERTICAL = /(^|:)(border-(x|l|r|s|e)(-|$)|divide-x|shadow-\[-?\d+px_0|ring-x|after:w-px|before:w-px)/
  it('draws no line between columns, in the header, the rows, the columns or the sticky one', async () => {
    m = await mount(<Probe selected={new Set()} onSelect={() => {}} />, { fixtures: true })
    const cells = document.querySelectorAll('table, table > *, thead th, tbody td, tbody th, col, tr')
    expect(cells.length).toBeGreaterThan(10)
    for (const el of cells) {
      const bad = el.className
        .toString()
        .split(/\s+/)
        .filter((c) => VERTICAL.test(c))
      expect(bad, el.outerHTML.slice(0, 80)).toEqual([])
    }
    // The grips (hover and focus only) are not a line at rest either.
    for (const grip of document.querySelectorAll('[role="separator"]')) {
      expect(grip.className).not.toMatch(/(^|\s)(after|before):/)
      expect(grip.className).not.toMatch(/(^|\s)border/)
    }
    // The rows keep their horizontal lines.
    expect(document.querySelector('tbody')!.className).toContain('divide-y')
    expect(document.querySelector('thead')!.className).toContain('border-b')
  })

  it('shades the sticky column softly instead of cutting it with a line, only while there is more to scroll', async () => {
    m = await mount(<Probe />, { fixtures: true })
    const cell = document.querySelector<HTMLElement>('tbody td:last-child')!
    expect(cell.className).toContain('before:bg-linear-to-l')
    expect(cell.className).toContain('before:opacity-(--sticky-shade,0)')
    expect(cell.className).not.toContain('shadow-')
    // Nothing to scroll in a box that was never measured: the shade is off.
    expect(
      document.querySelector<HTMLElement>('[data-slot="data-table"] > div')!.style.getPropertyValue('--sticky-shade'),
    ).toBe('0')
  })
})

describe('fitting the columns to their content', () => {
  // A text is 10px a letter; the layout of jsdom has no widths of its own.
  const measure = () => {
    const real = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (!this.hasAttribute('data-fit')) return real.call(this)
      return { width: (this.textContent?.length ?? 0) * 10, height: 0 } as DOMRect
    })
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
  }
  const long: Row[] = [
    { id: 'a', name: 'Ann', role: 'r'.repeat(20), mail: 'm'.repeat(60), seen: 'today' },
    { id: 'b', name: 'Bo', role: 'member', mail: 'bo@x.test', seen: 'never' },
  ]
  const widths = () => [...document.querySelectorAll('col')].slice(0, 4).map((c) => parseFloat(c.style.width))
  const open = async () => {
    await click(document.querySelector('[data-slot="table-settings"]'))
    await settle(() => document.querySelector('[data-slot="popover-content"]') !== null, 'the settings')
  }

  it('starts each column at its content, cuts a long one at its cap, and gives the rest to the flexible column', async () => {
    measure()
    m = await mount(<Probe rows={long} />, { fixtures: true })
    // Content with the padding: seen below its least (100), role 224, mail 624 capped at 320; the name takes the rest.
    expect(widths()).toEqual([160, 224, 320, 100])
    expect(widths().reduce((n, w) => n + w, 0)).toBe(804)
    expect(saved()).toBeNull()
  })

  it('does not measure again for a new array of the same rows', async () => {
    let reads = 0
    const real = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.hasAttribute('data-fit')) reads++
      return real.call(this)
    })
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
    function Again() {
      const [n, setN] = useState(0)
      return (
        <>
          <button type="button" data-testid="again" onClick={() => setN(n + 1)}>
            {n}
          </button>
          <Probe rows={long.map((r) => ({ ...r }))} />
        </>
      )
    }
    m = await mount(<Again />, { fixtures: true })
    const first = reads
    expect(first).toBeGreaterThan(0)
    await click(document.querySelector('[data-testid="again"]'))
    await click(document.querySelector('[data-testid="again"]'))
    expect(reads).toBe(first)
  })

  it('shrinks the long columns toward their least width before it scrolls', async () => {
    measure()
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700)
    m = await mount(<Probe rows={long} />, { fixtures: true })
    // 504 of room against 764 of content: the least widths (480) fit, so the table does not overflow.
    const w = widths()
    expect(w.reduce((n, x) => n + x, 0)).toBe(504)
    expect(w[0]).toBeGreaterThanOrEqual(120)
    expect(w[1]).toBeGreaterThanOrEqual(100)
    expect(w[2]).toBeGreaterThanOrEqual(160)
    expect(w[3]).toBe(100)
    expect(document.querySelector('table')!.style.minWidth).toBe(`${480 + 196}px`)
  })

  it('hides its scrollbar and fades its left edge on a touch screen only, and never fades over the sticky actions', async () => {
    m = await mount(<Probe rows={long} />, { fixtures: true })
    const box = document.querySelector<HTMLElement>('[data-slot="data-table"] > div')!
    expect(box.className).toContain('pointer-coarse:[scrollbar-width:none]')
    expect(box.className).not.toMatch(/(^|\s)\[scrollbar-width:none\]/)
    // The fade never covers the sticky actions column at the right.
    expect(box.className).toContain('[--fade-right:0px]!')
  })

  it('keeps a width the person set over the content, and goes back to the content on reset', async () => {
    measure()
    localStorage.setItem(
      'pb.table.probe',
      JSON.stringify({ widths: { name: 300, role: 200, mail: 200, seen: 150 }, custom: true }),
    )
    m = await mount(<Probe rows={long} />, { fixtures: true })
    expect(widths()).toEqual([300, 200, 200, 150])
    await open()
    await click(
      [...document.querySelectorAll('[data-slot="popover-content"] button')].find(
        (b) => b.textContent === tc.table.resetWidths,
      ),
    )
    expect(widths()).toEqual([160, 224, 320, 100])
    expect(saved().widths).toEqual({})
  })

  it('fits a column to its widest cell on a double click of its edge, and on Enter, as far as 640', async () => {
    measure()
    localStorage.setItem(
      'pb.table.probe',
      JSON.stringify({ widths: { name: 300, role: 150, mail: 150, seen: 150 }, custom: true }),
    )
    m = await mount(<Probe rows={long} />, { fixtures: true })
    const edges = () => document.querySelectorAll<HTMLElement>('[role="separator"]')
    await act(async () => {
      edges()[1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    expect(saved().widths).toEqual({ name: 300, role: 224, mail: 150, seen: 150 })
    expect(widths()[1]).toBe(224)
    await press(edges()[2], 'Enter')
    expect(saved().widths.mail).toBe(624)
    // A column narrower than its content (a long cell) can be fitted back from a wide width, too.
    await press(edges()[3], 'Enter')
    expect(saved().widths.seen).toBe(100)
  })

  it("takes a header wider than the declared least width as the least, and a `fitMin` column's cells as well", async () => {
    measure()
    const cols: Column<Row>[] = [
      { id: 'name', header: 'Name', required: true, min: 120, cell: (r) => r.name },
      { id: 'role', header: 'A long header', min: 50, cell: (r) => r.role },
      { id: 'mail', header: 'Mail', min: 50, fitMin: true, cell: (r) => r.mail },
      { id: 'seen', header: 'Seen', min: 50, cell: (r) => r.seen },
    ]
    m = await mount(<Probe rows={long} columns={cols} />, { fixtures: true })
    const edge = (i: number) => document.querySelectorAll<HTMLElement>('[role="separator"]')[i]
    // 13 letters and the padding: 154. The mail cell: 600 and the padding, cut at the cap, 320.
    expect(edge(1).getAttribute('aria-valuemin')).toBe('154')
    expect(edge(2).getAttribute('aria-valuemin')).toBe('320')
    expect(edge(3).getAttribute('aria-valuemin')).toBe('64')
  })

  it('gives a cut cell its full text as a tooltip, once the pointer is on it', async () => {
    measure()
    m = await mount(<Probe rows={long} />, { fixtures: true })
    const cell = document.querySelector<HTMLElement>('tbody td[data-column="mail"] > div')!
    vi.spyOn(cell, 'scrollWidth', 'get').mockReturnValue(624)
    vi.spyOn(cell, 'clientWidth', 'get').mockReturnValue(306)
    expect(cell.title).toBe('')
    await act(async () => {
      cell.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    })
    expect(cell.title).toBe('m'.repeat(60))
  })
})

describe('row actions in a narrow box', () => {
  function Acting() {
    const prefs = useTablePrefs('acting')
    return (
      <DataTable
        prefs={prefs}
        columns={COLUMNS}
        rows={ROWS}
        rowId={(r) => r.id}
        rowLabel={(r) => r.name}
        empty="Nobody."
        actions={(r) => (
          <RowAction icon={<i data-icon />} label="View" ariaLabel={`View ${r.name}`} onClick={() => {}} />
        )}
      />
    )
  }
  const action = () => document.querySelector<HTMLElement>('tbody tr button[aria-label="View Ann"]')!

  it('keeps the label of an action while the box is wide', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
    m = await mount(<Acting />, { fixtures: true })
    expect(action().textContent).toBe('View')
    expect(desktopHeights(action())).toEqual([])
    expect(document.querySelectorAll('col')[4].style.width).toBe('196px')
  })

  it('shows only the icon, with its name and a tooltip and a 40px target, once the box is under 640px', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500)
    m = await mount(<Acting />, { fixtures: true })
    expect(action().textContent).toBe('')
    expect(action().getAttribute('title')).toBe('View')
    expect(desktopHeights(action())).toEqual([])
    expect(action().className).toContain('pointer-coarse:size-9')
    // The column of the actions shrinks with them.
    expect(parseFloat(document.querySelector<HTMLElement>('colgroup > col:last-child')!.style.width)).toBeLessThan(120)
  })

  it('lets the first column go below its least width in a narrow box where it would not fit, rather than scroll', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(250)
    function Wide() {
      const prefs = useTablePrefs('wide')
      return (
        <DataTable
          prefs={prefs}
          columns={[{ id: 'name', header: 'Name', required: true, min: 200, cell: (r: Row) => r.name }]}
          rows={ROWS}
          rowId={(r) => r.id}
          rowLabel={(r) => r.name}
          empty="Nobody."
          actions={(r) => <RowAction label="View" ariaLabel={`View ${r.name}`} onClick={() => {}} />}
        />
      )
    }
    m = await mount(<Wide />, { fixtures: true })
    // 250 less the 96 of the actions leaves 154: the column takes its narrow least width, 140, and nothing scrolls.
    expect(document.querySelector('table')!.style.minWidth).toBe('236px')
    expect(parseFloat(document.querySelector('col')!.style.width)).toBe(154)
  })
})

describe('rows as cards on a phone', () => {
  let real: typeof window.matchMedia
  beforeEach(() => {
    real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width: 639px'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      onchange: null,
    })) as typeof window.matchMedia
  })
  afterEach(() => void (window.matchMedia = real))

  it('puts the sort and "select all" on one line, and offers no columns menu', async () => {
    m = await mount(<Probe card onSelect={() => {}} />, { fixtures: true })
    const head = document.querySelector('[data-slot="card-head"]')!
    expect(head.querySelector('[data-slot="card-sort"] select')).not.toBeNull()
    expect(head.querySelector('label input[type="checkbox"]')).not.toBeNull()
    expect(head.className).toContain('phone:flex')
    // The line runs from the right: a "select all" that wraps to its own line stays over the boxes of the rows.
    expect(head.querySelector('label:has(> input[type="checkbox"])')!.className).toContain('phone:mr-auto')
    expect(document.querySelector('[data-slot="table-settings"]')).toBeNull()
    // A card is a row of 44 px on a touch screen.
    expect(document.querySelector('li[data-row] div')!.className).toContain('pointer-coarse:min-h-row')
  })

  it('covers what passes below the last cell of a table that came when the screen got wide', async () => {
    let phone = true
    const changed = new Set<() => void>()
    window.matchMedia = ((query: string) => ({
      get matches() {
        return phone && query.includes('max-width: 639px')
      },
      media: query,
      addEventListener: (_: string, f: () => void) => void changed.add(f),
      removeEventListener: (_: string, f: () => void) => void changed.delete(f),
    })) as unknown as typeof window.matchMedia
    const watching: [Element, () => void][] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        told: () => void
        constructor(told: () => void) {
          this.told = told
        }
        observe = (el: Element) => void watching.push([el, this.told])
        unobserve() {}
        disconnect() {}
      },
    )
    try {
      m = await mount(<Probe card />, { fixtures: true })
      expect(document.querySelector('table')).toBeNull()
      phone = false
      await act(async () => changed.forEach((f) => f()))
      const box = document.querySelector<HTMLElement>('[data-slot="data-table"] > div')!
      const table = box.querySelector('table')!
      // A column is made wider: the table no longer fits its box.
      Object.defineProperty(box, 'scrollWidth', { value: 900 })
      Object.defineProperty(box, 'clientWidth', { value: 600 })
      await act(async () => watching.filter(([el]) => el === table).forEach(([, told]) => told()))
      expect(box.style.getPropertyValue('--sticky-shade')).toBe('1')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
