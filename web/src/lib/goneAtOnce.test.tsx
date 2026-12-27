// @vitest-environment jsdom
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import type { Page, TreeResponse } from '@/api/types'
import {
  cut,
  end,
  kept as keptText,
  link,
  listedPage,
  main,
  mine,
  nap,
  onServer,
  seenBefore,
  setUpWrittenApp,
  start,
  until,
  w,
  written,
} from '@/testing/writtenApp'
import { storageOnDisk } from '@/testing/memoryChanges'

// What this device deleted or moved is right at once in every list it shows from its own store, also after the app was
// killed and started without a connection (docs/design/apps.md §9.5).

const make = (title: string, folder = '') =>
  (w.fx.on(main())('POST', '/pages', { folder, meta: title ? { title } : {}, body: 'x\n' }).body as Page).id

let steps = 0
async function visit(path: string, ready: () => boolean) {
  await act(async () => {
    const state = { idx: ++steps, key: `step${steps}` }
    window.history.pushState(state, '', path)
    window.dispatchEvent(new PopStateEvent('popstate', { state }))
  })
  await nap(300)
  await until(ready, path)
}
const home = () => `/s/${main()}`
const pageAt = (id: string) => `/s/${main()}/p/${id}`
const folderAt = (f: string) => `/s/${main()}/f/${f}`
const onHome = (id: string) => () => !!document.querySelector(`[data-slot="home"] a[href$="/p/${id}"]`)
const noHome = () => !document.querySelector('[data-slot="home"]')
const elsewhere = () => visit(`/s/${main()}/check`, noHome)
const inFolderPage = (id?: string) => () =>
  noHome() && !!(id ? link(id) : document.querySelector('main a[href*="/p/"]'))

// Each list of pages in memory and on the device, by its question, with the ids in it.
function idsOf(data: unknown): string[] {
  const d = data as { items?: { id: string }[]; pinned?: { id: string }[]; pages?: unknown[] } | undefined
  if (Array.isArray(d?.pages)) return d.pages.flatMap(idsOf)
  return [...(d?.pinned ?? []), ...(d?.items ?? [])].map((x) => x.id)
}
async function inMemory(): Promise<{ key: string; folder?: string; data: unknown }[]> {
  const { appClients } = await import('@/lib/tenantClient')
  return appClients().flatMap((qc) =>
    qc
      .getQueryCache()
      .findAll({ queryKey: ['space', main()] })
      .filter((q) => ['pages', 'sidebar'].includes(q.queryKey[2] as string) && q.state.data !== undefined)
      .map((q) => ({
        key: JSON.stringify(q.queryKey),
        folder: (q.queryKey.at(-1) as { folder?: string }).folder,
        data: q.state.data,
      })),
  )
}
const listsWith = async (id: string) => (await inMemory()).filter((l) => idsOf(l.data).includes(id))
const pageRow = (id: string) => [...w.shelf.rows.values()].find((r) => r.kind === 'page' && r.key.includes(id))
// What a start draws of a question from what is kept, before anything answers.
async function drawn<T>(...question: unknown[]): Promise<T | undefined> {
  const { appClients } = await import('@/lib/tenantClient')
  for (const qc of appClients()) {
    const data = qc.getQueryCache().build(qc, { queryKey: ['space', main(), ...question] }).state.data
    if (data !== undefined) return data as T
  }
}
const keptPageOf = async (id: string) => {
  const { pageOnDevice } = await import('@/lib/lastAnswers')
  const { appClients, tenantOfClient } = await import('@/lib/tenantClient')
  for (const qc of appClients()) {
    const got = await pageOnDevice(tenantOfClient(qc) ?? '', main(), id)
    if (got) return got.page
  }
  return null
}
const never = () => new Promise<never>(() => undefined)

// Whether the page was ever on the screen from the start on.
function watched(id: string) {
  const seen = { ever: false }
  const look = () => void (seen.ever ||= link(id) !== null)
  const by = new MutationObserver(look)
  by.observe(document.body, { childList: true, subtree: true })
  return { seen, stop: () => by.disconnect() }
}
async function killedAndStarted(path: string) {
  await end(true)
  cut()
  await start(path)
}
async function opened(id: string) {
  seenBefore()
  await start()
  w.disk = storageOnDisk()
  await until(onHome(id), 'the home page')
}

