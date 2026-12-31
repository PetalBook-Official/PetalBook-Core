// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { listShell, peek, putViews, seedWork, sender } from '@/testing/listKit'
import { t } from '@/i18n'
import { tbk } from '@/i18n/bulk'
import { tc } from '@/i18n/console'
import { onButton } from '@/i18n/menuWords'
import { expectCompactHit } from '@/testing/touch'

// Changing a field, or the tags, of several selected pages: from the table and the board (and the list), through
// the dialogs, against the fixture server.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.restoreAllMocks()
})

const checkFor = (title: string) =>
  document.querySelector<HTMLInputElement>(`input[type="checkbox"][aria-label="${t.manage.selectRow(title)}"]`)!
const bar = () => document.querySelector('[role="toolbar"]')
const barButton = (label: string) => bar()!.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!
const dialog = () => document.querySelector('[role="dialog"]')
const batches = () => m!.requests.filter((r) => r.method === 'POST' && /\/pages\/batch$/.test(r.url))
const sentBody = (i = -1) => JSON.parse(String(batches().at(i)!.body))

async function open(layout: 'table' | 'board' | 'list') {
  let ids: ReturnType<typeof seedWork> | undefined
  m = await mount(listShell, {
    fixtures: true,
    entries: (server) => {
      const send = sender(server)
      ids = seedWork(server)
      if (layout !== 'list')
        putViews(send, { folder: 'Work' }, [
          { name: 'v', layout, group: 'status', ...(layout === 'board' ? { cardFields: ['points'] } : {}) },
        ])
      return ['/s/default/f/Work']
    },
  })
  await settle(
    () =>
      layout === 'table'
        ? document.querySelectorAll('[data-row]').length === 4
        : layout === 'board'
          ? document.querySelectorAll('[data-card]').length === 4
          : document.querySelectorAll('[data-file-key]').length >= 4,
    `the ${layout}`,
  )
  return ids!
}

const selectIn = async (...titles: string[]) => {
  for (const title of titles) await click(checkFor(title))
}

const chooseField = async (key: string) => {
  await settle(() => dialog() !== null, 'the dialog')
  await type(document.getElementById('bulk-field') as HTMLSelectElement, key)
}

describe('the table', () => {
  it('selects pages with a check box each; the bar says how many, and the header selects all that are loaded', async () => {
    await open('table')
    expect(bar()).toBeNull()
    await selectIn('A', 'B')
    expect(bar()!.textContent).toContain(t.manage.selected(2))
    await click(document.querySelector(`input[type="checkbox"][aria-label="${t.manage.selectAllRows}"]`))
    expect(bar()!.textContent).toContain(t.manage.selected(4))
    await click(document.querySelector(`input[type="checkbox"][aria-label="${t.manage.selectAllRows}"]`))
    expect(bar()).toBeNull()
  })

  it('sets a field of the selected pages in one request, and says how many changed', async () => {
    const ids = await open('table')
    await selectIn('A', 'B', 'C')
    await click(barButton(onButton(t.manage.setField)))
    await chooseField('status')
    const value = document.getElementById('bulk-value') as HTMLSelectElement
    await type(value, 'doing')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tbk.apply))
    await settle(() => dialog() === null, 'the dialog closing')
    expect(batches()).toHaveLength(1)
    expect(sentBody()).toEqual({ op: 'set', ids: [ids.A.id, ids.B.id, ids.C.id], key: 'status', value: 'doing' })
    expect(peek(m!.fx, ids.A.id)!.meta.status).toBe('doing')
    expect(peek(m!.fx, ids.B.id)!.meta.status).toBe('doing')
    // C had it already: two changed of three.
    await settle(() => document.body.textContent!.includes(tbk.changed(2, 3)), 'the count')
    // The selection is let go of.
    expect(bar()).toBeNull()
  })

  it('names the refused pages, changes nothing, and keeps the dialog open', async () => {
    const ids = await open('table')
    await selectIn('A', 'B')
    await click(barButton(onButton(t.manage.setField)))
    await chooseField('\u0000other')
    await type(document.getElementById('bulk-key') as HTMLInputElement, 'status')
    await type(document.getElementById('bulk-value') as HTMLInputElement, 'nonsense')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tbk.apply))
    await settle(() => document.querySelector('[data-slot="refused-pages"]') !== null, 'the refusal')
    const shown = document.querySelector('[data-slot="refused-pages"]')!.textContent!
    expect(shown).toContain(tbk.refused(2))
    expect(shown).toContain('A')
    expect(shown).toContain('B')
    expect(dialog()).not.toBeNull()
    expect(peek(m!.fx, ids.A.id)!.meta.status).toBe('done')
    expect(peek(m!.fx, ids.B.id)!.meta.status).toBe('todo')
  })

  it('removes a field with the check box (null)', async () => {
    const ids = await open('table')
    await selectIn('A')
    await click(barButton(onButton(t.manage.setField)))
    await chooseField('note')
    await click(document.querySelector<HTMLElement>('form input[type="checkbox"]'))
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tbk.apply))
    await settle(() => dialog() === null, 'the dialog closing')
    expect(sentBody()).toEqual({ op: 'set', ids: [ids.A.id], key: 'note', value: null })
    expect(peek(m!.fx, ids.A.id)!.meta.note).toBeUndefined()
  })

  it('has no touch target under 44 pixels in the check column and the bar (by class)', async () => {
    await open('table')
    await selectIn('A')
    expectCompactHit(checkFor('A')!.closest('label'))
    for (const b of bar()!.querySelectorAll('button')) expectCompactHit(b)
  })
})

