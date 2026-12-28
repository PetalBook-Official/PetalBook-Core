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

// Longer ways of a page that was opened before and written on without a connection (lib/editOpened).

setUpWrittenApp(false)
vi.setConfig({ testTimeout: 100_000 })
const at = (id: string) => `/s/${main()}/p/${id}`
const server = (m: string, p: string, b?: unknown) => w.fx.on(main())(m, p, b)
const canWrite = () => prose()?.getAttribute('contenteditable') === 'true'
const pageKept = (id: string) => [...w.shelf.rows.values()].some((r) => r.kind === 'page' && r.key.includes(id))
const asks = () =>
  [t.conflict.title, t.conflict.draftTitle, t.conflict.olderTitle].find((x) => document.body.textContent!.includes(x))
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent!.includes(label))
async function kill() {
  Object.keys({ ...localStorage })
    .filter((k) => k.startsWith('pb.lock.'))
    .forEach((k) => localStorage.removeItem(k))
  w.disk = storageOnDisk()
  cut()
  await end(true)
}
const elsewhere = (id: string, name: string, body: string) => {
  const { rev, meta } = onServer(id)
  expect(server('PUT', `/pages/${id}`, { baseRev: rev, meta: { ...meta, title: name }, body }).status).toBe(200)
}
async function opened() {
  seenBefore()
  const { id } = server('POST', '/pages', { folder: '', meta: { title: 'T' }, body: 'first\n\nsecond\n\nthird\n' })
    .body as Page
  await start(at(id))
  await editorIsThere()
  await until(() => pageKept(id), 'the page kept')
  await nap(60)
  await kill()
  await start(at(id))
  await until(canWrite, 'the page to write on')
  return id
}

it('sent by itself over what others wrote, then written on again without a connection', async () => {
  const id = await opened()
  await writeOn(id, ' MINE1')
  elsewhere(id, 'Renamed', 'OTHERS first\n\nsecond\n\nthird\n')
  await kill()
  w.offline = false
  w.net.clear()
  await start()
  for (let i = 0; i < 25 && !onServer(id).draft; i++) await nap(1000)
  await nap(500)
  expect(onServer(id).draft?.body).toContain('MINE1')
  await kill()
  await start(at(id))
  await until(canWrite, 'again')
  await writeOn(id, ' MINE2')
  elsewhere(id, 'Renamed', 'OTHERS first\n\nOTHERS2 second\n\nthird\n')
  await returns()
  await until(() => !!asks() || !!onServer(id).draft?.body.includes('MINE2'), 'the server', 1500)
  expect(asks()).toBe(t.conflict.title)
  expect(onServer(id).body).toContain('OTHERS2')
})

it('a title alone, the page deleted elsewhere: put back with its body', async () => {
  const id = await opened()
  await type(title()!, 'New title')
  await until(() => kept(id).includes('New title'), 'here')
  expect(server('DELETE', `/pages/${id}?rev=${onServer(id).rev}`).status).toBeLessThan(300)
  await returns()
  await nap(300)
  await end()
  await start(at(id))
  await until(() => !!button(t.editor.recover), 'offered', 900)
  const before = w.fx.data.spaces[0].pages.length
  await click(button(t.editor.recover)!)
  await until(() => w.fx.data.spaces[0].pages.length > before, 'put back')
  const p = w.fx.data.spaces[0].pages.find((x) => x.meta.title === 'New title')!
  expect(p.body).toContain('second')
})

it('a title written with a connection and never sent, the page deleted elsewhere: offered and put back with its body', async () => {
  seenBefore()
  const { id } = server('POST', '/pages', { folder: '', meta: { title: 'T' }, body: 'first\n\nsecond\n' }).body as Page
  await start(at(id))
  await editorIsThere()
  await nap(60)
  cut()
  await type(title()!, 'New title')
  await until(() => kept(id).includes('New title'), 'here')
  await kill()
  expect(server('DELETE', `/pages/${id}?rev=${onServer(id).rev}`).status).toBeLessThan(300)
  w.offline = false
  w.net.clear()
  await start(at(id))
  await until(() => !!button(t.editor.recover), 'offered', 900)
  expect(button(t.editor.recover)!.closest('section')!.textContent).toContain('second')
  await click(button(t.editor.recover)!)
  const back = () => w.fx.data.spaces[0].pages.find((x) => x.meta.title === 'New title')
  await until(() => !!back(), 'put back')
  expect(back()!.body).toBe('first\n\nsecond\n')
})
