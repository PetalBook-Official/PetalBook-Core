// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import type { Page } from '@/api/types'
import { t } from '@/i18n'
import { tcn } from '@/i18n/connection'
import { storageOnDisk } from '@/testing/memoryChanges'
import { click, type } from '@/testing/harness'
import {
  cut,
  draftKey,
  editorIsThere,
  end,
  homeIsThere,
  kept,
  link,
  main,
  nap,
  onServer,
  prose,
  returns,
  seenBefore,
  setUpWrittenApp,
  start,
  title,
  until,
  w,
  writeOn,
} from '@/testing/writtenApp'

// In an app a page that was opened before, in a space that is not kept, can be written on without a connection: the first
// key begins an unsent text on the file and the draft that the kept answer has (docs/design/apps.md §9.5).

setUpWrittenApp(false)

const TITLE = '以前打开过的页'
const text = () => document.body.textContent!
const row = () => document.querySelector('[data-slot="kept-page"]')
const line = () => document.querySelector('[data-slot="kept-bar"]')
// It says of when the page is, and nothing else.
const plain = () => /^这是此设备上 .+ 的版本。$/.test(line()?.textContent ?? '')
const canWrite = () => prose()?.getAttribute('contenteditable') === 'true'
const server = (method: string, path: string, body?: unknown) => w.fx.on(main())(method, path, body)
const at = (id: string) => `/s/${main()}/p/${id}`
const copy = (id: string) => JSON.parse(kept(id)) as Record<string, unknown> & { sent?: unknown[] }
const pageKept = (id: string) => [...w.shelf.rows.values()].some((r) => r.kind === 'page' && r.key.includes(id))
const puts = () => w.net.writes().filter((r) => r.path.endsWith('/draft'))
const asks = () => [t.conflict.title, t.conflict.draftTitle, t.conflict.olderTitle].find((x) => text().includes(x))
const elsewhere = (id: string, body: string, name = TITLE) => {
  const { rev, meta } = onServer(id)
  const r = server('PUT', `/pages/${id}`, { baseRev: rev, meta: { ...meta, title: name }, body })
  expect(r.status).toBe(200)
}

/** A page is opened with a connection; then the app is killed and starts without one, on that page. */
async function opened(o: { body?: string; meta?: object; before?: (id: string) => void; path?: string } = {}) {
  seenBefore()
  const make = { folder: '', meta: { title: TITLE, ...o.meta }, body: o.body ?? '第一段\n\n第二段\n' }
  const { id } = server('POST', '/pages', make).body as Page
  o.before?.(id)
  await start(at(id))
  await editorIsThere()
  await until(() => pageKept(id), 'the page kept')
  await again(id)
  return id
}
async function again(id: string) {
  w.disk = storageOnDisk()
  await end()
  cut()
  await start(at(id))
}
const opens = () => until(() => canWrite(), 'the page to write on')
async function killed(id: string) {
  await end(true)
  await start(at(id))
}

