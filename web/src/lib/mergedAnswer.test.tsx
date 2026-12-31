// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { act } from 'react'
import type { Page } from '@/api/types'
import { t } from '@/i18n'
import { storageOnDisk } from '@/testing/memoryChanges'
import { type } from '@/testing/harness'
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

// The server answers a text that was sent with one it merged with what others wrote. What is written while that answer is
// on its way takes nothing of theirs away. (Its merging itself: editor/mergeWorld.test.ts.)
setUpWrittenApp()
vi.setConfig({ testTimeout: 60_000 })
const at = (id: string) => `/s/${main()}/p/${id}`
const server = (m: string, p: string, b?: unknown) => w.fx.on(main())(m, p, b)
const canWrite = () => prose()?.getAttribute('contenteditable') === 'true'
const pageKept = (id: string) => [...w.shelf.rows.values()].some((r) => r.kind === 'page' && r.key.includes(id))
const asks = () =>
  [t.conflict.title, t.conflict.draftTitle, t.conflict.olderTitle].find((x) => document.body.textContent!.includes(x))
async function kill() {
  Object.keys({ ...localStorage })
    .filter((k) => k.startsWith('pb.lock.'))
    .forEach((k) => localStorage.removeItem(k))
  w.disk = storageOnDisk()
  cut()
  await end(true)
}
for (const wrote of ['body', 'title'] as const)
  for (const then of ['title', 'body', 'killed'] as const)
    it(`the server has a ${wrote} merged; while it answers: ${then}`, async () => {
      seenBefore()
      const { id } = server('POST', '/pages', { folder: '', meta: { title: 'T' }, body: 'first\n\nsecond\n' })
        .body as Page
      w.engine.keep(main())
      await start(at(id))
      await editorIsThere()
      await until(() => pageKept(id), 'the page kept')
      await nap(60)
      if (wrote === 'body') await writeOn(id, ' mine')
      else await type(title()!, 'Mine')
      await until(() => kept(id).includes('"confirmed"'), 'sent')
      const old = onServer(id).rev
      await kill()
      await start(at(id))
      await until(canWrite, 'the page to write on')
      const { drafts } = w.fx.data.spaces[0]
      const { rev, meta } = onServer(id)
      const mine = drafts[id]
      expect(server('PUT', `/pages/${id}`, { baseRev: rev, meta, body: 'OTHERS first\n\nsecond\n' }).status).toBe(200)
      const second = wrote === 'body' ? 'second mine' : 'second'
      drafts[id] = { ...mine, baseRev: onServer(id).rev, body: `OTHERS first\n\n${second}\n`, merged: true as const }
      // The answer is made, and is on its way until `go`.
      const wire = globalThis.fetch
      let go = () => {}
      const gate = new Promise<void>((r) => (go = r))
      let waiting = 0
      const puts: { baseRev: string; body: string }[] = []
      globalThis.fetch = (async (i: RequestInfo | URL, o?: RequestInit) => {
        const url = String(i instanceof Request ? i.url : i)
        const method = o?.method ?? 'GET'
        if (method === 'PUT' && url.includes(id)) puts.push(JSON.parse(String(o!.body)))
        const r = await wire(i as never, o)
        if (method === 'GET' && url.includes(`/pages/${id}`) && !url.includes('/versions') && r.ok) {
          waiting++
          await gate
        }
        return r
      }) as typeof fetch
      try {
        await returns()
        await until(() => waiting > 0, 'asked', 1500)
        if (then === 'title') await type(title()!, 'Typed')
        if (then === 'body') await writeOn(id, ' typed')
        await act(async () => go())
        if (then === 'killed') {
          await until(() => prose()!.textContent!.includes('OTHERS'), 'shown')
          await kill()
          await start(at(id))
          await until(canWrite, 'again')
          await writeOn(id, ' typed')
          await returns()
        }
        await until(() => !!asks() || puts.length > 0, 'something', 1500)
        await nap(200)
        // Asked, or sent: on what it was written on, or with theirs in it.
        const p = puts[0]
        expect({
          sound: !p || p.baseRev === old || p.body.includes('OTHERS'),
          others: onServer(id).body.includes('OTHERS'),
          mine: !p || wrote !== 'body' || p.body.includes('mine'),
          typed: !p || then === 'title' || p.body.includes('typed'),
        }).toEqual({ sound: true, others: true, mine: true, typed: true })
      } finally {
        globalThis.fetch = wire
      }
    })
