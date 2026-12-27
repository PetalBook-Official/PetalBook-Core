// @vitest-environment jsdom
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { to } from '@/i18n/onboard'
import { click, type } from '@/testing/harness'
import { storageOnDisk } from '@/testing/memoryChanges'
import {
  cut,
  editorIsThere,
  end,
  fetched,
  homeIsThere,
  kept,
  leave,
  link,
  listedPage,
  main,
  onDevice,
  onServer,
  prose,
  returns,
  start,
  title,
  told,
  until,
  setUpWrittenApp,
  w,
  writeOn,
  written,
} from '@/testing/writtenApp'

// What was just written online in a kept space is there when the app is ended and started without a connection, also when
// the system killed it before its storage was on the disk, and the engine has the page as it was made, or not at all
// (docs/design/milestones/server-spaces-offline.md §4.3; docs/design/apps.md §9.5).

setUpWrittenApp()

const tour = () => document.querySelector<HTMLElement>('[data-slot="tour"]')
const pageAt = (id: string) => `/s/${main()}/p/${id}`
async function killed(path?: string) {
  await end(true)
  cut()
  await start(path)
}
const named = (id: string, name: string) => until(() => !!link(id)?.textContent?.includes(name), `${name} in the list`)
const writable = () => prose()!.getAttribute('contenteditable') === 'true'
// It goes on from its text, and all of it is the server's after the return.
async function goesOn(id: string, text: string) {
  await editorIsThere()
  expect(prose()!.textContent).toBe(text)
  expect(writable()).toBe(true)
  await writeOn(id, '，又写')
  await returns()
  await until(() => (onServer(id).draft ?? onServer(id)).body.includes(`${text}，又写`), 'the text on the server', 1500)
}
// Somebody else's change of the page, which the device has.
function changedElsewhere(id: string, name: string, body: string) {
  const page = onServer(id)
  w.fx.on(main())('PUT', `/pages/${id}`, { baseRev: page.rev, meta: { ...page.meta, title: name }, body: `${body}\n` })
  fetched()
}

describe('a page just written online, after the app was killed and without a connection', () => {
  it.each([
    ['the engine has it as it was made', true],
    ['the engine does not have it', false],
  ])(
    'is in the lists with its title, and opens with its text to go on: %s',
    async (_, known) => {
      const id = await written({ title: '刚写的标题', body: '刚写的一段', known })
      await killed()
      await named(id, '刚写的标题')
      expect(document.querySelectorAll(`main a[href$="/p/${id}"]`)).toHaveLength(1)
      await click(link(id))
      await editorIsThere()
      expect(title()!.value).toBe('刚写的标题')
      await goesOn(id, '刚写的一段')
      expect(w.fx.data.spaces[0].pages.filter((p) => p.id.startsWith(id))).toHaveLength(1)
    },
    60_000,
  )

  it('with a title alone, it opens on the text it was read with', async () => {
    const id = await written({ title: '只有标题', known: true })
    await killed(pageAt(id))
    await editorIsThere()
    expect(title()!.value).toBe('只有标题')
    expect(writable()).toBe(true)
  }, 60_000)

  it('without a title, the first words of its text name it', async () => {
    const id = await written({ body: '没有标题的一段', known: true })
    await killed()
    await named(id, '没有标题的一段')
  }, 60_000)

  it('what the device has fetched since from others is not covered by the older text', async () => {
    const id = await written({ title: '旧的标题', body: '旧的', known: true })
    await end(true)
    delete w.fx.data.spaces[0].drafts[id]
    changedElsewhere(id, '别处的标题', '别处的')
    cut()
    await start()
    await named(id, '别处的标题')
    expect((await listedPage(id)).map((x) => x.label)).toEqual(['别处的标题'])
    expect(link(id)!.textContent).not.toContain('旧的标题')
  }, 60_000)
})

describe('a page that was left, which the device fetches some seconds later', () => {
  it('is there with its text when the app is killed in between', async () => {
    const id = await written({ title: '离开的标题', body: '离开的一段', known: true, left: true })
    expect(onDevice(id)!.meta.title).toBeUndefined()
    await killed()
    await named(id, '离开的标题')
    await click(link(id))
    await goesOn(id, '离开的一段')
  }, 60_000)

  it('is the device’s once it has it, and nothing is kept of it here', async () => {
    const id = await written({ title: '标题', body: '正文', known: true })
    // Of drafts the engine is told nothing.
    expect(told()).toBe(0)
    await act(async () => window.history.back())
    await until(() => told() > 0 && kept(id) === '', 'nothing kept')
    expect(onDevice(id)!.meta.title).toBe('标题')
  }, 60_000)

  it('a newer file of somebody else that the device has is what opens, to be edited', async () => {
    const id = await written({ title: '我的标题', body: '我的一段', known: true, left: true })
    changedElsewhere(id, '别处的标题', '别处的一段')
    // By its address, so nothing else has looked at the copy before.
    await killed(pageAt(id))
    await until(() => prose()?.textContent === '别处的一段', 'the newer text')
    expect(writable()).toBe(true)
  }, 60_000)

  it('the file before the last save, fetched just after it, does not cover it', async () => {
    const id = await written({ title: '第一', body: '第一段', known: true, left: true })
    w.engine.keep(main())
    await click(link(id))
    await editorIsThere()
    await type(title()!, '第二')
    await leave(id, '第二')
    w.engine.says(main(), { copy: { synced: Date.now() } })
    await killed()
    await named(id, '第二')
    expect(onDevice(id)!.meta.title).toBe('第一')
    expect((await listedPage(id)).map((x) => x.label)).toEqual(['第二'])
  }, 60_000)

  it('a new page the server has not committed when the device asks is not taken for deleted', async () => {
    const id = await written({ title: '新的', body: '新的一段', known: false, here: true })
    w.engine.says(main(), { copy: { synced: Date.now() + 5 } })
    await killed()
    await named(id, '新的')
  }, 60_000)
})

describe('the introduction', () => {
  it('that was skipped does not come back when the app is killed and started without a connection', async () => {
    w.disk = storageOnDisk()
    await start()
    await until(() => tour() !== null, 'the introduction')
    w.disk.written()
    await click([...tour()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === to.tour.skip))
    await until(() => tour() === null, 'closed')
    await killed()
    await homeIsThere()
    expect(tour()).toBeNull()
  }, 60_000)

  // Within half a minute of a sign-out the shell takes away once more what the page has stored, as the first time may not be on
  // the disk: all but the word of who has signed in since.
  it('that was skipped does not come back where the shell empties the storage again', async () => {
    await start()
    await until(() => tour() !== null, 'the introduction')
    await click([...tour()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === to.tour.skip))
    await until(() => tour() === null, 'closed')
    await end()
    for (const key of Object.keys({ ...localStorage })) if (key !== 'pb.signedIn') localStorage.removeItem(key)
    cut()
    await start()
    await homeIsThere()
    expect(tour()).toBeNull()
  }, 60_000)
})
