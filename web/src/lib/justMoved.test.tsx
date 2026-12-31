// @vitest-environment jsdom
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import {
  cut,
  draftKey,
  editorIsThere,
  end,
  fetched,
  homeIsThere,
  kept,
  link,
  listedPage,
  main,
  mine,
  prose,
  start,
  until,
  setUpWrittenApp,
  w,
  written,
} from '@/testing/writtenApp'
import { click } from '@/testing/harness'

// A page is deleted or moved right after something was written in it, and the app is killed before the device has fetched
// that: without a connection no deleted page is in a list or opens, and a moved one is once there, in its new place
// (docs/design/milestones/server-spaces-offline.md §4.3).

setUpWrittenApp()

const TEXT = '甲的正文'
const pageAt = (id: string) => `/s/${main()}/p/${id}`
// `online`: the server does it. Otherwise the device, without a connection.
const ways = [
  ['online', true, true],
  ['online, a page new to the device', true, false],
  ['offline', false, true],
] as const
async function begin(online = true, known = true, here = !known) {
  const id = await written({ title: '甲页', body: TEXT, known, folder: '旧处', here, left: true })
  if (online) return id
  fetched()
  await until(() => kept(id) === '', 'the page on the device')
  cut()
  const { connection } = await import('@/api/exchange')
  await act(async () => void (await connection.sure()))
  const sides = await import('./deviceSides')
  await until(() => sides.isHere(main()), 'with the device')
  return id
}
async function again(path?: string) {
  await end(true)
  cut()
  await start(path)
}
// By its address there is nothing, and from there the list has no such page.
async function isGone(id: string) {
  await again(pageAt(id))
  await until(() => !!prose() || document.querySelector('main')!.textContent.includes('找不到此页面'), 'an answer')
  expect(document.querySelector('main')!.textContent).not.toContain(TEXT)
  expect(prose()).toBeNull()
  await click([...document.querySelectorAll('a')].find((a) => a.getAttribute('href') === `/s/${main()}/`))
  await homeIsThere()
  // (The list as it was last seen is there first, until the device has answered.)
  await until(() => link(id) === null, 'the list without it')
  expect(await listedPage(id)).toEqual([])
}
async function isMoved(id: string) {
  await again()
  await until(() => !!link(id)?.textContent?.includes('甲页'), 'the page in the list')
  expect((await listedPage(id)).map((x) => x.folder)).toEqual(['新处'])
  expect(await listedPage(id, '旧处')).toEqual([])
  expect(await listedPage(id, '新处')).toHaveLength(1)
}
const does = (work: (space: Awaited<ReturnType<typeof mine>>) => Promise<unknown>) =>
  act(async () => void (await work(await mine())))
// As if the server had never had the text.
async function neverSent(id: string) {
  const { confirmed: _confirmed, ...unsent } = JSON.parse(kept(id)) as Record<string, unknown>
  void _confirmed
  ;(await import('./lastingStorage')).lastingStorage()!.setItem(draftKey(id), JSON.stringify(unsent))
}
function deletedElsewhere(id: string) {
  fetched()
  w.fx.on(main())('DELETE', `/pages/${id}`)
  w.engine.keep(main())
  w.engine.says(main(), { copy: { synced: Date.now() + 10 } })
}

describe('right after something was written in a page', () => {
  it.each(ways)(
    'several are deleted, %s',
    async (_, online, known) => {
      const id = await begin(online, known)
      await does((space) => space.batchPages({ op: 'delete', ids: [id] }))
      await isGone(id)
    },
    60_000,
  )

  it.each(ways)(
    'its folder is deleted, %s',
    async (_, online, known) => {
      const id = await begin(online, known)
      await does((space) => space.deleteFolder('旧处', true))
      await isGone(id)
    },
    60_000,
  )

  it.each(ways)(
    'its folder is moved, %s',
    async (_, online, known) => {
      const id = await begin(online, known)
      await does((space) => space.moveFolder('旧处', '新处'))
      await isMoved(id)
    },
    60_000,
  )

  it.each(ways)(
    'several are moved, %s',
    async (_, online, known) => {
      const id = await begin(online, known)
      await does((space) => space.batchPages({ op: 'move', ids: [id], folder: '新处' }))
      await isMoved(id)
    },
    60_000,
  )

  it('it is deleted alone, made on another device and new to this one', async () => {
    const id = await begin(true, false, false)
    await does((space) => space.deletePage(id))
    await isGone(id)
  }, 60_000)

  it('it is deleted, and a text the server does not have is no page of the list, and stays', async () => {
    const id = await begin()
    await neverSent(id)
    await does((space) => space.batchPages({ op: 'delete', ids: [id] }))
    await again()
    await homeIsThere()
    await until(() => link(id) === null, 'the list without it')
    expect(await listedPage(id)).toEqual([])
    expect(kept(id)).toContain(TEXT)
  }, 60_000)

  it('it is deleted on another device, and goes with the text the server had', async () => {
    const id = await begin()
    deletedElsewhere(id)
    await isGone(id)
  }, 60_000)

  it('it is deleted on another device, and a text the server does not have stays to be reached', async () => {
    const id = await begin()
    await neverSent(id)
    deletedElsewhere(id)
    await again(pageAt(id))
    await editorIsThere()
    expect(prose()!.textContent).toBe(TEXT)
    expect(await listedPage(id)).toEqual([])
  }, 60_000)
})