describe('without a connection', () => {
  it('it opens to be written on, and says of when it is', async () => {
    const id = await opened()
    await opens()
    expect(title()!.value).toBe(TITLE)
    expect(prose()!.textContent).toBe('第一段第二段')
    expect(plain()).toBe(true)
    // Only looked at, nothing of it waits.
    expect(kept(id)).toBe('')
    const { unsentOf } = await import('@/editor/unsentOf')
    expect(unsentOf(w.fx.data.auth.signedIn!)).toEqual([])
  }, 60_000)

  it('what is written is kept with what it was typed on, survives a kill, and is sent after the return', async () => {
    const id = await opened()
    const { rev } = onServer(id)
    await opens()
    await writeOn(id, '，离线写的')
    expect(copy(id)).toMatchObject({ baseRev: rev, opened: expect.any(Number) as number })
    await killed(id)
    await opens()
    expect(prose()!.textContent).toBe('第一段第二段，离线写的')
    expect(plain()).toBe(true)
    await writeOn(id, '，再写')
    const before = prose()
    await returns()
    await until(() => !!onServer(id).draft?.body.includes('第二段，离线写的，再写'), 'the server', 1500)
    expect(prose()).toBe(before)
    expect(asks()).toBeUndefined()
    await until(() => line() === null, 'the line gone')
  }, 60_000)

  it('it is listed as unsent, with its title and first words, and its kept answer stays', async () => {
    const id = await opened()
    await opens()
    await writeOn(id, '，离线写的')
    const who = w.fx.data.auth.signedIn!
    const [{ unsentOf }, { unsentMark, unsentCount }, answers] = await Promise.all([
      import('@/editor/unsentOf'),
      import('@/editor/unsentTexts'),
      import('@/lib/lastAnswers'),
    ])
    expect(unsentOf(who)).toMatchObject([{ kind: 'page', name: TITLE, goes: 'send', space: main() }])
    expect(unsentMark(main(), id)).toBe('waiting')
    expect(unsentCount()).toBe(1)
    await act(async () => void (await answers.clearPages()))
    await answers.roomForAnswers(w.shelf, who, 0)
    expect(pageKept(id)).toBe(true)
  }, 60_000)

  it('a title alone is written over the text it had, also after a kill', async () => {
    const id = await opened()
    await opens()
    await type(title()!, '新的标题')
    await until(() => kept(id).includes('新的标题'), 'the title on the device')
    expect(copy(id)).toMatchObject({ bodyText: '第一段\n\n第二段\n' })
    await killed(id)
    await opens()
    expect([title()!.value, prose()!.textContent]).toEqual(['新的标题', '第一段第二段'])
    await returns()
    await until(() => onServer(id).draft?.meta.title === '新的标题', 'the server', 1500)
    expect(onServer(id).draft!.body).toBe('第一段\n\n第二段\n')
  }, 60_000)

  it('one that this device wrote after the answer opens as it was written', async () => {
    const id = await opened()
    // (With a connection once more: written, and the server has it as a draft.)
    await end()
    w.net.clear()
    await start(at(id))
    await editorIsThere()
    w.disk = storageOnDisk()
    await nap(60)
    await writeOn(id, '，已送出')
    await until(() => kept(id).includes('"confirmed"'), 'that it was sent')
    const { version, baseRev } = onServer(id).draft!
    // (Killed: left, it would be in the file.)
    cut()
    await end(true)
    await start(at(id))
    await opens()
    expect(prose()!.textContent).toBe('第一段第二段，已送出')
    await writeOn(id, '，后来')
    expect(copy(id)).toMatchObject({ baseRev, held: version })
    await returns()
    await until(() => !!onServer(id).draft?.body.includes('第二段，已送出，后来'), 'the server', 1500)
    expect(asks()).toBeUndefined()
  }, 60_000)

  it('a page opened as source is written on as source', async () => {
    seenBefore()
    localStorage.setItem('pb.editor.mode', 'source')
    const id = await opened()
    await until(() => document.querySelector('.cm-content[contenteditable="true"]') !== null, 'the source')
    const { openEditor } = await import('@/editor/saveController')
    expect(openEditor(main(), id)!.hasUnsaved()).toBe(false)
    const { EditorView } = await import('@codemirror/view')
    const view = EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-editor')!)!
    await act(async () => view.dispatch({ changes: { from: view.state.doc.length, insert: '源码写的\n' } }))
    await until(() => kept(id).includes('源码写的'), 'the text on the device')
    expect(copy(id).bodyText).toContain('源码写的')
  }, 60_000)

  it('a file that is added is not taken, and nothing of it is in the text', async () => {
    const id = await opened()
    await opens()
    const { uploadFiles } = await import('@/components/editor/pageFiles')
    await act(async () => uploadFiles(prose()!.editor!, [new File(['x'], 'plan.pdf')], { mode: 'file' }))
    await until(() => text().includes(t.files.failed('plan.pdf', '').slice(0, 8)), 'the message')
    expect(prose()!.textContent).toBe('第一段第二段')
    expect(kept(id)).toBe('')
  }, 60_000)

  it('only to read where the person may not write, or it is not known what it would be written on', async () => {
    seenBefore()
    const id = await opened()
    await opens()
    await end()
    const rows = [...w.shelf.rows.values()].filter((r) => r.kind === 'page')
    for (const r of rows) {
      const { rev: _rev, ...page } = JSON.parse(r.json) as Page
      void _rev
      w.shelf.rows.set(r.key, { ...r, json: JSON.stringify(page) })
    }
    await start(at(id))
    await until(() => !!line()?.textContent?.includes(tcn.kept.later), 'the line')
    expect(row()).not.toBeNull()
    expect(canWrite()).toBe(false)
  }, 60_000)

  it('a reader reads', async () => {
    const id = await opened({
      before: () => Object.assign(w.fx.data.spaces[0].info, { role: 'viewer', permissions: ['read'] }),
    })
    await until(() => !!line(), 'the line')
    await nap(100)
    expect(row()).not.toBeNull()
    expect(canWrite()).toBe(false)
    expect(kept(id)).toBe('')
  }, 60_000)
})

