// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import type { Page } from '@/api/types'
import { t } from '@/i18n'
import { storageOnDisk } from '@/testing/memoryChanges'
import { click, type } from '@/testing/harness'
import {
  cut,
  editorIsThere,
  end,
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

// In a space that is kept on the device: a text that was sent by itself (editor/draftSender) and is then written on without a
// connection goes on from the draft that it is there, also where the storage is full (docs/design/apps.md §9.5).

setUpWrittenApp()
vi.setConfig({ testTimeout: 100_000 })
const LONGER = 'A title that is quite a bit longer than the one before it'
const at = (id: string) => `/s/${main()}/p/${id}`
const server = (m: string, p: string, b?: unknown) => w.fx.on(main())(m, p, b)
const canWrite = () => prose()?.getAttribute('contenteditable') === 'true'
const pageKept = (id: string) => [...w.shelf.rows.values()].some((r) => r.kind === 'page' && r.key.includes(id))
const asks = () =>
  [t.conflict.title, t.conflict.draftTitle, t.conflict.olderTitle].find((x) => document.body.textContent!.includes(x))
async function kill() {
  // (The browser lets go of the locks of a window that is killed.)
  Object.keys({ ...localStorage })
    .filter((k) => k.startsWith('pb.lock.'))
    .forEach((k) => localStorage.removeItem(k))
  w.disk = storageOnDisk()
  cut()
  await end(true)
}

/** No room for more than what is there now. */
function fill() {
  let n = 1 << 23,
    all = ''
  for (; n >= 1; n = Math.floor(n / 2)) {
    try {
      localStorage.setItem('other', all + 'x'.repeat(n))
      all += 'x'.repeat(n)
    } catch {
      /* too much */
    }
  }
}

it.each([true, false])('sent by itself, titled again without a connection, storage full: %s', async (full) => {
  seenBefore()
  const { id } = server('POST', '/pages', { folder: '', meta: { title: 'T' }, body: 'first\n\nsecond\n' }).body as Page
  w.engine.keep(main())
  await start(at(id))
  await editorIsThere()
  await until(() => pageKept(id), 'the page kept')
  await nap(60)
  const { rev, meta } = onServer(id)
  const long = 'LONG TEXT OF THE OTHER DEVICE ' + 'word '.repeat(400).trim() + '\n'
  expect(
    server('PUT', `/pages/${id}/draft`, { baseRev: rev, meta, body: long, prev: '', mark: 'zzzzzzzz-3' }).status,
  ).toBe(200)
  await writeOn(id, ' mine')
  await until(() => asks() === t.conflict.draftTitle, 'the question', 1500)
  await click([...document.querySelectorAll('button')].find((b) => b.textContent!.includes(t.conflict.draftUseTheirs))!)
  await until(() => !!prose()!.textContent?.includes('OTHER DEVICE'), 'the other draft')
  await nap(100)
  cut()
  await type(title()!, 'New title')
  await until(() => kept(id).includes('New title'), 'the title here')
  await kill()

  // The app is opened elsewhere, with a connection: the title goes by itself.
  w.offline = false
  w.net.clear()
  await start()
  await until(() => link(main()) !== null || document.querySelector('[data-slot="home"]') !== null, 'home')
  for (let i = 0; i < 30 && !kept(id).includes('"confirmed"'); i++) {
    await nap(1000)
  }
  expect(onServer(id).draft!.body).toContain('OTHER DEVICE')
  expect(onServer(id).draft!.meta.title).toBe('New title')
  await kill()

  // Without a connection: another title, with or without room.
  await start(at(id))
  await until(canWrite, 'the page to write on')
  expect(prose()!.textContent).toContain('OTHER DEVICE')
  if (full) fill()
  await type(title()!, LONGER)
  await until(() => kept(id).includes('quite a bit'), 'the second title')
  if (full) localStorage.removeItem('other')
  await kill()

  await start(at(id))
  await until(() => canWrite() || !!document.querySelector('[data-slot="kept-page"]'), 'the page')
  await nap(300)
  if (canWrite()) await writeOn(id, ' more')
  await returns()
  await until(
    () => !!asks() || !!onServer(id).draft?.body.includes('more') || onServer(id).draft!.meta.title === LONGER,
    'the server',
    1500,
  )
  await nap(300)
  if (!asks()) expect(onServer(id).draft!.body).toContain('OTHER DEVICE')
})

it('sent by itself, written on without a connection, and discarded elsewhere: it does not come back unasked', async () => {
  seenBefore()
  const { id } = server('POST', '/pages', { folder: '', meta: { title: 'T' }, body: 'first\n\nsecond\n' }).body as Page
  w.engine.keep(main())
  await start(at(id))
  await editorIsThere()
  await until(() => pageKept(id), 'the page kept')
  await nap(60)
  cut()
  await writeOn(id, ' mine')
  await kill()
  w.offline = false
  w.net.clear()
  await start()
  await until(() => kept(id).includes('"confirmed"'), 'sent', 3000)
  await kill()
  await start(at(id))
  await until(canWrite, 'the page to write on')
  await writeOn(id, ' more')
  const { draft, rev } = onServer(id)
  expect(server('DELETE', `/pages/${id}/draft`, { version: draft!.version, rev }).status).toBeLessThan(300)
  await returns()
  await until(() => !!asks() || !!onServer(id).draft, 'something', 1500)
  expect(asks()).toBeDefined()
  expect(onServer(id).draft).toBeUndefined()
  expect(prose()!.textContent).toContain('mine more')
})

it('a text the server has, merged by the return with what others wrote: that is shown, and stays when it is written on', async () => {
  seenBefore()
  const { id } = server('POST', '/pages', { folder: '', meta: { title: 'T' }, body: 'first\n\nsecond\n' }).body as Page
  w.engine.keep(main())
  await start(at(id))
  await editorIsThere()
  await until(() => pageKept(id), 'the page kept')
  await nap(60)
  await writeOn(id, ' mine')
  await until(() => kept(id).includes('"confirmed"'), 'sent')
  await kill()
  await start(at(id))
  await until(canWrite, 'the page to write on')
  // Others write in another place, and the server gives the draft with it (the one of the tests does not merge).
  const { drafts } = w.fx.data.spaces[0]
  const { rev, meta } = onServer(id)
  const mine = drafts[id]
  expect(server('PUT', `/pages/${id}`, { baseRev: rev, meta, body: 'OTHERS first\n\nsecond\n' }).status).toBe(200)
  const now = { baseRev: onServer(id).rev, body: 'OTHERS first\n\nsecond mine\n', merged: true as const }
  drafts[id] = { ...mine, ...now }
  await returns()
  await until(() => !!prose()!.textContent?.includes('OTHERS'), 'what the others wrote', 300).catch(() => undefined)
  await type(title()!, 'New title')
  await until(() => onServer(id).draft?.meta.title === 'New title', 'the server', 1500)
  expect(onServer(id).draft!.body).toBe('OTHERS first\n\nsecond mine\n')
  expect(prose()!.textContent).toBe('OTHERS firstsecond mine')
})
