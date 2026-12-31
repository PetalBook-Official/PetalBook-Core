// What a page opens with after the browser was killed. A browser writes its storage to disk seconds late, so the copy
// it kept may be older than what the page last wrote, and older than the draft the server has. The real controller,
// restore plan and storage code run here against the fixture server; a killed browser is its storage put back as it
// was a moment earlier.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFixtureServer } from '@/api/fixtures/server'
import { sweepDrafts } from '@/api/fixtures/routes/drafts'
import { ApiError } from '@/api/client'
import type { Page, PageDraft } from '@/api/types'
import type { DocJSON } from '@/markdown'
import { planRestore, type RestorePlan } from './draftRestore'
import { draftStoreFor, loadDraft, type KeyValueStorage } from './draftStore'
import { SaveController, type ConflictInfo } from './saveController'

class MemStorage implements KeyValueStorage {
  data = new Map<string, string>()
  get length() {
    return this.data.size
  }
  key = (i: number) => [...this.data.keys()][i] ?? null
  getItem = (k: string) => this.data.get(k) ?? null
  setItem = (k: string, v: string) => void this.data.set(k, v)
  removeItem = (k: string) => void this.data.delete(k)
}

const REF = 'local/default/p'
const doc = (text: string): DocJSON => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
})
const toMd = (d: DocJSON) => (d.content?.[0]?.content?.[0]?.text ?? '') + '\n'
const same = (s: string) => s
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

function world() {
  const fx = createFixtureServer({ now: () => Date.now(), empty: true })
  const made = fx.handle('POST', '/api/spaces/default/pages', JSON.stringify({ meta: { title: 'T' }, body: 'file\n' }))
  const id = (made.body as Page).id
  const call = <T>(method: string, path: string, body?: unknown): T => {
    const r = fx.handle(
      method,
      `/api/spaces/default/pages/${id}${path}`,
      body === undefined ? undefined : JSON.stringify(body),
    )
    if (r.status < 300) return r.body as T
    const b = r.body as { error: string; message: string; current?: Page; draft?: PageDraft | null }
    throw new ApiError(r.status, b.error as never, b.message, b.current, undefined, b.draft)
  }
  const get = () => call<Page>('GET', '')
  return {
    fx,
    get,
    call,
    // The server's own commit of a draft that has been quiet.
    sweep: () => sweepDrafts(fx.data, Date.now() + 180_000, 120_000, 600_000),
    // An engine that was restarted: it no longer knows which drafts it committed.
    forgetCommits: () => fx.data.spaces.forEach((s) => (s.swept = {})),
    // A save made elsewhere, by something that knows nothing of drafts.
    save: (body: string) => {
      const p = get()
      call('PUT', '', { baseRev: p.rev, meta: p.meta, body })
    },
  }
}
type World = ReturnType<typeof world>

// One browser: what it stores, and the page open in it.
class Browser {
  storage = new MemStorage()
  text = ''
  plan!: RestorePlan
  asked: ConflictInfo[] = []
  controller!: SaveController
  offline = false
  // The server answers every write with a fault.
  faulty = false
  private readonly w: World
  constructor(w: World) {
    this.w = w
  }

