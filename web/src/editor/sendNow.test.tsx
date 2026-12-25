// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { sharedSpace, type SpaceData } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import type { FixtureServer } from '@/api/fixtures/server'
import type { Page } from '@/api/types'
import { captureKey, loadCapture, saveCapture, savingNote } from '@/lib/capture'
import { adoptCurrentPersonId } from '@/lib/currentPerson'
import { badWire } from '@/testing/badWire'
import { installDomShims, mount, type FxMounted } from '@/testing/harness'
import { patience, sendNow } from './draftSender'
import { draftRef, loadDraft, saveDraft, type DraftContent } from './draftStore'
import { alone, beat, hold, pageOf } from './pageLock'
import { unsentOf } from './unsentOf'

// "Send first" at signing out: the drafts and the quick note go up once, and what does not go says why.

type Call = (method: string, path: string, body?: unknown) => { status: number; body: Page }
let m: FxMounted | undefined
let me = ''
let space: SpaceData
let on: Call
let net: ReturnType<typeof badWire>
let fx: FixtureServer
const real = { ...patience }

beforeAll(installDomShims)
beforeEach(async () => {
  localStorage.clear()
  beat.settle = 2
  Object.assign(patience, { sender: 150, page: 100, editor: 100, step: 10 })
  m = await mount(<p />, { signIn: true, fixtures: { mode: 'accounts' } })
  fx = m.fx
  me = fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id
  adoptCurrentPersonId(me)
  space = sharedSpace(fx.data, 'owner')
  on = fx.on(space.info.id) as Call
  net = badWire(globalThis.fetch)
  globalThis.fetch = net.wire
})
afterEach(async () => {
  await m?.unmount()
  adoptCurrentPersonId(null)
  Object.assign(patience, real)
})

const newPage = () => on('POST', '/pages', { folder: '', meta: { title: '页' }, body: '原文\n' }).body
function keep(page: Page, text: string, over: Partial<DraftContent> = {}) {
  const ref = draftRef(me, space.info.id, page.id)
  saveDraft(ref, {
    baseRev: page.rev,
    fields: { title: '页', subtitle: '', source: [], tags: [] },
    bodyText: `${text}\n`,
    savedAt: Date.now(),
    token: `t-${text}`,
    mark: 'aaaaaaaa-5',
    ...over,
  })
  return ref
}
const theirs = (page: Page) => on('PUT', `/pages/${page.id}`, { ...page, baseRev: page.rev, body: '别人\n' })
const go = async (o: Partial<Parameters<typeof sendNow>[2]> = {}) => {
  const left = await sendNow(me, unsentOf(me), { onSent: () => undefined, onNote: () => undefined, ...o })
  return [...left.values()]
}
const key = () => captureKey(me, space.info.id)
const made = () => net.writes().filter((r) => r.method === 'POST' && r.path.endsWith('/pages'))
const notes = (text: string) => Object.values(space.pages).filter((p) => p.body === text).length

describe('sending at once', () => {
  it('sends the drafts and the quick note once, the note into the inbox', async () => {
    const refs = [keep(newPage(), '一'), keep(newPage(), '二')]
    saveCapture(key(), '买牛奶  \n')
    const progress: string[] = []
    expect(await go({ onProgress: (i, n) => progress.push(`${i}/${n}`) })).toEqual([])
    expect(progress).toEqual(['1/3', '2/3', '3/3'])
    expect(refs.map((r) => loadDraft(r))).toEqual([null, null])
    expect(net.writes().filter((r) => r.method === 'PUT')).toHaveLength(2)
    expect(made()).toHaveLength(1)
    expect(JSON.parse(made()[0].body!)).toMatchObject({ folder: space.info.inbox, body: '买牛奶\n' })
    expect(loadCapture(key())).toBe('')
    expect(unsentOf(me)).toEqual([])
  })

  it('makes one page of a note whose answer was lost, also when it is sent again', async () => {
    saveCapture(key(), '一次')
    net.fault(/\/pages$/, { kind: 'reset', deliver: true }, { method: 'POST' })
    expect(await go()).toEqual(['answer'])
    expect(loadCapture(key())).toBe('一次')
    net.clear()
    expect(await go()).toEqual([])
    expect(notes('一次\n')).toBe(1)
    expect(new Set(made().map((r) => r.id)).size).toBe(1)
  }, 20_000)

  it('does not send a note that a field is saving, nor one that another window sends', async () => {
    saveCapture(key(), '在存')
    let done!: () => void
    const saved = savingNote(key(), () => new Promise<void>((r) => (done = r)))
    expect(await go()).toEqual(['elsewhere'])
    done()
    await saved
    await alone(`note/${key()}`, async () => expect(await go()).toEqual(['elsewhere']))
    expect(made()).toEqual([])
    expect(loadCapture(key())).toBe('在存')
  })

  it('leaves what is to be decided, and says why, and goes on with the others', async () => {
    const [changed, open, deleted, fine] = [newPage(), newPage(), newPage(), newPage()]
    const refs = [keep(changed, '甲'), keep(open, '乙'), keep(deleted, '丙'), keep(fine, '丁')]
    theirs(changed)
    on('DELETE', `/pages/${deleted.id}`)
    const release = hold(pageOf(refs[1]))
    expect(await go()).toEqual(['conflict', 'elsewhere', 'gone'])
    release()
    expect(refs.map((r) => loadDraft(r) !== null)).toEqual([true, true, true, false])
  })

  it('leaves the texts of a space that may only be read, and notes that have no place', async () => {
    keep(newPage(), '甲')
    saveCapture(key(), '记')
    space.info.permissions = ['read']
    expect((await go()).sort()).toEqual(['place', 'right'])
    expect(net.writes()).toEqual([])
  })

  it('ends with the first failure of the server: the others would fail as well', async () => {
    keep(newPage(), '甲')
    keep(newPage(), '乙')
    net.fault(/\/draft$/, { kind: 'answer', status: 500, body: '{"error":"internal"}' }, { method: 'PUT' })
    expect(await go()).toEqual(['answer', 'answer'])
    expect(new Set(net.writes().map((r) => r.path)).size).toBe(1)
    expect(unsentOf(me)).toHaveLength(2)
  }, 20_000)

  it('ends after the text on its way when it is stopped', async () => {
    for (const text of ['甲', '乙', '丙']) keep(newPage(), text)
    const stop = new AbortController()
    expect(await go({ signal: stop.signal, onProgress: (i) => i === 2 && stop.abort() })).toEqual([])
    expect(unsentOf(me)).toHaveLength(1)
  })

  it('sends nothing for somebody else', async () => {
    keep(newPage(), '甲')
    const texts = unsentOf(me)
    adoptCurrentPersonId('SOMEBODY')
    const left = await sendNow(me, texts, { onSent: () => undefined, onNote: () => undefined })
    expect([...left.values()]).toEqual(['answer'])
    expect(net.writes()).toEqual([])
    adoptCurrentPersonId(me)
  })
})
