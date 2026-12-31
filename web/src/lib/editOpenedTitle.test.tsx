// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import type { Page } from '@/api/types'
import { t } from '@/i18n'
import { storageOnDisk } from '@/testing/memoryChanges'
import { click, type } from '@/testing/harness'
import {
  cut,
  draftKey,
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

// In an app, in a space that is not kept: a title that was written over a draft other than that of the kept answer. The text
// it stands over is stored with it; without that the page is only read, and the person is asked after the return
// (docs/design/apps.md §9.5).

setUpWrittenApp(false)
vi.setConfig({ testTimeout: 90_000 })
const server = (m: string, p: string, b?: unknown) => w.fx.on(main())(m, p, b)
const at = (id: string) => `/s/${main()}/p/${id}`
const text = () => document.body.textContent!
const canWrite = () => prose()?.getAttribute('contenteditable') === 'true'
const pageKept = (id: string) => [...w.shelf.rows.values()].some((r) => r.kind === 'page' && r.key.includes(id))
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent!.includes(label))
const asks = () => [t.conflict.title, t.conflict.draftTitle, t.conflict.olderTitle].find((x) => text().includes(x))

async function online(before?: (id: string) => void) {
  seenBefore()
  const { id } = server('POST', '/pages', { folder: '', meta: { title: 'T' }, body: 'first\n\nsecond\n' }).body as Page
  before?.(id)
  await start(at(id))
  await editorIsThere()
  await until(() => pageKept(id), 'the page kept')
  w.disk = storageOnDisk()
  await nap(60)
  return id
}
const store = (id: string, body: string, prev = '') => {
  const { rev, meta } = onServer(id)
  const r = server('PUT', `/pages/${id}/draft`, { baseRev: rev, meta, body, prev, mark: 'zzzzzzzz-3' })
  expect(r.status).toBe(200)
}
async function takesTheOther(id: string) {
  store(id, 'LONG TEXT OF THE OTHER DEVICE\n')
  await writeOn(id, ' mine')
  await until(() => asks() === t.conflict.draftTitle, 'the question', 1500)
  await click(button(t.conflict.draftUseTheirs)!)
  await until(() => !!prose()!.textContent?.includes('OTHER DEVICE'), 'the other draft')
  await nap(100)
}
/** Killed, and started without a connection: with what the title was written over, or with a copy that does not say it. */
async function killed(id: string, says: boolean) {
  cut()
  await end(true)
  if (!says) {
    const key = draftKey(id)
    const without = (raw: string) => JSON.stringify({ ...(JSON.parse(raw) as object), under: undefined })
    const disk = localStorage.getItem(key)
    if (disk) localStorage.setItem(key, without(disk))
    for (const c of w.changes.rows.values()) if (c.key === key && c.value) c.value = without(c.value)
  }
  await start(at(id))
}
const under = (id: string) => (JSON.parse(kept(id)) as { under?: string }).under

/** The page is written on where it opens, and the server is back: what the title stood over is there, or it is asked. */
async function goesOn(id: string, says: boolean, body: string, wrong: string) {
  if (says) {
    await until(canWrite, 'the page to write on')
    expect(prose()!.textContent).toContain(body)
    await writeOn(id, ' more')
  } else {
    await until(() => document.querySelector('[data-slot="kept-page"]') !== null, 'the page to read')
    await nap(300)
    expect(canWrite()).toBe(false)
    expect(kept(id)).toContain('New title')
  }
  await returns()
  await until(canWrite, 'the editor')
  if (says) await until(() => !!asks() || !!onServer(id).draft?.body.includes('more'), 'the server', 1500)
  else await until(() => !!asks() || onServer(id).draft?.meta.title === 'New title', 'the title', 1500)
  if (!asks()) {
    expect(onServer(id).draft!.body).toContain(body)
    expect(onServer(id).draft!.body).not.toContain(wrong)
    expect(onServer(id).draft!.meta.title).toBe('New title')
  }
  expect(prose()!.textContent).toContain(body)
  expect(title()!.value).toBe('New title')
}

describe.each([true, false])('the copy says what it was written over: %s', (says) => {
  it('another draft was taken, then the title written and sent', async () => {
    const id = await online()
    await takesTheOther(id)
    await type(title()!, 'New title')
    await until(() => onServer(id).draft?.meta.title === 'New title' && kept(id).includes('"confirmed"'), 'sent')
    expect(under(id)).toContain('OTHER DEVICE')
    await killed(id, says)
    await goesOn(id, says, 'OTHER DEVICE', 'second')
  })

  it('the same where the title was not sent', async () => {
    const id = await online()
    await takesTheOther(id)
    cut()
    await type(title()!, 'New title')
    await until(() => kept(id).includes('New title'), 'here')
    await killed(id, says)
    await goesOn(id, says, 'OTHER DEVICE', 'second')
  })

  it('a draft was discarded on another device, then the title written here', async () => {
    const id = await online((id) => store(id, 'DISCARDED\n'))
    expect(prose()!.textContent).toBe('DISCARDED')
    const { draft, rev } = onServer(id)
    server('DELETE', `/pages/${id}/draft`, { version: draft!.version, rev })
    expect(onServer(id).draft).toBeUndefined()
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    await until(() => prose()!.textContent === 'firstsecond', 'the file shown')
    await nap(100)
    await type(title()!, 'New title')
    await until(() => onServer(id).draft?.meta.title === 'New title' && kept(id).includes('"confirmed"'), 'sent')
    await killed(id, says)
    await goesOn(id, says, 'second', 'DISCARDED')
  })
})

it('where the kept answer has the very draft, no more is needed', async () => {
  const id = await online((id) => store(id, 'MY DRAFT\n'))
  cut()
  await type(title()!, 'New title')
  await until(() => kept(id).includes('New title'), 'here')
  await killed(id, false)
  await until(canWrite, 'the page to write on')
  expect(prose()!.textContent).toBe('MY DRAFT')
})
