// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BulkBar } from '@/components/admin/manage/BulkBar'
import { StatusDot } from '@/components/admin/StatusDot'
import { DataTable, type Column, type DataTableSort } from '@/components/ui/data-table'
import { FilterChip, TextFilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { useTablePrefs } from '@/lib/tablePrefs'
import { tc } from '@/i18n/console'
import { tg } from '@/i18n/manage'
import { byLabel, chooseChip, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'

// The list template: the toolbar with its search and filter chips, the table's columns menu at its right end, rows
// that become cards on a phone, the floating bar for what is ticked, and a state as a dot with its word.

let realMatchMedia: typeof window.matchMedia
beforeAll(() => {
  installDomShims()
  realMatchMedia = window.matchMedia
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  window.matchMedia = realMatchMedia
  vi.restoreAllMocks()
})

const asPhone = (on: boolean) => {
  window.matchMedia = ((query: string) => ({
    matches: on && query.includes('max-width: 639px'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia
}

interface Row {
  id: string
  name: string
  role: string
}
const ROWS: Row[] = [
  { id: 'a', name: 'Ann', role: 'admin' },
  { id: 'b', name: 'Bo', role: 'member' },
]
const COLUMNS: Column<Row>[] = [
  { id: 'name', header: 'Name', required: true, sortKey: 'name', cell: (r) => r.name },
  { id: 'role', header: 'Role', sortKey: 'role', priority: 2, cell: (r) => r.role },
]

function Page({ onRole }: { onRole?: (v: string) => void }) {
  const prefs = useTablePrefs('template')
  const [text, setText] = useState('')
  const [role, setRole] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [sort, setSort] = useState<DataTableSort>({ key: 'name', order: 'asc' })
  return (
    <DataTable
      prefs={prefs}
      columns={COLUMNS}
      rows={ROWS}
      rowId={(r) => r.id}
      rowLabel={(r) => r.name}
      empty="Nobody."
      sort={sort}
      onSort={setSort}
      toolbar={
        <ListToolbar
          search={{ value: text, onChange: setText, label: 'Search people' }}
          active={role !== ''}
          onClear={() => setRole('')}
        >
          <FilterChip
            name="role"
            label="Role"
            allLabel="All roles"
            value={role}
            onChange={(v) => {
              setRole(v)
              onRole?.(v)
            }}
            options={[
              { value: 'member', label: 'Member' },
              { value: 'admin', label: 'Administrator' },
            ]}
          />
        </ListToolbar>
      }
      card={{
        href: (r) => `/people/${r.id}`,
        render: (r) => (
          <>
            <span className="font-medium">{r.name}</span>
            <StatusDot tone="success">Active</StatusDot>
          </>
        ),
      }}
      selection={{ selected: picked, onChange: setPicked }}
      bulk={
        <BulkBar
          count={picked.size}
          actions={['disable_users']}
          onAction={() => {}}
          onClear={() => setPicked(new Set())}
        />
      }
    />
  )
}

const chip = () => document.querySelector<HTMLElement>('[data-chip="role"]')!

describe('the toolbar and its filter chips', () => {
  it('has the search, the chips, and the columns menu at its right end (not in the table header)', async () => {
    m = await mount(<Page />, { fixtures: true })
    const bar = document.querySelector('[data-slot="list-toolbar"]')!
    expect(bar.querySelector('input[type="search"]')!.getAttribute('aria-label')).toBe('Search people')
    expect(bar.querySelector('[data-slot="table-settings"]')).not.toBeNull()
    expect(document.querySelector('thead [data-slot="table-settings"]')).toBeNull()
    // Without a row action the table has no last column at all.
    expect(document.querySelectorAll('thead th')).toHaveLength(3)
  })

  it('shows "+ Role" while unset, "Role: Member" once set, and its × clears it', async () => {
    m = await mount(<Page />, { fixtures: true })
    expect(chip().textContent).toBe('Role')
    expect(chip().hasAttribute('data-set')).toBe(false)
    await chooseChip('role', 'Member')
    expect(chip().textContent).toContain(tc.chips.set('Role', 'Member'))
    expect(chip().hasAttribute('data-set')).toBe(true)
    // The "Clear filters" button shows while a chip is set.
    expect(document.body.textContent).toContain(tc.chips.clearAll)
    await click(byLabel(tc.chips.clear('Role')))
    expect(chip().hasAttribute('data-set')).toBe(false)
    expect(document.body.textContent).not.toContain(tc.chips.clearAll)
  })

  it('opens a menu of the choices, "all" first, that a screen reader reads as radio items', async () => {
    m = await mount(<Page />, { fixtures: true })
    await click(chip().querySelector<HTMLElement>('button'))
    await settle(() => document.querySelector('[role="menu"]') !== null, 'the menu')
    expect([...document.querySelectorAll('[role="menuitemradio"]')].map((i) => i.textContent)).toEqual([
      'All roles',
      'Member',
      'Administrator',
    ])
  })

  it('a text chip takes a value with Enter and shows the name given for it', async () => {
    let got = ''
    m = await mount(<TextFilterChip name="who" label="Actor" value="" shown="Ann" onChange={(v) => (got = v)} />, {
      fixtures: true,
    })
    await click(document.querySelector('[data-chip="who"] button'))
    await settle(() => document.querySelector('input[name="value"]') !== null, 'the field')
    const input = document.querySelector<HTMLInputElement>('input[name="value"]')!
    expect(input.getAttribute('aria-label')).toBe('Actor')
    await type(input, ' 01ABC ')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tc.chips.applyText))
    expect(got).toBe('01ABC')
  })
})

describe('rows on a phone', () => {
  it('are stacked cards that open the row, with no note about hidden columns', async () => {
    asPhone(true)
    m = await mount(<Page />, { fixtures: true })
    expect(document.querySelector('table')).toBeNull()
    expect(document.querySelector('[data-slot="columns-hidden"]')).toBeNull()
    const cards = [...document.querySelectorAll('[data-slot="data-cards"] li[data-row]')]
    expect(cards).toHaveLength(2)
    const link = cards[0].querySelector('a')!
    expect(link.getAttribute('href')).toBe('/people/a')
    // The card says who it is and the state in a dot with its word.
    expect(link.textContent).toContain('Ann')
    expect(link.querySelector('[data-slot="status-dot"]')!.textContent).toBe('Active')
    // A tick for each card is a 44px target, and sorting has its own control.
    expect(cards[0].querySelector('label')!.className).toContain('size-11')
    expect(document.querySelector('[data-slot="card-sort"] select')).not.toBeNull()
  })

  it('tick a card for the floating bar, which has the count and the way to clear', async () => {
    asPhone(true)
    m = await mount(<Page />, { fixtures: true })
    expect(document.querySelector('[data-slot="bulk-bar"]')).toBeNull()
    await click(byLabel(tc.table.selectRow('Ann')))
    const bar = document.querySelector<HTMLElement>('[data-slot="bulk-bar"]')!
    expect(bar.textContent).toContain(tg.bulk.selected(1))
    expect(bar.className).toContain('sticky')
    expect(bar.className).toContain('safe-area-inset-bottom')
    await click([...bar.querySelectorAll('button')].find((b) => b.textContent === tg.bulk.clear))
    expect(document.querySelector('[data-slot="bulk-bar"]')).toBeNull()
  })

  it('lifts the toasts above the bar while it is up, and lets them down when it goes', async () => {
    asPhone(true)
    m = await mount(<Page />, { fixtures: true })
    expect(document.documentElement.hasAttribute('data-floating-bar')).toBe(false)
    await click(byLabel(tc.table.selectRow('Ann')))
    expect(document.documentElement.hasAttribute('data-floating-bar')).toBe(true)
    await click(byLabel(tc.table.selectRow('Ann')))
    expect(document.documentElement.hasAttribute('data-floating-bar')).toBe(false)
  })

  it('a wider screen keeps the table, with its columns and no cards', async () => {
    asPhone(false)
    m = await mount(<Page />, { fixtures: true })
    expect(document.querySelector('table')).not.toBeNull()
    expect(document.querySelector('[data-slot="data-cards"]')).toBeNull()
  })
})
