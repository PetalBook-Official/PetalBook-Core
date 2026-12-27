// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { act } from 'react'
import { click } from '@/testing/harness'
import { storageOnDisk } from '@/testing/memoryChanges'
import {
  cut,
  editorIsThere,
  end,
  homeIsThere,
  kept,
  link,
  main,
  mine,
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
  written,
} from '@/testing/writtenApp'

// In a space that is not kept on the device the last answers are all there is without a connection: they show what this
// device wrote after them (docs/design/apps.md §9.5).

setUpWrittenApp(false)

const row = () => document.querySelector('[data-slot="kept-page"]')
async function killed(path?: string) {
  // (First: closed here, the page would still send what it has.)
  cut()
  await end(true)
  await start(path)
  await homeIsThere()
}
const named = (id: string, name: string) => until(() => !!link(id)?.textContent?.includes(name), `${name} in the list`)
const once = (id: string) => expect(document.querySelectorAll(`main a[href$="/p/${id}"]`)).toHaveLength(1)
async function reads(id: string, ...texts: string[]) {
  await click(link(id))
  await until(() => row() !== null, 'the page to read')
  for (const text of texts) expect(row()!.parentElement!.textContent).toContain(text)
  expect(prose()?.getAttribute('contenteditable') === 'true').toBe(false)
}

// (First: an editor of an app that was killed without a connection holds its page's lock here for good, as this process does not
// end, and the pages of all tests have the same ids.)
it('a text that was sent by itself after the return is there at the next start without a connection', async () => {
  const id = await written({ title: '起的名', body: '一段', known: false })
  await writeOn(id, '，后来送出')
  await killed()
  const soon = [10, 20]
  Object.assign((await import('@/editor/draftSender')).pace, { back: soon, backForAll: soon, busy: soon, first: 20 })
  await returns()
  await until(() => !!onServer(id).draft?.body.includes('后来送出'), 'the text on the server', 1500)
  await until(() => kept(id).includes('"confirmed"'), 'that it was sent')
  // Neither the page nor a list is read again.
  await killed()
  await named(id, '起的名')
  await reads(id, '起的名', '一段，后来送出')
}, 60_000)

it('a page the server has as a draft is in the list with its title, and is read with its text', async () => {
  const id = await written({ title: '刚写的标题', body: '刚写的一段', known: false })
  await killed()
  await named(id, '刚写的标题')
  once(id)
  await reads(id, '刚写的标题', '刚写的一段')
}, 60_000)

it('one with a title alone is read with the text it had', async () => {
  const id = w.fx.data.spaces[0].pages[0].id
  const body = onServer(id).body
  seenBefore()
  await start(`/s/${main()}/p/${id}`)
  await editorIsThere()
  const words = prose()!.textContent!.slice(0, 12)
  await nap(60)
  const { type } = await import('@/testing/harness')
  await type(title()!, '新的标题')
  await until(() => !!w.fx.data.spaces[0].drafts[id], 'the draft')
  w.disk = storageOnDisk()
  await end()
  cut()
  await start(`/s/${main()}/p/${id}`)
  await until(() => row() !== null, 'the page to read')
  expect(body).not.toBe('')
  expect(row()!.textContent).toContain('新的标题')
  expect(row()!.textContent).toContain(words)
}, 60_000)

it('one the server has nothing of yet is in the list with its title, and goes on', async () => {
  const id = await written({ title: '起的名', body: '一段', known: false })
  await writeOn(id, '，没有送出')
  await killed()
  await named(id, '起的名')
  await click(link(id))
  await editorIsThere()
  expect(prose()!.textContent).toBe('一段，没有送出')
  expect(prose()!.getAttribute('contenteditable')).toBe('true')
}, 60_000)

it('one that was left, before any list was read again', async () => {
  const id = await written({ title: '离开的标题', body: '离开的一段', known: false })
  // No list is read any more; the saves go through.
  w.net.fault(/\/pages\?/, { kind: 'reset' })
  await act(async () => window.history.back())
  await until(() => onServer(id).meta.title === '离开的标题' && kept(id).includes('"confirmed":"file:'), 'the file')
  await killed()
  await named(id, '离开的标题')
  once(id)
  await reads(id, '离开的标题', '离开的一段')
}, 60_000)

it('one made here that no list has yet', async () => {
  seenBefore()
  await start()
  await homeIsThere()
  w.disk = storageOnDisk()
  const page = (await act(async () =>
    (await mine()).createPage({ folder: '', meta: { title: '新做的' }, body: '里面的字\n' }),
  ))!
  await killed()
  await named(page.id, '新做的')
  once(page.id)
}, 60_000)

it('what the server gave later stands, also where an older text of the page is here', async () => {
  const id = await written({ title: '旧的标题', body: '旧的一段', known: false })
  await end()
  // Written on elsewhere: the draft went into the file, and another text after it.
  const { rev, meta } = onServer(id)
  w.fx.on(main())('DELETE', `/pages/${id}/draft`)
  w.fx.on(main())('PUT', `/pages/${id}`, { baseRev: rev, meta: { ...meta, title: '别处的标题' }, body: '别处的一段\n' })
  await start()
  await named(id, '别处的标题')
  await click(link(id))
  await until(() => !!prose()?.textContent?.includes('别处的一段'), 'the page')
  await nap(100)
  await end()
  cut()
  await start()
  await named(id, '别处的标题')
  await reads(id, '别处的标题', '别处的一段')
}, 60_000)

it('all of it is the server’s after the return', async () => {
  const id = await written({ title: '起的名', body: '一段', known: false })
  await writeOn(id, '，没有送出')
  await killed()
  await click(link(id))
  await editorIsThere()
  await writeOn(id, '，又写')
  await returns()
  await until(() => (onServer(id).draft ?? onServer(id)).body.includes('一段，没有送出，又写'), 'the server', 1500)
}, 60_000)

it('nothing is kept of a page that was left where the organization allows no offline copies', async () => {
  const id = await written({ title: '不留的', body: '一段', known: false })
  const { activeTenantClient } = await import('@/lib/tenantClient')
  const qc = activeTenantClient()!
  const key = ['settings', 'features', w.fx.data.auth.signedIn!]
  const said = qc.getQueryData<{ features: Record<string, boolean> }>(key)!
  await act(
    async () => void qc.setQueryData(key, { ...said, features: { ...said.features, 'features.offline': false } }),
  )
  await act(async () => window.history.back())
  await until(() => onServer(id).meta.title === '不留的' && !onServer(id).draft, 'the file')
  await nap(300)
  expect(kept(id)).toBe('')
}, 60_000)

it('of the pages left there, the last twenty are kept', async () => {
  seenBefore()
  await start()
  await homeIsThere()
  const ids: string[] = []
  for (let n = 0; n < 22; n++) {
    const make = { folder: '', meta: { title: `第 ${n} 页` }, body: '字\n' }
    ids.push((await act(async () => (await mine()).createPage(make))).id)
    await nap(2)
  }
  expect(ids.filter((id) => kept(id) === '')).toEqual(ids.slice(0, 2))
}, 60_000)
