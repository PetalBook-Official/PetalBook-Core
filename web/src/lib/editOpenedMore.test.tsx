// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { act } from 'react'
import type { Page } from '@/api/types'
import { t } from '@/i18n'
import { storageOnDisk } from '@/testing/memoryChanges'
import { click } from '@/testing/harness'
import {
  cut,
  editorIsThere,
  end,
  kept,
  main,
  nap,
  onServer,
  prose,
  returns,
  seenBefore,
  setUpWrittenApp,
  start,
  until,
  w,
  writeOn,
} from '@/testing/writtenApp'

// More of what can be there after a page that was opened before was written on without a connection (lib/editOpened).

setUpWrittenApp(false)
vi.setConfig({ testTimeout: 90_000 })
const server = (m: string, p: string, b?: unknown) => w.fx.on(main())(m, p, b)
const at = (id: string) => `/s/${main()}/p/${id}`
const text = () => document.body.textContent!
const canWrite = () => prose()?.getAttribute('contenteditable') === 'true'
const pageKept = (id: string) => [...w.shelf.rows.values()].some((r) => r.kind === 'page' && r.key.includes(id))
const asks = () => [t.conflict.title, t.conflict.draftTitle, t.conflict.olderTitle].find((x) => text().includes(x))

async function online(before?: (id: string) => void) {
  seenBefore()
  const { id } = server('POST', '/pages', { folder: '', meta: { title: 'T' }, body: 'first\n\nsecond\n' }).body as Page
  before?.(id)
  await start(at(id))
  await editorIsThere()
  await until(() => pageKept(id), 'the page kept')
  w.disk = storageOnDisk()
  await nap(60)
  return id
}
const store = (id: string, body: string, prev = '') => {
  const { rev, meta } = onServer(id)
  const r = server('PUT', `/pages/${id}/draft`, { baseRev: rev, meta, body, prev, mark: 'zzzzzzzz-3' })
  expect(r.status).toBe(200)
}
const elsewhere = (id: string, body: string) => {
  const { rev, meta } = onServer(id)
  expect(server('PUT', `/pages/${id}`, { baseRev: rev, meta, body }).status).toBe(200)
}
async function offlineAgain(id: string) {
  cut()
  await end(true)
  await start(at(id))
}
const all = () =>
  Object.entries({ ...localStorage })
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')

for (const changed of [false, true])
  it(`source text that does not read, page changed elsewhere: ${changed}`, async () => {
    localStorage.setItem('pb.editor.mode', 'source')
    const id = await online()
    await offlineAgain(id)
    localStorage.setItem('pb.editor.mode', 'source')
    await until(() => document.querySelector('.cm-content[contenteditable="true"]') !== null, 'the source')
    await click(document.querySelector<HTMLElement>('[data-slot="source-header-toggle"]')!)
    await nap(200)
    const { EditorView } = await import('@codemirror/view')
    const view = () => EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-editor')!)!
    await act(async () => view().dispatch({ changes: { from: 0, to: 3, insert: 'BROKEN HEADER' } }))
    await nap(1500)
    expect(all()).toContain('BROKEN HEADER')
    if (changed) elsewhere(id, 'changed elsewhere\n')
    await returns()
    await nap(1500)
    expect(all() + view()?.state.doc.toString()).toContain('BROKEN HEADER')
  })

it('a reader by the time of the return: the text stays', async () => {
  const id = await online()
  await offlineAgain(id)
  await until(canWrite, 'the page')
  await writeOn(id, ' offline')
  Object.assign(w.fx.data.spaces[0].info, { role: 'viewer', permissions: ['read'] })
  await returns()
  await nap(4000)
  expect(kept(id)).toContain('offline')
})

it('a draft that cannot be merged is typed on: asked', async () => {
  const id = await online((id) => {
    store(id, 'first\n\nMY DRAFT\n')
    elsewhere(id, 'first\n\nOTHERS\n')
  })
  await offlineAgain(id)
  await until(canWrite, 'the page')
  await writeOn(id, ' offline')
  await returns()
  await until(() => !!asks(), 'the question', 1500)
  expect(onServer(id).body).toContain('OTHERS')
})

it('answer lost, killed, the draft discarded elsewhere, another change: not back unasked', async () => {
  const id = await online()
  await offlineAgain(id)
  await until(canWrite, 'the page')
  await writeOn(id, ' offline')
  // The store lands, its answer does not.
  const wire = globalThis.fetch
  globalThis.fetch = (async (i: RequestInfo | URL, o?: RequestInit) => {
    const r = await wire(i as never, o)
    if (o?.method === 'PUT' && String(i instanceof Request ? i.url : i).includes('/draft')) {
      cut()
      throw new TypeError('lost')
    }
    return r
  }) as typeof fetch
  await returns()
  await until(() => !!onServer(id).draft, 'landed', 1500)
  await nap(100)
  await end(true)
  globalThis.fetch = wire
  const d = onServer(id)
  server('DELETE', `/pages/${id}/draft`, { version: d.draft!.version, rev: d.rev })
  elsewhere(id, 'zero\n\nfirst\n\nsecond\n')
  w.net.clear()
  w.offline = false
  await start(at(id))
  await until(() => !!asks() || !!onServer(id).draft, 'something', 1500)
  expect(asks()).toBeDefined()
})