describe('a space that is not kept', () => {
  setUpWrittenApp(false)

  it('a page made and deleted is not in the home list after a kill and a start without a connection', async () => {
    const stays = make('stays')
    await opened(stays)
    const made = await act(async () => (await mine()).createPage({ folder: '', meta: {}, body: '' }))
    await act(async () => {
      const { appClients } = await import('@/lib/tenantClient')
      await Promise.all(appClients().map((qc) => qc.invalidateQueries()))
    })
    await until(onHome(made.id), 'the new page in the list')
    await nap(60)
    await visit(pageAt(made.id), () => true)
    await act(async () => (await mine()).deletePage(made.id))
    await nap(60)
    await end(true)
    cut()
    const watch = watched(made.id)
    await start(home())
    await until(onHome(stays), 'the home page')
    await nap(100)
    watch.stop()
    expect(watch.seen.ever).toBe(false)
    expect(pageRow(made.id)).toBeUndefined()
  }, 60_000)

  it('deleted and moved pages leave the lists in memory at once, and a moved one is in its new folder', async () => {
    const stays = make('stays', 'A')
    const gone = make('gone', 'A')
    const moved = make('moved', 'A')
    make('there', 'B')
    await opened(gone)
    await visit(folderAt('B'), inFolderPage())
    await visit(folderAt('A'), inFolderPage(moved))
    await elsewhere()
    cut()
    w.offline = false
    w.net.clear()
    expect((await listsWith(gone)).length).toBeGreaterThan(1)
    await act(async () => (await mine()).deletePage(gone))
    await act(async () => (await mine()).movePage(moved, 'B'))
    cut()
    expect(await listsWith(gone)).toEqual([])
    const holds = await listsWith(moved)
    expect(holds.filter((l) => l.folder === 'A')).toEqual([])
    expect(holds.some((l) => l.folder === 'B')).toBe(true)
    await visit(folderAt('A'), inFolderPage(stays))
    expect(link(gone)).toBeNull()
    expect(link(moved)).toBeNull()
    await visit(folderAt('B'), inFolderPage(moved))
  }, 60_000)

  it('after a kill, a moved page is in its old folder no more', async () => {
    const stays = make('stays', 'A')
    const moved = make('moved', 'A')
    make('there', 'B')
    await opened(moved)
    await visit(folderAt('B'), inFolderPage())
    await visit(folderAt('A'), inFolderPage(moved))
    await nap(60)
    await elsewhere()
    await act(async () => (await mine()).batchPages({ op: 'move', ids: [moved], folder: 'B' }))
    const watch = watched(moved)
    await killedAndStarted(folderAt('A'))
    await until(() => link(stays) !== null, 'folder A')
    await nap(100)
    watch.stop()
    expect(watch.seen.ever).toBe(false)
    await visit(folderAt('B'), inFolderPage(moved))
  }, 60_000)

  it('a deleted folder is gone with its pages', async () => {
    const stays = make('stays')
    const inside = make('inside', 'A')
    await opened(inside)
    await nap(60)
    await elsewhere()
    await act(async () => (await mine()).deleteFolder('A', true))
    expect(await listsWith(inside)).toEqual([])
    await killedAndStarted(home())
    await until(onHome(stays), 'the home page')
    expect(link(inside)).toBeNull()
    expect(await keptPageOf(inside)).toBeNull()
    expect((await drawn<TreeResponse>('tree'))!.folders.map((f) => f.path)).not.toContain('A')
  }, 60_000)

  it('a text that was not sent stays, and the page it was typed on', async () => {
    const stays = make('stays')
    const gone = make('typed on')
    await opened(gone)
    await visit(pageAt(gone), () => [...w.shelf.rows.values()].some((r) => r.kind === 'page'))
    const { draftRef, loadDraft, saveDraft } = await import('@/editor/draftStore')
    const ref = draftRef(w.fx.data.auth.signedIn!, main(), gone)
    const fields = { title: 'typed on', subtitle: '', source: [], tags: [] }
    saveDraft(ref, { baseRev: 'r', fields, bodyText: 'not sent', savedAt: Date.now(), token: 't' })
    await visit(home(), onHome(stays))
    await act(async () => (await mine()).batchPages({ op: 'delete', ids: [gone] }))
    expect(loadDraft(ref)?.bodyText).toBe('not sent')
    expect([...w.shelf.rows.values()].filter((r) => r.kind === 'page' && r.json.includes(gone))).toHaveLength(1)
  }, 60_000)

  it('what the server refused stays, and what was moved back is back', async () => {
    const kept = make('kept', 'A')
    make('there', 'B')
    await opened(kept)
    await visit(folderAt('B'), inFolderPage())
    await visit(folderAt('A'), inFolderPage(kept))
    await elsewhere()
    w.net.fault(new RegExp(`/pages/${kept}$`), { kind: 'reset' })
    await expect(act(async () => (await mine()).deletePage(kept))).rejects.toThrow()
    w.net.clear()
    expect((await listsWith(kept)).length).toBeGreaterThan(1)
    await act(async () => (await mine()).movePage(kept, 'B'))
    await act(async () => (await mine()).movePage(kept, 'A'))
    const holds = await listsWith(kept)
    expect(holds.some((l) => l.folder === 'A')).toBe(true)
    expect(holds.filter((l) => l.folder === 'B')).toEqual([])
  }, 60_000)

  it('nobody waits for a database that does not answer, and a kill then loses nothing of it', async () => {
    const stays = make('stays')
    const gone = make('gone')
    const inside = make('inside', 'A')
    await opened(gone)
    await until(onHome(inside), 'the page in the folder')
    await nap(60)
    // A text of the server's is kept here, which has to go with its page.
    const { rev, meta } = onServer(inside)
    await act(async () => (await mine()).savePage(inside, { baseRev: rev, meta, body: 'more\n' }))
    expect(keptText(inside)).toContain('more')
    const { frames, get, pages, put, drop } = w.shelf
    Object.assign(w.shelf, { frames: never, get: never, pages: never, put: never, drop: never })
    let done = 0
    await act(async () => {
      const api = await mine()
      void api.deletePage(gone).then(() => done++)
      void api.deleteFolder('A', true).then(() => done++)
    })
    await until(() => done === 2, 'both deletions')
    expect(await listsWith(gone)).toEqual([])
    expect(await listsWith(inside)).toEqual([])
    const watch = [watched(gone), watched(inside)]
    await end(true)
    Object.assign(w.shelf, { frames, get, pages, put, drop })
    cut()
    await start(home())
    await until(onHome(stays), 'the home page')
    await nap(100)
    watch.forEach((x) => x.stop())
    expect(watch.map((x) => x.seen.ever)).toEqual([false, false])
  }, 60_000)

  it('what is saved while a folder is renamed is not written over, and no kept page is read for it', async () => {
    const id = make('one', 'A')
    await opened(id)
    await visit(pageAt(id), () => !!pageRow(id))
    await nap(60)
    const { appClients } = await import('@/lib/tenantClient')
    const old = JSON.parse(pageRow(id)!.json) as Page
    const { get, put } = w.shelf
    let reads = 0
    const saved: string[] = []
    w.shelf.get = (key) => (reads++, get(key))
    w.shelf.put = async (rows, still) => {
      saved.push(...rows.filter((r) => r.key.includes(`"seen","${id}"`)).map((r) => r.json))
      await new Promise((r) => setTimeout(r, 20))
      return put(rows, still)
    }
    await act(async () => {
      const moving = (await mine()).moveFolder('A', 'B')
      const newer = { ...old, body: 'NEWER\n', rev: 'newer' }
      appClients().forEach((qc) => qc.setQueryData(['space', main(), 'seen', id], newer))
      await moving
    })
    expect(reads).toBe(0)
    await until(() => pageRow(id)!.json.includes('NEWER'), 'the newer page')
    await nap(100)
    Object.assign(w.shelf, { get, put })
    expect(saved.length).toBeGreaterThan(0)
    expect(saved.every((json) => json.includes('NEWER'))).toBe(true)
    await end(true)
    cut()
    await start(home())
    await until(onHome(id), 'the home page')
    expect(await keptPageOf(id)).toMatchObject({ folder: 'B', path: 'B/one.md', body: 'NEWER\n' })
  }, 60_000)

  it('a moved page has the title and the folder that the newest list says', async () => {
    const id = make('NEW title', 'A')
    make('there', 'B')
    await opened(id)
    await visit(folderAt('B'), inFolderPage())
    await visit(folderAt('A'), inFolderPage(id))
    await elsewhere()
    await nap(60)
    // Looked at days ago, when the page had another title and was in another folder.
    const row = [...w.shelf.rows.values()].find((r) => r.kind === 'frame' && r.key.includes('"pages"'))!
    const key = `${row.key.slice(0, row.key.indexOf('|["'))}|["space","${main()}","pages","table",{"folder":"Z"}]`
    const item = {
      id,
      path: 'Z/o.md',
      folder: 'Z',
      title: 'OLD title',
      label: 'OLD title',
      source: [],
      updated: '2027',
    }
    w.shelf.rows.set(key, { ...row, key, json: JSON.stringify({ items: [item] }), at: 1, used: Date.now() })
    // (It is read by a start.)
    await end()
    await start(`/s/${main()}/check`)
    await nap(100)
    const count = async () => {
      const { folders } = (await drawn<TreeResponse>('tree'))!
      return ['A', 'B'].map((path) => folders.find((f) => f.path === path)?.pages ?? 0)
    }
    await act(async () => (await mine()).movePage(id, 'B'))
    await killedAndStarted(folderAt('B'))
    await until(() => link(id) !== null, 'folder B')
    expect(link(id)!.textContent).toContain('NEW title')
    expect(await count()).toEqual([0, 2])
  }, 60_000)

  it('a moved page with a text that was not sent is in its new folder, and the text is as it was', async () => {
    const stays = make('stays', 'A')
    make('there', 'B')
    await opened(stays)
    const made = await act(async () => (await mine()).createPage({ folder: 'A', meta: { title: 'mine' }, body: 'x' }))
    await visit(folderAt('B'), inFolderPage())
    await visit(folderAt('A'), inFolderPage(made.id))
    await nap(60)
    const { draftRef, loadDraft, saveDraft } = await import('@/editor/draftStore')
    const ref = draftRef(w.fx.data.auth.signedIn!, main(), made.id)
    const { confirmed: _confirmed, ...text } = loadDraft(ref)!
    void _confirmed
    saveDraft(ref, { ...text, bodyText: 'not sent', savedAt: Date.now() + 5, token: 't' })
    const typed = keptText(made.id)
    await elsewhere()
    await act(async () => (await mine()).batchPages({ op: 'move', ids: [made.id], folder: 'B' }))
    await killedAndStarted(folderAt('A'))
    await until(() => link(stays) !== null, 'folder A')
    await nap(100)
    expect(link(made.id)).toBeNull()
    expect(keptText(made.id)).toBe(typed)
    await visit(folderAt('B'), inFolderPage(made.id))
  }, 60_000)

  it('a page that is back is shown, though the list says the same as before it was deleted', async () => {
    const back = make('back')
    await opened(back)
    await nap(60)
    const { appClients } = await import('@/lib/tenantClient')
    const lists = appClients().flatMap((qc) =>
      qc
        .getQueryCache()
        .findAll({ queryKey: ['space', main(), 'pages'] })
        .filter((q) => q.state.data !== undefined)
        .map((q) => ({ qc, queryKey: q.queryKey, data: q.state.data })),
    )
    await act(async () => (await mine()).deletePage(back))
    expect(await listsWith(back)).toEqual([])
    cut()
    await nap(20)
    await act(async () => lists.forEach(({ qc, queryKey, data }) => qc.setQueryData(queryKey, structuredClone(data))))
    await nap(60)
    await killedAndStarted(home())
    await until(onHome(back), 'the page')
  }, 60_000)
})

describe('a kept space', () => {
  setUpWrittenApp(true)

  it('a start without a connection never shows the list as it was before a deletion', async () => {
    const stays = make('stays')
    const gone = make('gone')
    w.engine.keep(main())
    await opened(gone)
    await nap(60)
    await visit(pageAt(gone), () => true)
    await act(async () => (await mine()).deletePage(gone))
    const watch = watched(gone)
    await killedAndStarted(home())
    await until(onHome(stays), 'the home page')
    await nap(100)
    watch.stop()
    expect(watch.seen.ever).toBe(false)
  }, 60_000)

  it('a folder renamed to the name of one deleted before keeps the page just written in it', async () => {
    make('old', 'A')
    w.engine.keep(main())
    const id = await written({ title: 'mine', body: 'my text', known: false, here: true, folder: 'C', left: true })
    await act(async () => (await mine()).deleteFolder('A', true))
    await act(async () => (await mine()).moveFolder('C', 'A'))
    await killedAndStarted(home())
    await until(onHome(id), 'the home page')
    expect((await listedPage(id)).map((x) => x.folder)).toEqual(['A'])
  }, 60_000)
})
