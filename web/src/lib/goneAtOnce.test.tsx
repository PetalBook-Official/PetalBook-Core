// @vitest-environment jsdom
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import type { Page } from '@/api/types'
import { cut, end, link, main, mine, nap, seenBefore, setUpWrittenApp, start, until, w } from '@/testing/writtenApp'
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
const rowsWith = (id: string) => [...w.shelf.rows.values()].filter((r) => r.json.includes(id)).map((r) => r.key)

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
    expect(rowsWith(made.id)).toEqual([])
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
    expect(rowsWith(inside)).toEqual([])
    const tree = [...w.shelf.rows.values()].find((r) => r.key.endsWith('"tree"]'))!
    expect((JSON.parse(tree.json) as { folders: { path: string }[] }).folders.map((f) => f.path)).not.toContain('A')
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
})
