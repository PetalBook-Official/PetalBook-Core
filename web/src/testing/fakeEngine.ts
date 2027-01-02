// A stand-in for the engine of a phone's app (docs/api.md, "Kept spaces on a device: `/device/api`"), for tests only: a
// second fixture server that holds the kept spaces, asked below `/device/api`, and what the app says of it on the
// bridge. It sends what it has when it is asked to settle, as the real one does by itself too. Never imported by the app.

import type { SpaceData, StoredPage } from '@/api/fixtures/data/model'
import { deviceStorage, measuredSpace } from '@/api/fixtures/deviceStorage'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { sweepDrafts } from '@/api/fixtures/routes/drafts'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import type { DeviceStorage } from '@/api/types'
import { installFakeShell, type FakeShell } from './fakeShell'
import { ours } from './ours'

type Item = Record<string, unknown>
type Said = {
  copy?: Item
  items?: Item[]
  conflicts?: Item[]
  unread?: boolean
  seen?: string
  gone?: string
  beside?: number
  // Of a change, by its page or path: what `unsent/item` says of it beside what the list does.
  versions?: Record<string, object>
}
export interface FakeEngine {
  shell: FakeShell
  // What the device holds.
  device: FixtureServer
  // What was asked of the device.
  asked: { method: string; path: string; body?: string }[]
  // `fetch` with the device in front of `through`.
  wire: (through: typeof fetch) => typeof fetch
  keep: (space: string) => void
  // What the device says of a copy, in place of what it finds.
  // `unread`: the list of its changes cannot be read. `seen`: something would be lost with the copy, also without items.
  says: (space: string, what: Said) => void
  // What it was told that the person was shown and wants deleted, by space ('' for what is of none).
  agreed: Map<string, unknown>
  // What is unsent of spaces that are in no list. Null: that cannot be read.
  rest: { files: number; seen: string } | null
  // It answers nothing any more.
  dead: boolean
  changed: () => void
  // What it says of the room it takes (`GET /storage`), in place of what it makes up. `local`: what the local place beside
  // it says, null where that was never opened.
  room: { storage?: DeviceStorage; local?: DeviceStorage | null; status?: number }
  remove: () => void
}

const copyOf = <T>(v: T): T => structuredClone(v)
const same = (a: StoredPage, b: StoredPage) =>
  a.body === b.body && a.folder === b.folder && a.file === b.file && JSON.stringify(a.meta) === JSON.stringify(b.meta)
const pathOf = (p: StoredPage) => (p.folder ? `${p.folder}/${p.file}` : p.file)