describe('while the server may still answer', () => {
  it('nobody writes on the old text', async () => {
    const id = await opened()
    await opens()
    await end()
    w.net.clear()
    w.net.fault(new RegExp(`/pages/${id}(\\?|$)`), { kind: 'hang' })
    await start(at(id))
    await until(() => row() !== null, 'the page to read')
    await until(() => !!line()?.textContent?.includes(tcn.kept.asking), 'the line')
    expect(canWrite()).toBe(false)
  }, 60_000)
})

describe('after the return', () => {
  it('a page nobody typed on is shown as the server has it, and nothing is sent', async () => {
    const id = await opened()
    await opens()
    elsewhere(id, '别处改过\n', '别处的标题')
    const before = puts().length
    await returns()
    await until(() => prose()?.textContent === '别处改过' && title()!.value === '别处的标题', 'the page', 1500)
    expect(canWrite()).toBe(true)
    expect([puts().length, asks(), line()]).toEqual([before, undefined, null])
    // And so it is kept.
    await until(() => [...w.shelf.rows.values()].some((r) => r.json.includes('别处改过')), 'the page kept')
  }, 60_000)

  it('one that was deleted meanwhile is not found', async () => {
    const id = await opened()
    await opens()
    server('DELETE', `/pages/${id}`)
    await returns()
    await until(() => text().includes(t.editor.notFound), 'that it is gone', 1500)
    expect(prose()).toBeNull()
  }, 60_000)

  it('changed at the same place, the person is asked, with both texts there', async () => {
    const id = await opened()
    await opens()
    await writeOn(id, '，离线写的')
    elsewhere(id, '第一段\n\n第二段，别处写的\n')
    await returns()
    await until(() => !!asks(), 'the question', 1500)
    expect(onServer(id).body).toContain('别处写的')
    expect(kept(id)).toContain('离线写的')
    expect(prose()!.textContent).toContain('离线写的')
  }, 60_000)

  it('a newer draft of the same person is asked about, and not written over', async () => {
    const id = await opened()
    await opens()
    await writeOn(id, '，离线写的')
    const { rev, meta } = onServer(id)
    server('PUT', `/pages/${id}/draft`, { baseRev: rev, meta, body: '另一台设备\n', prev: '', mark: 'zzzzzzzz-3' })
    await returns()
    await until(() => asks() === t.conflict.draftTitle, 'the question', 1500)
    expect(onServer(id).draft!.body).toBe('另一台设备\n')
    expect(kept(id)).toContain('离线写的')
  }, 60_000)

  it('so is one that took the place of the draft it was written on', async () => {
    const id = await opened({
      before: (id) => {
        const { rev, meta } = onServer(id)
        server('PUT', `/pages/${id}/draft`, { baseRev: rev, meta, body: '我的草稿\n', prev: '', mark: 'zzzzzzzz-3' })
      },
    })
    await opens()
    expect(prose()!.textContent).toBe('我的草稿')
    await writeOn(id, '，离线写的')
    const { version, baseRev, meta } = onServer(id).draft!
    expect(copy(id)).toMatchObject({ baseRev, held: version, sent: [{ baseRev }] })
    server('PUT', `/pages/${id}/draft`, { baseRev, meta, body: '更新的草稿\n', prev: version, mark: 'zzzzzzzz-9' })
    await returns()
    await until(() => asks() === t.conflict.draftTitle, 'the question', 1500)
    expect(onServer(id).draft!.body).toBe('更新的草稿\n')
  }, 60_000)

  it('where that draft was discarded elsewhere, it does not come back unasked', async () => {
    const id = await opened({
      before: (id) => {
        const { rev, meta } = onServer(id)
        server('PUT', `/pages/${id}/draft`, { baseRev: rev, meta, body: '我的草稿\n', prev: '', mark: 'zzzzzzzz-3' })
      },
    })
    await opens()
    await writeOn(id, '，离线写的')
    server('DELETE', `/pages/${id}/draft`)
    await returns()
    await until(() => !!asks(), 'the question', 1500)
    expect(onServer(id).draft).toBeUndefined()
  }, 60_000)

  it('of a deleted page the text stays, and is offered back', async () => {
    const id = await opened()
    await opens()
    await writeOn(id, '，离线写的')
    server('DELETE', `/pages/${id}`)
    await returns()
    await nap(300)
    expect(prose()!.textContent).toContain('离线写的')
    expect(kept(id)).toContain('离线写的')
    await end()
    await start(at(id))
    await until(() => text().includes(t.editor.recoverTitle), 'the offer', 1500)
    expect(text()).toContain('离线写的')
  }, 60_000)

  it('of a moved page it goes to the page where it is now', async () => {
    const id = await opened()
    await opens()
    await writeOn(id, '，离线写的')
    server('POST', '/folders', { path: '别处' })
    expect(server('POST', `/pages/${id}/move`, { folder: '别处' }).status).toBe(200)
    await returns()
    await until(() => !!onServer(id).draft?.body.includes('离线写的'), 'the server', 1500)
    expect(onServer(id).folder).toBe('别处')
  }, 60_000)

  it('where the person may only read by now, or not that either, the text stays here', async () => {
    const id = await opened()
    await opens()
    await writeOn(id, '，离线写的')
    w.net.clear()
    const refusal = { kind: 'answer', status: 403, body: JSON.stringify({ error: { code: 'no_permission' } }) } as const
    w.net.fault(/\/draft$/, { ...refusal, headers: { 'Content-Type': 'application/json', 'PetalBook-API': '1' } })
    w.offline = false
    const tried = puts().length
    await act(async () => void window.dispatchEvent(new Event('online')))
    await until(() => puts().length > tried, 'the refusal', 1500)
    await nap(100)
    expect(prose()!.textContent).toContain('离线写的')
    expect(kept(id)).toContain('离线写的')
    expect(copy(id).confirmed).toBeUndefined()
  }, 60_000)
})

