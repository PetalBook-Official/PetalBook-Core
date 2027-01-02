// @vitest-environment jsdom
import { act } from 'react'
import { expect, it } from 'vitest'
import type { Page } from '@/api/types'
import { storageOnDisk } from './memoryChanges'
import {
  cut,
  editorIsThere,
  end,
  main,
  nap,
  onServer,
  prose,
  seenBefore,
  setUpWrittenApp,
  start,
  until,
  w,
  writeOn,
} from './writtenApp'

// What a test leaves unsaved stays with it: the next one has the same person and the same ids of pages.

setUpWrittenApp(false)

const puts = () => w.net.writes().filter((r) => r.path.endsWith('/draft')).length
async function opened() {
  seenBefore()
  const make = { folder: '', meta: { title: '一页' }, body: '第一段\n' }
  const { id } = w.fx.on(main())('POST', '/pages', make).body as Page
  await start(`/s/${main()}/p/${id}`)
  await editorIsThere()
  return id
}
let first = ''

it('a test ends with a text that the server refused', async () => {
  first = await opened()
  await until(() => [...w.shelf.rows.values()].some((x) => x.kind === 'page' && x.key.includes(first)), 'the kept page')
  await nap(50)
  w.disk = storageOnDisk()
  await end(true)
  cut()
  await start(`/s/${main()}/p/${first}`)
  await editorIsThere()
  await until(() => prose()!.getAttribute('contenteditable') === 'true', 'a page to write on')
  await writeOn(first, '没有保存的')
  w.net.clear()
  const body = JSON.stringify({ error: { code: 'no_permission' } })
  const headers = { 'Content-Type': 'application/json', 'PetalBook-API': '1' }
  w.net.fault(/\/draft$/, { kind: 'answer', status: 403, body, headers })
  w.offline = false
  await act(async () => void window.dispatchEvent(new Event('online')))
  await until(() => puts() > 0, 'the refusal', 1500)
  await nap(50)
}, 60_000)

it('and the next one is not given it', async () => {
  const id = await opened()
  expect(id).toBe(first)
  // (Longer than the device is waited for before a read.)
  await nap(2_200)
  expect(puts()).toBe(0)
  expect(onServer(id).draft ?? null).toBeNull()
  expect(onServer(id).body).toBe('第一段\n')
}, 60_000)