describe('tags', () => {
  it('adds and removes tags of the selected pages in one request', async () => {
    const ids = await open('table')
    await selectIn('A', 'B')
    await click(barButton(onButton(t.manage.editTags)))
    await settle(() => dialog() !== null, 'the dialog')
    const apply = () => [...document.querySelectorAll('button')].find((b) => b.textContent === tbk.apply)!
    // Nothing to do yet: the button waits.
    expect(apply().disabled).toBe(true)
    await type(document.getElementById('bulk-add') as HTMLInputElement, '冬季, 新')
    await type(document.getElementById('bulk-remove') as HTMLInputElement, '栀子')
    expect(apply().disabled).toBe(false)
    await click(apply())
    await settle(() => dialog() === null, 'the dialog closing')
    expect(sentBody()).toEqual({ op: 'tags', ids: [ids.A.id, ids.B.id], add: ['冬季', '新'], remove: ['栀子'] })
    expect(peek(m!.fx, ids.A.id)!.meta.tags).toEqual(['冬季', '新'])
    expect(peek(m!.fx, ids.B.id)!.meta.tags).toEqual(['冬季', '新'])
    await settle(() => document.body.textContent!.includes(tbk.changed(2, 2)), 'the count')
  })

  it('does not send a tag that is both added and removed', async () => {
    await open('table')
    await selectIn('A')
    await click(barButton(onButton(t.manage.editTags)))
    await settle(() => dialog() !== null, 'the dialog')
    await type(document.getElementById('bulk-add') as HTMLInputElement, 'x')
    await type(document.getElementById('bulk-remove') as HTMLInputElement, 'x')
    expect(dialog()!.textContent).toContain(tbk.tagsBoth('x'))
    expect([...document.querySelectorAll('button')].find((b) => b.textContent === tbk.apply)!.disabled).toBe(true)
    expect(batches()).toHaveLength(0)
  })
})

describe('the board', () => {
  it('selects cards, and the same bar changes their field', async () => {
    const ids = await open('board')
    await selectIn('A', 'D')
    expect(bar()!.textContent).toContain(t.manage.selected(2))
    await click(barButton(onButton(t.manage.setField)))
    await chooseField('points')
    await type(document.getElementById('bulk-value') as HTMLInputElement, '9')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tbk.apply))
    await settle(() => dialog() === null, 'the dialog closing')
    expect(sentBody()).toEqual({ op: 'set', ids: [ids.A.id, ids.D.id], key: 'points', value: 9 })
    expect(peek(m!.fx, ids.D.id)!.meta.points).toBe(9)
  })
})

describe('the list', () => {
  it('offers both actions beside move and delete, and only for pages', async () => {
    await open('list')
    const row = () => document.querySelector<HTMLElement>(`[aria-label="${tc.table.selectRow('A')}"]`)
    await settle(() => row() !== null, 'the check box')
    await click(row())
    expect(bar()!.textContent).toContain(onButton(t.manage.setField))
    expect(bar()!.textContent).toContain(onButton(t.manage.editTags))
    expect(barButton(onButton(t.manage.setField)).hasAttribute('disabled')).toBe(false)
  })
})
