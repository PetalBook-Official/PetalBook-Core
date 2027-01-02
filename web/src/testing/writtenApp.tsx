// An app with a kept space, or one that is not kept, in which something is written online, and which is then ended, or killed before its storage was on
// the disk, and started without a connection: for lib/justWritten,
// lib/justMoved and lib/writtenNotKept. One app at a time, in `w`.

import { act } from 'react'
import type { Editor } from '@tiptap/core'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, vi } from 'vitest'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import type { Page } from '@/api/types'
import { onboardingKey } from '@/lib/onboarding'
import { badWire } from './badWire'
import { endConnections, watchConnection } from '@/testing/endedConnection'
import { fakeEngine, type FakeEngine } from './fakeEngine'
import { click, installDomShims, settle, type } from './harness'
import { memoryChanges, storageOnDisk } from './memoryChanges'
import { memoryShelf } from './memoryShelf'

export const w = {
  // The engine cannot reach the server: what is done online is not on the device.
  offline: false,
} as {
  offline: boolean
  fx: FixtureServer
  net: ReturnType<typeof badWire>
  engine: FakeEngine
  shelf: ReturnType<typeof memoryShelf>
  changes: ReturnType<typeof memoryChanges>
  disk: ReturnType<typeof storageOnDisk>
}
let root: Root | undefined
let host: HTMLElement
// Each app of the test that is over, as what finishes its saves (see finished).
let over: (() => Promise<unknown>)[] = []

const TRIES = 750
export const until = (check: () => boolean, what: string, tries = TRIES) => settle(check, what, tries)
export const nap = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
export const main = () => w.fx.data.spaces[0].info.id
export const title = () => document.querySelector<HTMLTextAreaElement>('textarea.pb-title')
export const prose = () => document.querySelector<HTMLElement & { editor?: Editor }>('.tiptap.pb-prose')
export const link = (id: string) => document.querySelector(`main a[href$="/p/${id}"]`)
export const told = () => w.engine.asked.filter((a) => a.path.endsWith('/saved')).length
/** The page as the server has it, and as the device has it. */
export const onServer = (id: string) => w.fx.on(main())('GET', `/pages/${id}`).body as Page
export const onDevice = (id: string) => w.engine.device.data.spaces[0].pages.find((p) => p.id === id)
/** What is kept here of a page's text. */
export const draftKey = (id: string) => `pb.draft.${w.fx.data.auth.signedIn}/${main()}/${id}`
export const kept = (id: string) => localStorage.getItem(draftKey(id)) ?? ''

/** The home page with its list of pages. */
export const homeIsThere = () =>
  until(() => document.querySelector('[data-slot="home"] a[href*="/p/"]') !== null, 'the home page')
export const editorIsThere = () => until(() => !!prose()?.editor, 'the page')

export const mine = async () => (await import('@/api/client')).spaceApi(main())
/** The pages of a folder as the app says it. */
export async function listed(folder = '', recursive = true) {
  const list = await (await mine()).listPages({ folder, recursive, limit: 200 })
  return [...(list.pinned ?? []), ...list.items]
}
export const listedPage = async (id: string, folder = '') => (await listed(folder)).filter((x) => x.id === id)

export const seenBefore = () =>
  w.fx.data.auth.users.forEach((u) =>
    localStorage.setItem(onboardingKey(u.id), JSON.stringify({ state: 'done', at: 'x' })),
  )

/** Called once at the top of a test file. `keeps`: whether the device keeps the space. */
export function setUpWrittenApp(keeps = true) {
  const real = globalThis.fetch
  beforeAll(installDomShims)
  beforeEach(async () => {
    localStorage.clear()
    w.offline = false
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
    w.shelf = memoryShelf()
    w.changes = memoryChanges()
    w.fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts' })
    w.net = badWire(fixtureFetch(w.fx))
    w.engine = fakeEngine(w.fx, { online: () => !w.offline })
    if (keeps) w.engine.keep(main())
    globalThis.fetch = w.engine.wire(w.net.wire)
    await globalThis.fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
    })
  })
  afterEach(async () => {
    w.net.clear()
    await end()
    try {
      await finished()
    } finally {
      w.engine.remove()
      globalThis.fetch = real
      window.history.replaceState(null, '', '/')
    }
  })
}