  open() {
    const page = this.w.get()
    const local = loadDraft(REF, this.storage)
    const plan = planRestore(page, local, toMd, same)
    this.plan = plan
    this.asked = []
    this.text = (
      plan.kind === 'file' ? page.body : plan.content.doc ? toMd(plan.content.doc) : plan.content.markdown!
    ).trimEnd()
    const { draft, ...file } = page
    const online = <T>(f: () => T) =>
      this.offline ? Promise.reject(new ApiError(0, 'network', '')) : new Promise<T>((r) => r(f()))
    const write = <T>(f: () => T) => (this.faulty ? Promise.reject(new ApiError(500, 'internal', '')) : online(f))
    const fields = { title: 'T', subtitle: '', source: [], tags: [] }
    const c = new SaveController({
      page: file,
      draft,
      seed: plan.seed,
      draftToken: 'token' in plan ? plan.token : undefined,
      read: () => ({ ...fields, body: this.text + '\n' }),
      readDraft: () => ({ fields, bodyJson: doc(this.text) }),
      normalizeBody: same,
      drafts: draftStoreFor(REF, this.storage),
      api: {
        putDraft: (_id, input) => write(() => this.w.call('PUT', '/draft', input)),
        deleteDraft: (_id, v, rev) => online(() => this.w.call('DELETE', `/draft?version=${v}&rev=${rev}`)),
        commit: (_id, version) => online(() => this.w.call('POST', '/commit', { version })),
        getPage: () => online(() => this.w.get()),
      },
      onConflict: (info) => this.asked.push(info),
    })
    this.controller = c
    c.attach()
    if ('dropLocal' in plan && plan.dropLocal && local) draftStoreFor(REF, this.storage).clearIf(local.token)
    if (plan.kind === 'local') c.markDirty()
    if (plan.kind === 'conflict') c.enterConflict(plan.info, plan.unsaved)
    return this
  }
  type(text: string) {
    this.text = text
    this.controller.markDirty()
  }
  // Typed, and stored on the server after the pause.
  async store(text: string) {
    this.type(text)
    await wait(1500)
  }
  // Typed, and in this browser's storage only: what the disk holds when it is written at that moment.
  async keep(text: string) {
    this.type(text)
    await wait(800)
    return new Map(this.storage.data)
  }
  // Killed, and opened again with what the disk held.
  kill(disk: Map<string, string>) {
    this.controller.suspend()
    this.storage.data = new Map(disk)
    return this.open()
  }
  useTheirs() {
    this.controller.useTheirs((page) => (this.text = page.body.trimEnd()))
  }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('a text the server failed to take', () => {
  it('stays on the device through a reload, and goes to the server by itself once that works again', async () => {
    const w = world()
    const b = new Browser(w).open()
    b.faulty = true
    await b.store('typed while the server fails')
    await wait(20_000)
    expect(w.get().draft).toBeUndefined()
    // Loaded again, twice, with the server still failing.
    for (let i = 0; i < 2; i++) {
      b.kill(new Map(b.storage.data))
      expect(b.plan.kind).toBe('local')
      expect(b.text).toBe('typed while the server fails')
      await wait(20_000)
    }
    expect(loadDraft(REF, b.storage)?.confirmed).toBeUndefined()
    b.faulty = false
    await wait(60_000)
    expect(w.get().draft?.body).toBe('typed while the server fails\n')
    expect(b.controller.state).toBe('drafted')
    expect(b.asked).toEqual([])
  })
})

describe('after the browser was killed, a copy on disk older than the draft on the server', () => {
  it('is known to be older: the newest text is shown and nothing is asked', async () => {
    const w = world()
    const b = new Browser(w).open()
    await b.store('q1')
    const disk = await b.keep('q1 q2')
    await wait(1500)
    await b.store('q1 q2 q3')
    await b.store('q1 q2 q3 q4')
    b.kill(disk)
    expect(b.asked).toEqual([])
    expect(b.plan).toMatchObject({ kind: 'server', dropLocal: true })
    expect(b.text).toBe('q1 q2 q3 q4')
    // And typing goes on from there.
    await b.store('q1 q2 q3 q4 q5')
    expect(b.asked).toEqual([])
    expect(w.get().draft?.body).toBe('q1 q2 q3 q4 q5\n')
  })

  it('does not bring back text that was deleted on purpose since', async () => {
    const b = new Browser(world()).open()
    const disk = await b.keep('one two three')
    await wait(1500)
    await b.store('one')
    b.kill(disk)
    expect(b.asked).toEqual([])
    expect(b.text).toBe('one')
  })

  it('is older too when another device went on from that draft', async () => {
    const w = world()
    const b = new Browser(w).open()
    const disk = await b.keep('here')
    await b.store('here, more')
    const phone = new Browser(w).open()
    await phone.store('here, more, and the phone')
    b.kill(disk)
    expect(b.asked).toEqual([])
    expect(b.text).toBe('here, more, and the phone')
  })

  it('takes no part when the file moved on under the draft: the draft, not the copy, is weighed against the file', async () => {
    const w = world()
    const b = new Browser(w).open()
    const disk = await b.keep('old')
    await b.store('newest')
    w.save('someone else\n')
    b.kill(disk)
    expect(b.asked).toHaveLength(1)
    expect(b.asked[0]).toMatchObject({ kind: 'file', mine: { body: 'newest\n' }, theirs: { body: 'someone else\n' } })
    expect(b.asked[0].unsure).toBeUndefined()
    expect(b.text).toBe('newest')
  })

  it('is known to be older than the file when the server has committed the draft', async () => {
    const w = world()
    const b = new Browser(w).open()
    const disk = await b.keep('old')
    await b.store('newest')
    w.sweep()
    expect(w.get().draft).toBeUndefined()
    b.kill(disk)
    expect(b.asked).toEqual([])
    expect(b.plan).toMatchObject({ kind: 'file', dropLocal: true })
    expect(b.text).toBe('newest')
    await b.store('newest, and on')
    expect(b.asked).toEqual([])
  })

  it('is older across several visits, each opened on the text of the one before', async () => {
    const w = world()
    const b = new Browser(w).open()
    const disk = await b.keep('1')
    await b.store('1 2')
    for (const text of ['1 2 3', '1 2 3 4']) {
      b.controller.suspend()
      b.open()
      await b.store(text)
    }
    b.kill(disk)
    expect(b.asked).toEqual([])
    expect(b.text).toBe('1 2 3 4')
  })
})

describe('after the browser was killed, a copy on disk with text the server does not have', () => {
  it('is shown and stored when it was typed on top of the draft there', async () => {
    const w = world()
    const b = new Browser(w).open()
    await b.store('stored')
    b.kill(await b.keep('stored, and more'))
    expect(b.asked).toEqual([])
    expect(b.text).toBe('stored, and more')
    await wait(1500)
    expect(w.get().draft?.body).toBe('stored, and more\n')
  })

  it('is shown beside a draft another device went on with: each has text the other lacks', async () => {
    const w = world()
    const b = new Browser(w).open()
    await b.store('stored')
    const disk = await b.keep('stored, only here')
    b.controller.suspend()
    const phone = new Browser(w).open()
    await phone.store('stored, only there')
    b.kill(disk)
    expect(b.asked).toHaveLength(1)
    expect(b.asked[0]).toMatchObject({
      kind: 'draft',
      mine: { body: 'stored, only here\n' },
      theirs: { body: 'stored, only there\n' },
    })
  })

  it('is shown beside a draft that says nothing of where it came from', async () => {
    const w = world()
    const b = new Browser(w).open()
    const disk = await b.keep('mine')
    b.controller.suspend()
    const p = w.get()
    w.call('PUT', '/draft', { prev: '', baseRev: p.rev, meta: p.meta, body: 'unmarked\n' })
    b.kill(disk)
    expect(b.asked[0]).toMatchObject({ kind: 'draft', mine: { body: 'mine\n' }, theirs: { body: 'unmarked\n' } })
    expect(b.asked[0].fileMeta).toEqual(w.get().meta)
  })

  it('is shown beside a file that moved on, and nobody claims to know which is newer', async () => {
    const w = world()
    const b = new Browser(w).open()
    const disk = await b.keep('mine')
    b.controller.suspend()
    w.save('someone else\n')
    b.kill(disk)
    expect(b.asked).toHaveLength(1)
    expect(b.asked[0]).toMatchObject({ kind: 'file', unsure: true, mine: { body: 'mine\n' } })
    expect(b.asked[0].older).toBeUndefined()
  })

  it('that had been stored before is an older copy, when the server has forgotten that it committed it', async () => {
    const w = world()
    const b = new Browser(w).open()
    await b.store('first')
    const disk = await b.keep('first, second')
    await b.store('first, second, third')
    w.sweep()
    w.forgetCommits()
    b.kill(disk)
    expect(b.asked).toHaveLength(1)
    expect(b.asked[0].older).toBeDefined()
    expect(b.asked[0].unsure).toBeUndefined()
  })
})

describe('after the person has chosen, the copies from before the choice ask nothing more', () => {
  const twoSides = async () => {
    const w = world()
    const b = new Browser(w).open()
    await b.store('stored')
    const disk = await b.keep('stored, only here')
    b.controller.suspend()
    const phone = new Browser(w).open()
    const phoneDisk = await phone.keep('stored, only there')
    await phone.store('stored, only there')
    b.kill(disk)
    expect(b.asked).toHaveLength(1)
    return { w, b, disk, phone, phoneDisk }
  }

  it('their own text kept: neither the old copy here nor the one on the other device', async () => {
    const { b, disk, phone, phoneDisk } = await twoSides()
    await b.controller.keepMine()
    await wait(0)
    b.kill(disk)
    expect(b.asked).toEqual([])
    expect(b.text).toBe('stored, only here')
    phone.kill(phoneDisk)
    expect(phone.asked).toEqual([])
    expect(phone.text).toBe('stored, only here')
  })

  it('the other text taken and gone on with: the rejected copy stays rejected', async () => {
    const { b, disk } = await twoSides()
    b.useTheirs()
    await b.store('stored, only there, and on')
    b.kill(disk)
    expect(b.asked).toEqual([])
    expect(b.text).toBe('stored, only there, and on')
  })

  it('the other text taken, killed while the file is still to be weighed: the taken text is kept, not the rejected one', async () => {
    const w = world()
    const b = new Browser(w).open()
    const disk = await b.keep('laptop text')
    b.controller.suspend()
    w.save('file, second version\n')
    const phone = new Browser(w).open()
    await phone.store('phone text')
    b.kill(disk)
    expect(b.asked[0]).toMatchObject({ kind: 'draft', theirs: { body: 'phone text\n' } })
    b.useTheirs()
    expect(b.asked[1]).toMatchObject({ kind: 'file', mine: { body: 'phone text\n' } })
    // Killed with the second question open, and what the browser had stored by then is on disk.
    b.kill(b.storage.data)
    expect(b.text).toBe('phone text')
    expect(b.asked.map((q) => q.mine.body)).not.toContain('laptop text\n')
    await wait(2000)
    expect(w.get().draft?.body).toBe('phone text\n')
  })
})

describe('the mark of a store', () => {
  it('is on every store, and its count never goes down in one editor', async () => {
    const w = world()
    const b = new Browser(w).open()
    const counts: number[] = []
    const note = () => {
      const [own] = w.get().draft!.version.split('.')[1].split('_')
      counts.push(parseInt(own.split('-')[1], 36))
    }
    await b.store('1')
    note()
    await b.store('2')
    note()
    b.controller.resetTo(w.get())
    await b.store('3')
    note()
    const p = w.get()
    w.call('PUT', '/draft', { prev: p.draft!.version, baseRev: p.rev, meta: p.meta, body: 'elsewhere\n' })
    await b.store('4')
    expect(b.asked).toHaveLength(1)
    b.useTheirs()
    await b.store('5')
    note()
    expect(counts).toEqual([...counts].sort((x, y) => x - y))
    expect(new Set(counts).size).toBe(4)
  })

  it('does not count what is typed while the store is out', async () => {
    const w = world()
    const b = new Browser(w).open()
    b.type('sent')
    await wait(1499)
    // The store reads the text; the next words come before its answer and are kept only here.
    const flushed = b.controller.flush()
    b.type('sent, not sent')
    await flushed
    b.controller.persistNow()
    const disk = new Map(b.storage.data)
    expect(w.get().draft?.body).toBe('sent\n')
    b.kill(disk)
    expect(b.asked).toEqual([])
    expect(b.text).toBe('sent, not sent')
  })

  it('does not claim what was typed while autosave was suspended', async () => {
    const w = world()
    const b = new Browser(w).open()
    await b.store('stored')
    b.controller.suspend()
    b.type('stored, typed while suspended')
    b.controller.attach()
    b.controller.persistNow(true)
    const kept = JSON.parse(b.storage.getItem('pb.draft.' + REF)!) as { mark: string }
    const count = (mark: string) => parseInt(mark.split('_')[0].split('-')[1], 36)
    expect(count(kept.mark)).toBeGreaterThan(count(w.get().draft!.version.split('.')[1]))
  })
})
