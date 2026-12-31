// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { act } from 'react'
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

// In a space that is kept on the device: a title that was written over another draft than the one of the last answer kept
// here is never put over the text of that answer (docs/design/apps.md §9.5).

setUpWrittenApp()

const at = (id: string) => `/s/${main()}/p/${id}`
const server = (m: string, p: string, b?: unknown) => w.fx.on(main())(m, p, b)
const canWrite = () => prose()?.getAttribute('contenteditable') === 'true'
const pageKept = (id: string) => [...w.shelf.rows.values()].some((r) => r.kind === 'page' && r.key.includes(id))
const asks = () =>
  [t.conflict.title, t.conflict.draftTitle, t.conflict.olderTitle].find((x) => document.body.textContent!.includes(x))

// The draft of another device is taken, and then the title is written.
async function titleOverTheOther(send: boolean) {
  seenBefore()
  const { id } = server('POST', '/pages', { folder: '', meta: { title: 'T' }, body: 'first\n\nsecond\n' }).body as Page
  w.engine.keep(main())
  await start(at(id))
  await editorIsThere()
  await until(() => pageKept(id), 'the page kept')
  w.disk = storageOnDisk()
  await nap(60)
  const { rev, meta } = onServer(id)
  const other = { baseRev: rev, meta, body: 'LONG TEXT OF THE OTHER DEVICE\n', prev: '', mark: 'zzzzzzzz-3' }
  expect(server('PUT', `/pages/${id}/draft`, other).status).toBe(200)
  await writeOn(id, ' mine')
  await until(() => asks() === t.conflict.draftTitle, 'the question', 1500)
  await click([...document.querySelectorAll('button')].find((b) => b.textContent!.includes(t.conflict.draftUseTheirs))!)
  await until(() => !!prose()!.textContent?.includes('OTHER DEVICE'), 'the other draft')
  await nap(100)
  if (!send) cut()
  await type(title()!, 'New title')
  if (send)
    await until(() => onServer(id).draft?.meta.title === 'New title' && kept(id).includes('"confirmed"'), 'sent')
  else await until(() => kept(id).includes('New title'), 'the title here')
  cut()
  await end(true)
  return id
}

it.each([true, false])(
  'the text of the other draft is there to go on from, the title sent: %s',
  async (send) => {
    const id = await titleOverTheOther(send)
    await start(at(id))
    await until(canWrite, 'the page to write on')
    await writeOn(id, ' more')
    await returns()
    await until(() => !!asks() || !!onServer(id).draft?.body.includes('more'), 'the server', 1500)
    expect(asks() || onServer(id).draft!.body).toContain('OTHER DEVICE')
    await act(async () => {})
  },
  90_000,
)