export async function start(path = `/s/${main()}`) {
  // What is still being read is read whole first (appScene, closeApp).
  await vi.dynamicImportSettled()
  vi.resetModules()
  window.history.pushState({}, '', path)
  const { pace } = await import('@/lib/connection')
  Object.assign(pace, { background: 0, between: 0 })
  watchConnection((await import('@/api/exchange')).connection)
  const lasting = await import('@/lib/lastingStorage')
  lasting.setChangeTable(w.changes)
  const answers = await import('@/lib/lastAnswers')
  answers.useShelf(w.shelf)
  answers.pacing.settle = 20
  const sides = await import('@/lib/deviceSides')
  const { savesOf } = await import('@/editor/saveController')
  const space = main()
  over.push(() => {
    sides.noteSidesKnown()
    return savesOf(space)
  })
  const { default: App, queryClient } = await import('@/App')
  await answers.startFromDevice(queryClient)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
}
export async function end(kill = false) {
  if (!root) return
  // What was written by now is all that is kept.
  const rows = [...w.changes.rows]
  await act(async () => root!.unmount())
  // (What it would have asked for again later: its timers outlive it here.)
  ;(await import('@/App')).queryClient.clear()
  for (const client of (await import('@/lib/tenantClient')).appClients()) client.clear()
  ;(await import('@/lib/lastAnswers')).useShelf(null)
  ;(await import('@/lib/lastingStorage')).setChangeTable(null)
  endConnections()
  host.remove()
  document.body.innerHTML = ''
  root = undefined
  await nap(20)
  if (!kill) return
  w.disk.killed()
  w.changes.rows.clear()
  rows.forEach(([k, v]) => w.changes.rows.set(k, v))
}
/**
 * The apps of this test send nothing any more. An editor that is left stores its text by itself, which may wait for what
 * the device has first: an app that is ended here goes on with that, where a real one is gone. The next test has the same
 * person and the same ids of pages on a server of its own, and would be given the text.
 */
async function finished() {
  const saves = over.map((finish) => finish())
  over = []
  let late: ReturnType<typeof setTimeout> | undefined
  const silent = new Promise((_, no) => (late = setTimeout(() => no(new Error('an ended app still saves')), 5_000)))
  await Promise.race([Promise.all(saves), silent]).finally(() => clearTimeout(late))
}
/** No answer comes from the server, to the app or to the engine. */
export const cut = () => {
  w.offline = true
  w.net.fault(/./, { kind: 'reset' })
}
export async function returns() {
  w.offline = false
  w.net.clear()
  await act(async () => void window.dispatchEvent(new Event('online')))
}
/** The device was with the server just now. */
export function fetched() {
  w.offline = false
  w.engine.keep(main())
  w.engine.says(main(), { copy: { synced: Date.now() } })
}

/**
 * A page made and written in the app; the storage is on the disk as it was before. Its text is a draft on the server then,
 * unless it is `left` at once: then it is in the server's file, and the engine has not fetched it.
 */
export async function written(o: {
  title?: string
  body?: string
  // Whether the engine has the page as it was made.
  known: boolean
  folder?: string
  // Made in the app itself, and not on another device.
  here?: boolean
  left?: boolean
}): Promise<string> {
  seenBefore()
  const make = { folder: o.folder ?? '', meta: {}, body: '' }
  let id = o.here ? '' : (w.fx.on(main())('POST', '/pages', make).body as Page).id
  if (o.known) w.engine.keep(main())
  await start()
  if (o.here) {
    await homeIsThere()
    w.offline = true
    id = (await act(async () => (await mine()).createPage(make))).id
    await end()
    await start()
  }
  await until(() => link(id) !== null, 'the list')
  await click(link(id))
  w.disk = storageOnDisk()
  await editorIsThere()
  await write(o)
  if (o.left) await leave(id, o.title!)
  else await until(() => !!w.fx.data.spaces[0].drafts[id], 'the draft')
  await nap(20)
  return id
}
async function write(o: { title?: string; body?: string }) {
  // (The editor takes what is typed once it has settled.)
  await nap(60)
  if (o.title) await type(title()!, o.title)
  if (o.body) await act(async () => void prose()!.editor!.commands.insertContent(o.body!))
}
/** Typed on at the end; until it is kept here. */
export async function writeOn(id: string, text: string) {
  const { editor } = prose()!
  await act(async () => void editor!.commands.insertContentAt(editor!.state.doc.content.size - 1, text))
  await until(() => kept(id).includes(text), 'the text on the device')
}
/** Back to the list while the engine is slow, until the text is in the server's file and kept here as that. */
export async function leave(id: string, name: string) {
  w.offline = true
  await act(async () => window.history.back())
  await until(
    () => onServer(id).meta.title === name && kept(id).includes('"confirmed":"file:') && kept(id).includes(name),
    'the file',
  )
}