describe('two windows', () => {
  it('a text that another one began is not written over', async () => {
    const id = await opened()
    await opens()
    await writeOn(id, '，另一个窗口')
    const theirs = copy(id)
    await end(true)
    localStorage.removeItem(draftKey(id))
    w.changes.rows.clear()
    await start(at(id))
    await opens()
    localStorage.setItem(draftKey(id), JSON.stringify(theirs))
    await writeOn(id, '，这个窗口')
    const all = Object.entries({ ...localStorage }).filter(([k]) => k.startsWith(draftKey(id)))
    expect(all).toHaveLength(2)
    expect(all.map(([, v]) => v as string).join()).toContain('，另一个窗口')
  }, 60_000)

  it('one in which nobody typed goes on with the text of the other', async () => {
    const id = await opened()
    await opens()
    await writeOn(id, '，另一个窗口')
    const theirs = copy(id)
    await end(true)
    localStorage.removeItem(draftKey(id))
    w.changes.rows.clear()
    await start(at(id))
    await opens()
    expect(prose()!.textContent).toBe('第一段第二段')
    localStorage.setItem(draftKey(id), JSON.stringify(theirs))
    await returns()
    await until(() => !!onServer(id).draft?.body.includes('另一个窗口'), 'the server', 1500)
    expect(prose()!.textContent).toBe('第一段第二段，另一个窗口')
    expect(asks()).toBeUndefined()
  }, 60_000)
})