export function fakeEngine(
  server: FixtureServer,
  o: {
    // Whether the engine can reach the server now.
    online?: () => boolean
    shell?: Parameters<typeof installFakeShell>[0]
    // Only what is there before writing is switched on.
    readOnly?: boolean
  } = {},
): FakeEngine {
  const device = createFixtureServer({ now: () => Date.now(), mode: 'accounts' })
  Object.assign(device.data, copyOf(server.data), { spaces: [] })
  const synced = new Map<string, SpaceData>()
  const fetchedAt = new Map<string, number>()
  const said = new Map<string, Said>()
  const asked: FakeEngine['asked'] = []
  const agreed: FakeEngine['agreed'] = new Map()
  const room: FakeEngine['room'] = {}
  const sizes = () => room.storage ?? deviceStorage(device.data.spaces.map((s, i) => measuredSpace(s.info.id, i)))
  const find = (d: FixtureServer, id: string) => d.data.spaces.find((s) => s.info.id === id)
  const take = (id: string) => {
    const there = find(server, id)!
    device.data.spaces = [...device.data.spaces.filter((s) => s.info.id !== id), { ...copyOf(there), drafts: {} }]
    synced.set(id, copyOf(there))
  }
  const itemsOf = (id: string): Item[] => {
    const now = find(device, id)!
    const was = synced.get(id)!
    const items: Item[] = []
    for (const p of now.pages) {
      const before = was.pages.find((x) => x.id === p.id)
      const draft = !!now.drafts[p.id]
      if (before && same(before, p)) {
        if (draft) items.push({ page: p.id, path: pathOf(p), kind: 'draft' })
      } else if (!before) items.push({ page: p.id, path: pathOf(p), kind: 'new' })
      else if (pathOf(before) !== pathOf(p))
        items.push({ page: p.id, path: pathOf(p), from: pathOf(before), kind: 'moved' })
      else items.push({ page: p.id, path: pathOf(p), kind: 'changed' })
    }
    for (const p of was.pages)
      if (!now.pages.some((x) => x.id === p.id)) items.push({ page: p.id, path: pathOf(p), kind: 'deleted' })
    return items
  }
  const listOf = (id: string) => said.get(id)?.items ?? itemsOf(id)
  const seenOf = (id: string) => {
    const { seen, copy } = said.get(id) ?? {}
    return seen ?? (listOf(id).length || copy?.aside ? `seen:${JSON.stringify(listOf(id))}` : undefined)
  }
  const conflictsOf = (id: string) => said.get(id)?.conflicts ?? []
  const changed = () => shell.emit('copies.changed', {})

  const settle = (id: string) => {
    if (o.online && !o.online()) return { settled: false, reason: 'offline', unsent: listOf(id).length }
    const held = said.get(id)?.items?.filter((x) => x.held) ?? []
    if (held.length) return { settled: false, reason: 'held', unsent: held.length }
    sweepDrafts(device.data, Date.now(), 0, 0)
    const now = find(device, id)!
    const was = synced.get(id)!
    const there = find(server, id)!
    const inConflict: Item[] = []
    for (const p of now.pages) {
      const before = was.pages.find((x) => x.id === p.id)
      if (before && same(before, p)) continue
      const at = there.pages.findIndex((x) => x.id === p.id)
      if (at < 0) there.pages.push(copyOf(p))
      else if (before && same(before, there.pages[at])) there.pages[at] = copyOf(p)
      else {
        const copy = { ...copyOf(p), id: `${p.id}C`, file: p.file.replace(/\.md$/, ' (conflict copy).md') }
        there.pages.push(copy)
        inConflict.push({ kind: 'body', page: p.id, path: pathOf(p), copyPage: copy.id, copyPath: pathOf(copy) })
      }
    }
    for (const p of was.pages)
      if (!now.pages.some((x) => x.id === p.id)) there.pages = there.pages.filter((x) => x.id !== p.id)
    take(id)
    said.set(id, { conflicts: inConflict })
    changed()
    return { settled: true, unsent: 0 }
  }

  const answer = fixtureFetch(device)
  const json = (body: unknown, status = 200) => ours(JSON.stringify(body), { status })
  const wire: FakeEngine['wire'] = (through) => async (input, init) => {
    const url = String(input)
    if (url === '/device/local/api/storage') return room.local ? json(room.local) : json({ error: 'not_found' }, 404)
    if (!url.startsWith('/device/api/')) return through(input, init)
    const method = init?.method ?? 'GET'
    const path = url.slice('/device/api'.length)
    const body = typeof init?.body === 'string' ? init.body : undefined
    asked.push({ method, path, body })
    if (engine.dead) throw new TypeError('the engine is not there')
    if (o.readOnly && (method !== 'GET' || path.startsWith('/copies'))) return json({ error: 'no_permission' }, 403)
    if (path.startsWith('/storage')) {
      if (room.status) return json({ error: 'internal' }, room.status)
      if (method === 'GET') return json(sizes())
      const other = /^\/storage\/others\/([^/?]+)\?unsent=delete$/.exec(path)?.[1]
      if (path.startsWith('/storage/others/')) {
        const now = sizes()
        const gone = now.others?.find((x) => x.id === other)
        if (method !== 'DELETE' || !gone) return json({ error: other ? 'not_found' : 'invalid' }, other ? 404 : 400)
        room.storage = { ...now, others: now.others!.filter((x) => x !== gone) }
        return json({ freed: gone.bytes ?? 0 })
      }
      const { bytes, removable } = sizes().attachments!
      if (method === 'PUT') {
        const a = { ...sizes().attachments!, ...(JSON.parse(body!) as object) }
        room.storage = { ...sizes(), attachments: a }
        return json({ limit: a.limit, keepDays: a.keepDays, freed: 0, kept: a.bytes })
      }
      room.storage = { ...sizes(), attachments: { ...sizes().attachments!, bytes: bytes - removable, removable: 0 } }
      return json({ freed: removable, kept: bytes - removable })
    }
    if (path === '/copies')
      return json({
        copies: device.data.spaces.map(({ info }) => {
          const items = listOf(info.id)
          return {
            space: info.id,
            name: info.name,
            personal: !!info.personal,
            state: items.length ? 'unsent' : 'ok',
            files: 0,
            of: 0,
            unsent: items.length,
            held: items.filter((x) => x.held).length,
            conflicts: conflictsOf(info.id).length,
            synced: fetchedAt.get(info.id) ?? 1,
            ...said.get(info.id)?.copy,
          }
        }),
      })
    const answered = /^(?:\/copies\/([^/]+))?\/unsent\/seen$/.exec(path)
    if (answered) {
      agreed.set(decodeURIComponent(answered[1] ?? ''), JSON.parse(body ?? '{}'))
      return json({})
    }
    if (path === '/unsent') return engine.rest ? json(engine.rest) : json({ error: 'internal' }, 500)
    // Both versions of one change (`says` gives those of what it made up).
    const one = /^\/copies\/([^/]+)\/unsent\/item\?(.*)$/.exec(path)
    if (one) {
      const at = decodeURIComponent(one[1]!)
      const q = new URLSearchParams(one[2])
      const [page, file] = [q.get('page'), q.get('path')]
      const item = find(device, at) && listOf(at).find((x) => (page ? x.page === page : !x.page && x.path === file))
      if (!item) return json({ error: 'not_found' }, 404)
      const given = said.get(at)?.versions?.[page ?? file ?? '']
      if (given) return json({ ...item, ...(given as object) })
      const now = find(device, at)!
      const side = (p?: StoredPage, draft?: { meta: object; body: string }) =>
        p && { path: pathOf(p), size: p.body.length, meta: draft?.meta ?? p.meta, body: draft?.body ?? p.body }
      return json({
        ...item,
        server: side(synced.get(at)!.pages.find((p) => p.id === page)),
        device: side(
          now.pages.find((p) => p.id === page),
          now.drafts[page ?? ''] as never,
        ),
      })
    }
    const [, id, what] = /^\/copies\/([^/]+)\/(unsent|settle|aside|saved)$/.exec(path) ?? []
    const space = decodeURIComponent(id ?? /^\/spaces\/([^/?]+)/.exec(path)?.[1] ?? '')
    if (!find(device, space)) return json({ error: 'not_found' }, 404)
    if (what === 'unsent' && said.get(space)?.unread) return json({ error: 'internal' }, 500)
    if (what === 'unsent')
      return json({
        items: listOf(space),
        conflicts: conflictsOf(space),
        seen: seenOf(space),
        gone: said.get(space)?.gone,
        beside: said.get(space)?.beside,
      })
    if (what === 'settle') return json(settle(space))
    // The real one fetches a moment later; one with changes of its own is not written over.
    if (what === 'saved') {
      if ((!o.online || o.online()) && itemsOf(space).length === 0) {
        take(space)
        fetchedAt.set(space, Date.now())
        setTimeout(changed)
      }
      return json({})
    }
    if (what === 'aside') {
      const copy = said.get(space)?.copy ?? {}
      if ((JSON.parse(body ?? '{}') as { shown?: number }).shown === copy.aside) {
        said.set(space, { ...said.get(space), copy: { ...copy, aside: undefined } })
        setTimeout(changed)
      }
      return json({ aside: said.get(space)?.copy?.aside ?? 0 })
    }
    const res = await answer(`/api${path}`, init)
    if (method !== 'GET') setTimeout(changed)
    return res
  }
  const shell = installFakeShell({
    platform: 'ios',
    ...o.shell,
    calls: ['app.ready', 'copies.set', 'unsent.changed', ...(o.shell?.calls ?? [])],
    events: ['copies.changed', ...(o.shell?.events ?? [])],
    answers: {
      'copies.set': (p: unknown) => {
        const { space, keep } = p as { space: string; keep: boolean }
        if (keep) take(space)
        else device.data.spaces = device.data.spaces.filter((s) => s.info.id !== space)
        setTimeout(changed)
      },
      ...o.shell?.answers,
    },
  })
  const engine: FakeEngine = {
    shell,
    device,
    asked,
    room,
    wire,
    keep: take,
    says: (space, what) => {
      said.set(space, { ...said.get(space), ...what })
      changed()
    },
    changed,
    agreed,
    rest: { files: 0, seen: '' },
    dead: false,
    remove: shell.remove,
  }
  return engine
}