it('from a list as well', async () => {
  const id = await opened()
  await end()
  w.net.clear()
  await start()
  await homeIsThere()
  await until(
    () => !!link(id) && [...w.shelf.rows.values()].some((r) => r.kind === 'frame' && r.json.includes(id)),
    'the list kept',
  )
  await end()
  cut()
  await start()
  await homeIsThere()
  await click(link(id))
  await opens()
  expect(plain()).toBe(true)
}, 60_000)

it('a page with a picture keeps it, and what is written beside it goes to the server', async () => {
  const picture = '![花](/assets/P/photo.png)'
  const id = await opened({ body: `第一段\n\n${picture}\n\n第二段\n` })
  await opens()
  expect(prose()!.querySelector('img')).not.toBeNull()
  await writeOn(id, '，离线写的')
  await killed(id)
  await opens()
  expect(prose()!.querySelector('img')).not.toBeNull()
  await returns()
  await until(() => !!onServer(id).draft?.body.includes('离线写的'), 'the server', 1500)
  expect(onServer(id).draft!.body).toBe(`第一段\n\n${picture}\n\n第二段，离线写的\n`)
  expect(asks()).toBeUndefined()
})

it.each([
  ['as it was', false],
  ['as it was before others changed it', true],
])('a page that was deleted and is back by the return, %s', async (_, older) => {
  const id = await opened()
  await opens()
  await writeOn(id, '，离线写的')
  const { pages } = w.fx.data.spaces[0]
  const page = structuredClone(pages.find((p) => p.id === id)!)
  if (older) elsewhere(id, '第零段\n\n第一段\n\n第二段\n')
  const { rev } = onServer(id)
  expect(server('DELETE', `/pages/${id}?rev=${encodeURIComponent(rev)}`, { baseRev: rev }).status).toBeLessThan(300)
  expect(pages.some((p) => p.id === id)).toBe(false)
  pages.push(page)
  await returns()
  await until(() => !!asks() || !!onServer(id).draft?.body.includes('离线写的'), 'the server', 1500)
  expect(prose()!.textContent).toContain('离线写的')
  expect(kept(id)).toContain('离线写的')
})

it('in a space that is archived by the return, the text waits until it is back', async () => {
  const id = await opened()
  await opens()
  await writeOn(id, '，离线写的')
  const { spaceExtra } = w.fx.data.admin
  const was = spaceExtra[main()]?.storage
  spaceExtra[main()] = { ...spaceExtra[main()], storage: { ...was, cache: 'archived' } } as (typeof spaceExtra)[string]
  await returns()
  await until(() => !!w.fx.data.admin.restores[main()], 'the space being restored', 1500)
  // (The space says that it is being restored, in the place of the page.)
  expect(kept(id)).toContain('离线写的')
  expect(kept(id)).not.toContain('"confirmed"')
  await until(() => !!w.fx.data.spaces[0].drafts[id], 'the server', 3000)
  expect(onServer(id).draft!.body).toBe('第一段\n\n第二段，离线写的\n')
  await until(() => !!prose()?.textContent?.includes('离线写的'), 'the page', 1500)
})

vi.setConfig({ testTimeout: 60_000 })
