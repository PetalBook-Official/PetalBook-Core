import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/client'
import type { DraftInput, DraftReceipt, MergeAttribution, Page, PageDraft, PageMeta, SavePageInput } from '@/api/types'
import {
  applyFields,
  cleanFields,
  fieldsOf,
  flushAllSaves,
  headerChangedBy,
  HIDDEN_LIMIT_MS,
  HOLD_LIMIT_MS,
  RETRY_LONGEST_MS,
  notSafe,
  SaveController,
  sameContent,
  waitForSaves,
  type ConflictInfo,
  type Draft,
} from './saveController'
import { toldByAll } from './saveController'
import { saveHeaderKeys } from './headerSave'

const ID = '01JD3K8Q7Z'
const page = (over: Partial<Page> = {}): Page => ({
  id: ID,
  path: 'a.md',
  folder: '',
  rev: 'rev1',
  updated: '2026-11-21T08:30:00Z',
  meta: { id: ID, title: '原标题', series: '冬季', created: '2026-01-01', tags: ['甲'] },
  body: '* 一\n* 二\n',
  ...over,
})

type Call =
  | {
      kind: 'put'
      input: DraftInput
      keepalive: boolean
      resolve: (r: DraftReceipt) => void
      reject: (e: unknown) => void
    }
  | { kind: 'delete'; version: string; resolve: () => void; reject: (e: unknown) => void }
  | { kind: 'commit'; version: string; resolve: (p: Page) => void; reject: (e: unknown) => void }
  | { kind: 'get'; resolve: (p: Page) => void; reject: (e: unknown) => void }

export function setup(
  opts: {
    page?: Page
    draft?: PageDraft
    draftFields?: Partial<Draft>
    normalizeBody?: (s: string) => string
    scope?: string
    reachable?: () => boolean
    random?: () => number
  } = {},
) {
  const start = opts.page ?? page()
  let current: Draft = { title: '原标题', subtitle: '', source: [], tags: ['甲'], ...opts.draftFields }
  const calls: Call[] = []
  let clock = 0
  const api = {
    putDraft: vi.fn(
      (_id: string, input: DraftInput, o: { keepalive: boolean }) =>
        new Promise<DraftReceipt>(
          (resolve, reject) => void calls.push({ kind: 'put', input, keepalive: o.keepalive, resolve, reject }),
        ),
    ),
    deleteDraft: vi.fn(
      (...[, version]: [id: string, version: string, rev: string]) =>
        new Promise<void>((resolve, reject) => void calls.push({ kind: 'delete', version, resolve, reject })),
    ),
    commit: vi.fn(
      (_id: string, version: string) =>
        new Promise<Page>((resolve, reject) => void calls.push({ kind: 'commit', version, resolve, reject })),
    ),
    getPage: vi.fn(() => new Promise<Page>((resolve, reject) => void calls.push({ kind: 'get', resolve, reject }))),
  }
  const onConflict = vi.fn<(info: ConflictInfo) => void>()
  const onCommitted = vi.fn<(p: Page) => void>()
  const onExternalChange = vi.fn<(p: Page) => void>()
  const onStored = vi.fn<(id: string, stored: { meta: PageMeta; body: string }) => void>()
  const onMerge = vi.fn<(by: MergeAttribution | undefined) => void>()
  const read = vi.fn(() => current)
  const c = new SaveController({
    page: start,
    draft: opts.draft,
    read,
    api,
    scope: opts.scope ?? 'sp',
    onConflict,
    onCommitted,
    onStored,
    onExternalChange,
    onMerge,
    normalizeBody: opts.normalizeBody,
    reachable: opts.reachable,
    random: opts.random ?? (() => 0),
  })
  c.attach()
  const edit = (d: Partial<Draft>) => {
    current = { ...current, ...d }
    c.markDirty()
  }
  const puts = () => calls.filter((x): x is Extract<Call, { kind: 'put' }> => x.kind === 'put')
  const last = <K extends Call['kind']>(kind: K) =>
    calls.filter((x) => x.kind === kind).at(-1) as Extract<Call, { kind: K }>
  const settle = () => vi.advanceTimersByTimeAsync(0)
  // Answer the newest draft store as the server would.
  const answerPut = async (over: Partial<DraftReceipt> = {}) => {
    const p = last('put')
    p.resolve({ version: `ver${clock + 1}`, baseRev: p.input.baseRev, updated: `u${++clock}`, stale: false, ...over })
    await settle()
  }
  // Answer the newest commit: the file takes the stored draft.
  const answerCommit = async (over: Partial<Page> = {}) => {
    const stored = puts().at(-1)?.input
    last('commit').resolve(
      page({ rev: `rev${++clock + 1}`, ...(stored ? { meta: stored.meta, body: stored.body } : {}), ...over }),
    )
    await settle()
  }
  return {
    c,
    api,
    calls,
    edit,
    puts,
    last,
    settle,
    answerPut,
    answerCommit,
    onConflict,
    onCommitted,
    onStored,
    onExternalChange,
    onMerge,
    read,
    setContent: (d: Partial<Draft>) => (current = { ...current, ...d }),
  }
}

// What the server's GET shows after our store: the file, and the draft we just stored.
const afterStore = (put: { input: DraftInput }, version: string, file: Page, stale = true): Page => ({
  ...file,
  draft: { version, baseRev: put.input.baseRev, meta: put.input.meta, body: put.input.body, updated: 'u', stale },
})

const serverDraft = (over: Partial<PageDraft> = {}): PageDraft => ({
  version: 'ver0',
  baseRev: 'rev1',
  meta: { id: ID, title: '草稿标题', series: '冬季', created: '2026-01-01', tags: ['甲'] },
  body: '草稿正文\n',
  updated: 'u0',
  stale: false,
  ...over,
})

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.restoreAllMocks())
afterEach(() => vi.useRealTimers())

describe('autosave stores a draft, never the file', () => {
  it('waits 1.5 s after the last change and then stores once', async () => {
    const t = setup()
    t.edit({ title: '新' })
    expect(t.c.state).toBe('dirty')
    await vi.advanceTimersByTimeAsync(1000)
    t.edit({ title: '新标题' })
    await vi.advanceTimersByTimeAsync(1400)
    expect(t.api.putDraft).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    expect(t.c.state).toBe('storing')
    expect(t.puts()[0].input.baseRev).toBe('rev1')
    expect(t.puts()[0].input.meta.title).toBe('新标题')
    await t.answerPut()
    expect(t.c.state).toBe('drafted')
  })

  it('says when a draft was stored, so that closing the tab afterwards still counts as writing', async () => {
    const t = setup()
    t.edit({ title: '新' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.onStored).not.toHaveBeenCalled()
    await t.answerPut()
    expect(t.onStored).toHaveBeenCalledTimes(1)
    expect(t.onStored).toHaveBeenCalledWith(
      t.c.page.id,
      expect.objectContaining({ meta: expect.objectContaining({ title: '新' }) }),
    )
  })

  it('never commits by itself: the file is for commit to write', async () => {
    const t = setup()
    t.edit({ title: '新' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(t.api.commit).not.toHaveBeenCalled()
    expect(t.c.page.rev).toBe('rev1')
  })

  it('does not read (serialize) the editor on every change', async () => {
    const t = setup()
    for (let i = 0; i < 50; i++) t.edit({ body: `正文 ${i}` })
    expect(t.read).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1600)
    expect(t.read).toHaveBeenCalledTimes(1)
  })

  it('later stores keep the file rev as baseRev: a draft does not move the file', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut()
    t.edit({ title: 'AB' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[1].input.baseRev).toBe('rev1')
  })
})

describe('when what the server has was written', () => {
  it('is the draft’s time while it holds one, else the file’s', async () => {
    const t = setup()
    expect(t.c.savedAt).toBe('2026-11-21T08:30:00Z')
    t.edit({ title: '新' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ updated: '2026-11-22T00:00:00Z' })
    expect(t.c.savedAt).toBe('2026-11-22T00:00:00Z')
  })
})

describe('typing without a pause', () => {
  // One edit every 300 ms for `ms`: the pause of 1.5 s never comes.
  const typeFor = async (t: ReturnType<typeof setup>, ms: number, each?: () => Promise<void> | void) => {
    for (let at = 0; at < ms; at += 300) {
      t.edit({ body: `正文 ${++typedCount}\n` })
      await vi.advanceTimersByTimeAsync(300)
      await each?.()
    }
  }
  let typedCount = 0
  beforeEach(() => void (typedCount = 0))

  it('is stored every 5 s at the latest, with what is typed by then', async () => {
    const t = setup()
    await typeFor(t, 4800)
    expect(t.puts()).toHaveLength(0)
    await typeFor(t, 300)
    expect(t.puts()).toHaveLength(1)
    expect(t.puts()[0].input.body).toBe('正文 17\n')
    await t.answerPut()
    await typeFor(t, 10_200, () => (t.c.state === 'storing' ? t.answerPut() : undefined))
    // 5 s after the first edit that followed each store, not at every pause that did not come.
    expect(t.puts().length).toBeGreaterThanOrEqual(2)
    expect(t.puts().length).toBeLessThanOrEqual(4)
  })

  it('never has two requests out; what the longest wait has passed for follows the answer directly', async () => {
    const t = setup()
    await typeFor(t, 5100)
    expect(t.puts()).toHaveLength(1)
    await typeFor(t, 9000)
    expect(t.puts()).toHaveLength(1)
    await t.answerPut()
    expect(t.puts()).toHaveLength(2)
    expect(t.puts()[1].input.body).toBe(`正文 ${typedCount}\n`)
  })

  it('goes on trying while offline, no more often than the back-off allows', async () => {
    const t = setup()
    let asked = 0
    await typeFor(t, 60_000, async () => {
      const open = t.calls.filter((x) => x.kind === 'put' || x.kind === 'get')
      for (const call of open.slice(asked)) {
        asked++
        call.reject(new ApiError(0, 'network', ''))
      }
      await t.settle()
    })
    // The waits: 5 s, then 5, 5, 5, 8, 16 … as the back-off grows past the longest wait.
    expect(asked).toBeGreaterThanOrEqual(5)
    expect(asked).toBeLessThanOrEqual(9)
  })

  it('a server that refuses is not asked at every keystroke', async () => {
    const t = setup()
    let asked = 0
    await typeFor(t, 21_000, async () => {
      const open = t.calls.filter((x) => x.kind === 'put' || x.kind === 'get')
      for (const call of open.slice(asked)) {
        asked++
        call.reject(new ApiError(500, 'internal', ''))
      }
      await t.settle()
    })
    expect(asked).toBeGreaterThanOrEqual(3)
    expect(asked).toBeLessThanOrEqual(4)
  })

  it("survives the server's own commit in between: based on the new file, with no question", async () => {
    const t = setup()
    await typeFor(t, 5100)
    await t.answerPut({ version: 'verA' })
    const sent = t.puts()[0].input
    await typeFor(t, 5100)
    expect(t.puts()).toHaveLength(2)
    const file = page({ rev: 'rev2', meta: sent.meta, body: sent.body })
    t.last('put').reject(
      new ApiError(
        409,
        'conflict',
        '',
        { ...file, committed: { version: 'verA', rev: 'rev2', textRev: 'rev2' } },
        undefined,
        null,
      ),
    )
    await t.settle()
    expect(t.onConflict).not.toHaveBeenCalled()
    await typeFor(t, 5400)
    expect(t.puts().at(-1)!.input.baseRev).toBe('rev2')
    expect(t.puts().at(-1)!.input.prev).toBe('')
  })

  it('a very large page, slow to turn into Markdown, waits longer: 20 times the work, 30 s at most', async () => {
    const t = setup()
    let work = 500
    let worked = 0
    const up = performance.now.bind(performance)
    vi.spyOn(performance, 'now').mockImplementation(() => up() + worked)
    const plain = t.read.getMockImplementation()!
    t.read.mockImplementation(() => {
      worked += work
      vi.setSystemTime(Date.now() + work)
      return plain()
    })
    await typeFor(t, 5100)
    expect(t.puts()).toHaveLength(1)
    await t.answerPut()
    // 20 × 500 ms: nothing at 5 s, stored at 10 s.
    await typeFor(t, 9000)
    expect(t.puts()).toHaveLength(1)
    work = 5000
    await typeFor(t, 1500)
    expect(t.puts()).toHaveLength(2)
    await t.answerPut()
    await typeFor(t, 29_100)
    expect(t.puts()).toHaveLength(2)
    await typeFor(t, 1500)
    expect(t.puts()).toHaveLength(3)
  })

  it('a clock set back does not stop it', async () => {
    const t = setup()
    await typeFor(t, 1200)
    vi.setSystemTime(Date.now() - 3_600_000)
    await typeFor(t, 5400)
    expect(t.puts()).toHaveLength(1)
  })
})

describe('the work of a store', () => {
  it('does not turn the draft just stored into Markdown again to compare the next text with it', async () => {
    const normalizeBody = vi.fn((s: string) => s)
    const t = setup({ normalizeBody })
    t.edit({ body: '第一次\n' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut()
    normalizeBody.mockClear()
    t.edit({ body: '第二次\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()).toHaveLength(2)
    expect(normalizeBody.mock.calls.map((c) => c[0])).not.toContain('第一次\n')
  })

  it("reads the file's body in once, however many stores follow", async () => {
    const normalizeBody = vi.fn((s: string) => s)
    const t = setup({ normalizeBody })
    for (let i = 1; i <= 12; i++) {
      t.edit({ body: `第${i}次\n` })
      await vi.advanceTimersByTimeAsync(1500)
      await t.answerPut()
    }
    expect(t.puts()).toHaveLength(12)
    expect(normalizeBody.mock.calls.map((c) => c[0])).toEqual([page().body])
  })

  it("a body that is not the editor's own writing is still compared by what the editor makes of it", async () => {
    // Only the title was edited: the body sent is the file's, in its own style.
    const t = setup({ normalizeBody: (s) => s.replaceAll('* ', '- ') })
    t.edit({ title: '新' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut()
    // The body is touched and put back: what the editor writes for it, which is no change.
    t.edit({ body: '- 一\n- 二\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()).toHaveLength(1)
    // Also when the title goes with it: the file's body is sent as it is, and stays the one to compare with.
    t.edit({ title: '更新' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[1].input.body).toBe('* 一\n* 二\n')
    await t.answerPut()
    t.edit({ body: '- 一\n- 二\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()).toHaveLength(2)
    // The same for a body typed as Markdown in the source view.
    t.edit({ body: '* 三\n', bodyTyped: true })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut()
    t.edit({ body: '- 三\n', bodyTyped: undefined })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()).toHaveLength(3)
  })
})

describe('after a failure that another try can change', () => {
  const fault = (waits?: number, status = 500) => Object.assign(new ApiError(status, 'internal', ''), { waits })
  const lost = () => new ApiError(0, 'network', '')
  type T = ReturnType<typeof setup>
  // Typed, sent, and refused with `e`.
  const failing = async (t: T, e: unknown = fault()) => {
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('put').reject(e)
    await t.settle()
  }
  // Every request is refused as it is made, for `ms`: when each was made, counted from now.
  const refuseFor = async (t: T, ms: number, e: () => unknown = fault, each?: () => void) => {
    const at: number[] = []
    let seen = t.calls.length
    for (let now = 0; now < ms; now += 100) {
      await vi.advanceTimersByTimeAsync(100)
      each?.()
      for (const call of t.calls.slice(seen)) {
        at.push((now + 100) / 1000)
        call.reject(e())
      }
      seen = t.calls.length
      await t.settle()
    }
    return at
  }
  // The try that is out finds the server well again: nothing of ours there, then the store.
  const works = async (t: T) => {
    t.last('get').resolve(page())
    await t.settle()
    await t.answerPut()
  }

  it('sends the text again by itself, and is done', async () => {
    const t = setup()
    await failing(t)
    expect(t.c.getSnapshot()).toMatchObject({ state: 'error', again: 'soon' })
    await vi.advanceTimersByTimeAsync(1000)
    await works(t)
    expect(t.puts()).toHaveLength(2)
    expect(t.c.state).toBe('drafted')
    await vi.advanceTimersByTimeAsync(300_000)
    expect(t.calls).toHaveLength(3)
  })

  it('waits longer each time, up to a limit', async () => {
    const t = setup()
    await failing(t)
    const at = await refuseFor(t, 250_000)
    expect(at).toEqual([1, 3, 7, 15, 31, 63, 123, 183, 243])
    expect(t.c.getSnapshot().again).toBe('later')
    expect(RETRY_LONGEST_MS).toBe(60_000)
  })

  it('waits longer also where the server still says what it holds, and only the store fails', async () => {
    const t = setup()
    await failing(t)
    const at: number[] = []
    for (let s = 1; s <= 40; s++) {
      await vi.advanceTimersByTimeAsync(1000)
      const last = t.calls.at(-1)!
      if (last.kind !== 'get') continue
      last.resolve(page())
      await t.settle()
      at.push(s)
      t.last('put').reject(fault())
      await t.settle()
      // (Not answered a second time in the next round.)
      t.calls.push({ kind: 'delete', version: '', resolve: () => {}, reject: () => {} })
    }
    expect(at).toEqual([1, 3, 7, 15, 31])
  })

  it('has some chance in each wait, so that not everybody comes at once', async () => {
    const t = setup({ random: () => 1 })
    await failing(t)
    expect(await refuseFor(t, 12_000)).toEqual([1.5, 4.5, 10.5])
  })

  it('keeps to the time the server names, also when typed on', async () => {
    const t = setup()
    await failing(t, fault(30, 503))
    expect(t.c.getSnapshot().again).toBe('later')
    let n = 0
    const at = await refuseFor(t, 29_900, fault, () => {
      if (++n % 20 === 0) t.edit({ title: `A${n}` })
    })
    expect(at).toEqual([])
    await vi.advanceTimersByTimeAsync(2000)
    expect(t.calls).toHaveLength(2)
    await works(t)
    expect(t.c.state).toBe('drafted')
  })

  // Whoever names it: a date, or a proxy's hour, must not hold the text on the device for so long.
  it.each([
    ['the server', () => fault(3600, 503)],
    ['a proxy', () => Object.assign(lost(), { answered: 503, waits: 3600 })],
    ['nobody in earnest', () => fault(1e9, 503)],
  ])('keeps a time named by %s for two minutes at most, and a little', async (_, e) => {
    const t = setup({ random: () => 1 })
    await failing(t, e())
    await vi.advanceTimersByTimeAsync(119_000)
    expect(t.calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(31_500)
    expect(t.calls).toHaveLength(2)
  })

  it('goes at once when the server is back, whatever time was named', async () => {
    for (const e of [fault(3600, 503), Object.assign(lost(), { answered: 503, waits: 3600 })]) {
      let there = true
      const t = setup({ reachable: () => there })
      await failing(t, e)
      there = false
      t.c.noticeAway()
      await vi.advanceTimersByTimeAsync(20_000)
      expect(t.calls).toHaveLength(1)
      there = true
      t.c.noticeOnline()
      await t.settle()
      expect(t.calls).toHaveLength(2)
      t.c.discard()
    }
  })

  it('typing meanwhile makes no more tries, and the try sends the text as it is by then', async () => {
    const t = setup()
    await failing(t)
    let n = 0
    const at = await refuseFor(t, 32_000, fault, () => {
      if (++n % 3 === 0) t.edit({ title: `A${n}` })
    })
    expect(at.length).toBeLessThanOrEqual(5)
    t.edit({ title: '最后' })
    await vi.advanceTimersByTimeAsync(60_000)
    // Also what is typed while the question is out.
    t.edit({ title: '最后的' })
    await works(t)
    expect(t.puts().at(-1)!.input.meta.title).toBe('最后的')
  })

  it('sends nothing while the server cannot be reached, and goes on when it can', async () => {
    let there = true
    const t = setup({ reachable: () => there })
    await failing(t, lost())
    there = false
    t.c.noticeAway()
    expect(t.c.getSnapshot()).toMatchObject({ state: 'error', again: 'offline' })
    t.edit({ title: 'AB' })
    await vi.advanceTimersByTimeAsync(600_000)
    expect(t.calls).toHaveLength(1)
    expect(t.c.getSnapshot()).toMatchObject({ state: 'error', again: 'offline' })
    there = true
    t.c.noticeOnline()
    await t.settle()
    await works(t)
    expect(t.puts()[1].input.meta.title).toBe('AB')
  })

  it('a tab hidden for long tries nothing until it is looked at', async () => {
    const t = setup()
    await failing(t)
    t.c.noticeHidden()
    t.c.flushKeepalive()
    await refuseFor(t, HIDDEN_LIMIT_MS + 61_000)
    const before = t.calls.length
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(t.calls).toHaveLength(before)
    t.c.noticeVisible()
    await t.settle()
    expect(t.calls).toHaveLength(before + 1)
  })

  it.each([
    ['the server', () => fault(60, 503)],
    ['a proxy', () => Object.assign(lost(), { answered: 503, waits: 60 })],
  ])('a look at the tab tries at once, one time in a wait named by %s', async (_, e) => {
    const t = setup()
    await failing(t, e())
    const look = async () => {
      t.c.noticeHidden()
      t.c.flushKeepalive()
      t.c.noticeVisible()
      await t.settle()
    }
    await vi.advanceTimersByTimeAsync(10_000)
    await look()
    expect(t.calls).toHaveLength(2)
    // Refused again: five more looks, each a second and a half later, are not five more requests.
    t.last('get').reject(e())
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(1500)
      await look()
    }
    expect(t.calls).toHaveLength(2)
    // The time of the first wait is over: a look may try again.
    await vi.advanceTimersByTimeAsync(43_000)
    expect(t.calls).toHaveLength(2)
    await look()
    expect(t.calls).toHaveLength(3)
  })

  it('leaving sends once more, and nothing after that', async () => {
    const t = setup()
    await failing(t)
    void t.c.detach()
    await t.settle()
    expect(t.calls).toHaveLength(2)
    t.last('get').reject(fault())
    await t.settle()
    expect(t.c.getSnapshot()).toEqual({ state: 'error', error: expect.any(ApiError) })
    await vi.advanceTimersByTimeAsync(600_000)
    t.c.noticeOnline()
    await vi.advanceTimersByTimeAsync(600_000)
    expect(t.calls).toHaveLength(2)
  })

  it('a page that was only stopped for a move goes on when that failed', async () => {
    const t = setup()
    await failing(t)
    t.c.suspend()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(t.calls).toHaveLength(1)
    t.c.attach()
    await vi.advanceTimersByTimeAsync(1000)
    expect(t.calls).toHaveLength(2)
  })

  it.each([
    [401, 'unauthenticated'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [413, 'file_too_large'],
    [507, 'space_full'],
  ] as const)('a refusal that another try does not change (%i) is not tried again', async (status, code) => {
    const t = setup()
    await failing(t, new ApiError(status, code, ''))
    expect(t.c.getSnapshot().again).toBeUndefined()
    await vi.advanceTimersByTimeAsync(600_000)
    expect(t.calls).toHaveLength(1)
  })

  it('a 403 in the middle of the tries ends them', async () => {
    const t = setup()
    await failing(t)
    await vi.advanceTimersByTimeAsync(1000)
    t.last('get').reject(new ApiError(403, 'forbidden', ''))
    await vi.advanceTimersByTimeAsync(600_000)
    expect(t.calls).toHaveLength(2)
    expect(t.c.getSnapshot().again).toBeUndefined()
  })

  it('a try that meets a newer text asks, and writes over nothing', async () => {
    const t = setup()
    await failing(t)
    await vi.advanceTimersByTimeAsync(1000)
    t.last('get').resolve(page())
    await t.settle()
    const theirs = page({ rev: 'rev2', body: '别人的\n' })
    t.last('put').reject(new ApiError(409, 'conflict', '', theirs, undefined, null))
    await vi.advanceTimersByTimeAsync(600_000)
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict).toHaveBeenCalledTimes(1)
    expect(t.puts()).toHaveLength(2)
  })

  it('“Try again” sends at once, whatever is waited for, and is one more try and not two', async () => {
    const t = setup()
    await failing(t, fault(60))
    void t.c.retry()
    await t.settle()
    expect(t.calls).toHaveLength(2)
    await works(t)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(t.calls).toHaveLength(3)
  })

  it('a version that failed is made by the next try; one the remote refuses is left to the server', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    t.last('commit').reject(fault())
    await vi.advanceTimersByTimeAsync(1000)
    expect(t.api.commit).toHaveBeenCalledTimes(2)
    t.last('commit').reject(new ApiError(503, 'unavailable', ''))
    await vi.advanceTimersByTimeAsync(600_000)
    expect(t.api.commit).toHaveBeenCalledTimes(2)
  })

  it('what only an update of the app opens is not tried again', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    void t.c.commit()
    await t.settle()
    const asked = t.calls.length
    t.calls.at(-1)!.reject(new ApiError(503, 'newer', ''))
    await vi.advanceTimersByTimeAsync(600_000)
    expect(t.calls).toHaveLength(asked)
    expect(t.c.hasUnsaved()).toBe(true)
  })

  describe('a version that fails, while drafts work', () => {
    const versionFailing = async (t: T, times: number, e: () => unknown = fault) => {
      t.edit({ title: 'A' })
      void t.c.commit()
      await t.settle()
      await t.answerPut()
      for (let i = 0; i < times; i++) {
        t.last('commit').reject(e())
        await t.settle()
        if (i < times - 1) await vi.advanceTimersByTimeAsync(60_000)
      }
      expect(t.api.commit).toHaveBeenCalledTimes(times)
    }

    it.each([1, 4, 8])('does not hold back what is typed after it (%i failures)', async (times) => {
      const t = setup()
      await versionFailing(t, times)
      t.edit({ title: 'AB' })
      await vi.advanceTimersByTimeAsync(1500)
      expect(t.puts().at(-1)!.input.meta.title).toBe('AB')
      await t.answerPut()
      expect(t.c.state).toBe('drafted')
    })

    it('does not hold back what was typed while it was out', async () => {
      const t = setup()
      t.edit({ title: 'A' })
      void t.c.commit()
      await t.settle()
      await t.answerPut()
      t.edit({ title: 'AB' })
      t.last('commit').reject(fault(60, 503))
      await vi.advanceTimersByTimeAsync(1500)
      expect(t.puts()).toHaveLength(2)
      await t.answerPut()
      expect(t.c.state).toBe('drafted')
    })

    it('nor what was typed long before it failed', async () => {
      const t = setup()
      t.edit({ title: 'A' })
      void t.c.commit()
      await t.settle()
      await t.answerPut()
      t.edit({ title: 'AB' })
      await vi.advanceTimersByTimeAsync(20_000)
      t.last('commit').reject(fault(60, 503))
      await vi.advanceTimersByTimeAsync(1500)
      expect(t.puts()).toHaveLength(2)
    })

    it('does not hold back what is sent as the page goes', async () => {
      const t = setup()
      await versionFailing(t, 1, () => fault(30, 503))
      t.edit({ title: 'AB' })
      await vi.advanceTimersByTimeAsync(300)
      t.c.flushKeepalive()
      await t.settle()
      expect(t.puts()).toHaveLength(2)
      expect(t.puts()[1]).toMatchObject({ keepalive: true, input: { meta: { title: 'AB' } } })
    })

    it('does not hold back what is sent when the editor is left', async () => {
      const t = setup()
      await versionFailing(t, 1, () => fault(30, 503))
      t.edit({ title: 'AB' })
      void t.c.detach()
      await t.settle()
      expect(t.puts()).toHaveLength(2)
    })
  })

  describe('a version that was asked for and is not made', () => {
    const asked = async (t: T) => {
      t.edit({ title: 'A' })
      void t.c.commit()
      await t.settle()
      await t.answerPut()
    }
    it.each([
      ['a fault', () => fault(60, 503)],
      ['a refusal', () => new ApiError(403, 'forbidden', '')],
    ])('is said when it fails while there is new text (%s): the draft is stored, and no more', async (_, e) => {
      const t = setup()
      await asked(t)
      t.edit({ title: 'AB' })
      expect(t.c.versionLost).toBe(0)
      t.last('commit').reject(e())
      await t.settle()
      expect(t.c.versionLost).toBe(1)
      await vi.advanceTimersByTimeAsync(1500)
      await t.answerPut()
      expect(t.c.state).toBe('drafted')
      await vi.advanceTimersByTimeAsync(600_000)
      expect(t.api.commit).toHaveBeenCalledTimes(1)
      expect(t.c.versionLost).toBe(1)
    })

    const theirs = page({ rev: 'zhou', meta: { title: 'Z' }, body: 'z\n' })
    const clash = () => new ApiError(409, 'conflict', '', theirs, undefined, null)

    it.each(['the draft before it', 'it'])(
      'is said once a conflict that %s met is answered with the own text, which is stored as a draft',
      async (which) => {
        const t = setup()
        t.edit({ title: 'A' })
        void t.c.commit()
        await t.settle()
        if (which === 'it') await t.answerPut()
        t.last(which === 'it' ? 'commit' : 'put').reject(clash())
        await t.settle()
        expect(t.c.state).toBe('conflict')
        void t.c.keepMine()
        await t.settle()
        await t.answerPut()
        expect(t.c.state).toBe('drafted')
        expect(t.c.versionLost).toBe(1)
      },
    )

    it('is still said after a conflict, unless the other text was taken', async () => {
      for (const mine of [true, false]) {
        const t = setup()
        await asked(t)
        t.edit({ title: 'AB' })
        t.last('commit').reject(fault())
        await t.settle()
        await vi.advanceTimersByTimeAsync(1500)
        t.last('put').reject(clash())
        await t.settle()
        expect(t.c.state).toBe('conflict')
        if (mine) void t.c.keepMine()
        else t.c.useTheirs(() => undefined)
        await t.settle()
        expect(t.c.versionLost).toBe(mine ? 1 : 0)
      }
    })

    it('is said when typing ends its tries, whether it or the draft before it failed', async () => {
      const one = setup()
      await asked(one)
      one.last('commit').reject(fault())
      await one.settle()
      expect(one.c.versionLost).toBe(0)
      one.edit({ title: 'AB' })
      expect(one.c.versionLost).toBe(1)
      const two = setup()
      two.edit({ title: 'A' })
      void two.c.commit()
      await two.settle()
      two.last('put').reject(fault())
      await two.settle()
      two.edit({ title: 'AB' })
      expect(two.c.versionLost).toBe(1)
    })

    it('is said when the draft before it is refused for good, and text typed meanwhile goes its own way', async () => {
      const t = setup()
      t.edit({ title: 'A' })
      void t.c.commit()
      await t.settle()
      t.edit({ title: 'AB' })
      t.last('put').reject(new ApiError(413, 'file_too_large', ''))
      await t.settle()
      expect(t.c.versionLost).toBe(1)
    })

    it('is said when the draft before it was refused, and is then stored as the tab is hidden', async () => {
      const t = setup()
      t.edit({ title: 'A' })
      void t.c.commit()
      await t.settle()
      t.last('put').reject(new ApiError(413, 'file_too_large', ''))
      await t.settle()
      expect(t.c.versionLost).toBe(0)
      t.c.flushKeepalive()
      await works(t)
      expect(t.c.state).toBe('drafted')
      expect(t.c.versionLost).toBe(1)
    })

    it('is not said of one that is tried again by itself and made, typed on meanwhile or not', async () => {
      const t = setup()
      await asked(t)
      t.last('commit').reject(fault())
      await vi.advanceTimersByTimeAsync(1000)
      t.edit({ title: 'AB' })
      expect(t.c.versionLost).toBe(0)
      await t.answerCommit()
      expect(t.c.versionLost).toBe(0)
    })

    it('is made also when it is asked for again, with new text, while the one before is out', async () => {
      const t = setup()
      await asked(t)
      t.edit({ title: 'AB' })
      void t.c.commit()
      await t.answerCommit()
      expect(t.puts()).toHaveLength(2)
      await t.answerPut()
      expect(t.api.commit).toHaveBeenCalledTimes(2)
      await t.answerCommit()
      expect(t.c.state).toBe('saved')
    })

    it('stays said when only the version before it turns out to have been made', async () => {
      const t = setup()
      await asked(t)
      // Made, but the answer is lost; asked for again with new text, whose store then says so.
      t.edit({ title: 'AB' })
      void t.c.commit()
      t.last('commit').reject(fault())
      await t.settle()
      expect(t.c.versionLost).toBe(1)
      await vi.advanceTimersByTimeAsync(1500)
      const { meta, body } = t.puts()[0].input
      const made = { ...page({ rev: 'm1', meta, body }), committed: { version: 'ver1', rev: 'm1', textRev: 'm1' } }
      t.last('put').reject(new ApiError(409, 'conflict', '', made, undefined, null))
      await t.settle()
      await vi.advanceTimersByTimeAsync(5000)
      await t.answerPut()
      expect(t.c.state).toBe('drafted')
      expect(t.c.versionLost).toBe(1)
    })

    const missed = async () => {
      const t = setup()
      await asked(t)
      t.edit({ title: 'AB' })
      t.last('commit').reject(fault())
      await t.settle()
      return t
    }
    it('is made by “Try again”, which stores the text first', async () => {
      const t = await missed()
      void t.c.retryVersion()
      expect(t.c.versionLost).toBe(0)
      await t.settle()
      expect(t.puts()[1].input.meta.title).toBe('AB')
      await t.answerPut()
      expect(t.api.commit).toHaveBeenCalledTimes(2)
      await t.answerCommit()
      expect(t.c.state).toBe('saved')
      expect(t.c.versionLost).toBe(0)
    })

    it('is said anew when that fails too, and a dismissal is only of the one that was shown', async () => {
      const t = await missed()
      void t.c.retryVersion()
      await t.settle()
      await t.answerPut()
      t.edit({ title: 'ABC' })
      t.last('commit').reject(fault())
      await t.settle()
      expect(t.c.versionLost).toBe(2)
      t.c.dismissVersion(1)
      expect(t.c.versionLost).toBe(2)
      t.c.dismissVersion(2)
      expect(t.c.versionLost).toBe(0)
    })

    it('is not said any more once a version is made otherwise', async () => {
      const t = await missed()
      void t.c.commit()
      await t.settle()
      await t.answerPut()
      expect(t.c.versionLost).toBe(1)
      await t.answerCommit()
      expect(t.c.versionLost).toBe(0)
    })
  })

  it.each(['typed on', 'looked at', 'online again'])(
    'a clock set back an hour makes no wait longer (%s)',
    async (what) => {
      const t = setup()
      await failing(t)
      vi.setSystemTime(Date.now() - 3_600_000)
      if (what === 'typed on') t.edit({ title: 'AB' })
      if (what === 'looked at') {
        t.c.noticeHidden()
        t.c.noticeVisible()
      }
      if (what === 'online again') t.c.noticeOnline()
      await vi.advanceTimersByTimeAsync(2000)
      expect(t.calls).toHaveLength(2)
    },
  )

  it('leaving is asked about all the while: also as a try is out, and as it is typed on', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    expect(notSafe(t.c.getSnapshot())).toBe(false)
    await vi.advanceTimersByTimeAsync(1500)
    expect(notSafe(t.c.getSnapshot())).toBe(false)
    t.last('put').reject(fault())
    await t.settle()
    expect(notSafe(t.c.getSnapshot())).toBe(true)
    t.edit({ title: 'AB' })
    expect(notSafe(t.c.getSnapshot())).toBe(true)
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.last('get')).toBeDefined()
    expect(notSafe(t.c.getSnapshot())).toBe(true)
    await works(t)
    expect(t.c.state).toBe('drafted')
    expect(notSafe(t.c.getSnapshot())).toBe(false)
  })

  it('leaving is not asked about any more once a try has got through, also with text typed since', async () => {
    const t = setup()
    await failing(t)
    await vi.advanceTimersByTimeAsync(1000)
    t.last('get').resolve(page())
    await t.settle()
    t.edit({ title: 'AB' })
    expect(notSafe(t.c.getSnapshot())).toBe(true)
    await t.answerPut()
    expect(t.c.state).toBe('dirty')
    expect(notSafe(t.c.getSnapshot())).toBe(false)
  })

  it('leaving is not asked about by one who is signed out', async () => {
    const t = setup()
    await failing(t, new ApiError(401, 'unauthenticated', ''))
    expect(notSafe(t.c.getSnapshot())).toBe(false)
  })

  it('two tabs on one page: each at its own time, and the second does not write over the first', async () => {
    const one = setup({ random: () => 0 })
    const two = setup({ random: () => 0.8 })
    await failing(one)
    two.edit({ title: 'B' })
    await vi.advanceTimersByTimeAsync(1500)
    two.last('put').reject(fault())
    const both = [refuseFor(one, 60_000), refuseFor(two, 60_000)]
    const [a, b] = await Promise.all(both)
    expect(a.length + b.length).toBeLessThanOrEqual(11)
    expect(a.slice(1).some((x) => b.includes(x))).toBe(false)
    // The first gets through.
    void one.c.retry()
    await one.settle()
    await works(one)
    const stored = one.puts().at(-1)!
    void two.c.retry()
    await two.settle()
    two.last('get').resolve(afterStore(stored, 'verOne', page(), false))
    await two.settle()
    expect(two.c.state).toBe('conflict')
    expect(two.puts()).toHaveLength(1)
  })
})

describe('whose changes several merges brought in', () => {
  const who = (...names: string[]) => names.map((name, i) => ({ name, at: `2026-11-21T08:3${i}:00Z` }))

  // One answer lists each person once: a name that stands twice in it is two people.
  it('does not take two people of one name, told apart by one answer, as one', () => {
    const all = toldByAll([{ mergedBy: who('周明', '周明') }, { mergedBy: who('周明') }])
    expect(all!.mergedBy!.map((p) => p.name)).toEqual(['周明', '周明'])
  })

  it('names a person once who is in more than one answer', () => {
    const all = toldByAll([{ mergedBy: who('周明') }, { mergedBy: who('暮雪', '周明') }])
    expect(all!.mergedBy!.map((p) => p.name)).toEqual(['暮雪', '周明'])
  })
})

describe('what is told of a merge', () => {
  it('is what the text was on, and what it became', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    await t.answerCommit({ rev: 'rev3', textRev: 'mine', merged: true })
    expect(t.onExternalChange).toHaveBeenCalledTimes(1)
    expect(t.onMerge).toHaveBeenCalledExactlyOnceWith(undefined)
  })

  it('is told once it is shown, from where the text was before the first of several', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    t.edit({ title: 'AB' })
    await t.answerCommit({ rev: 'rev3', textRev: 'mine', merged: true })
    expect(t.onMerge).not.toHaveBeenCalled()
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    await t.answerCommit({ rev: 'rev4', textRev: 'mine2', merged: true })
    expect(t.onMerge).toHaveBeenCalledExactlyOnceWith(undefined)
  })

  it('is told also when the save after the typing was merged with nothing more', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    t.edit({ title: 'AB' })
    await t.answerCommit({ rev: 'rev3', textRev: 'mine', merged: true })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    await t.answerCommit({ rev: 'rev4', textRev: 'mine2' })
    expect(t.onExternalChange).toHaveBeenCalledTimes(1)
    expect(t.onMerge).toHaveBeenCalledExactlyOnceWith(undefined)
  })

  it('knows the person’s own save from the one somebody made on top of it', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'v1' })
    void t.c.commit()
    const theirs = {
      ...page({ rev: 'zhou', body: '林和周\n' }),
      committed: { version: 'v1', rev: 'm1', textRev: 'mine', merged: true as const },
    }
    t.last('commit').reject(new ApiError(409, 'conflict', '', theirs, undefined, null))
    await t.settle()
    expect(t.onMerge).toHaveBeenCalledExactlyOnceWith(undefined)
  })

  it.each([
    ['m1', { mergedBy: [{ name: '周明', at: '2026-11-21T08:30:00Z' }] }],
    ['later', undefined],
  ])('names whose changes a save by the server brought in only for the version it made (%s)', async (rev, by) => {
    const t = setup()
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'v1' })
    t.c.noticeVisible()
    const mergedBy = [{ name: '周明', at: '2026-11-21T08:30:00Z' }]
    t.last('get').resolve({
      ...page({ rev, body: '周\n' }),
      committed: { version: 'v1', rev: 'm1', textRev: 'mine', merged: true as const, mergedBy },
    })
    await t.settle()
    expect(t.onMerge).toHaveBeenCalledTimes(1)
    expect(t.onMerge.mock.calls[0][0]).toEqual(by)
  })

  it('names nobody when the page moved on and no answer says of the draft that is gone', async () => {
    const t = setup()
    const mergedBy = [{ name: '周明', at: '2026-11-21T08:30:00Z' }]
    t.edit({ title: 'A' })
    void t.c.commit()
    await t.settle()
    await t.answerPut({ version: 'v1' })
    t.edit({ title: 'AB' })
    await t.answerCommit({ rev: 'rev3', textRev: 'mine', merged: true, mergedBy })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'v2' })
    t.c.noticeVisible()
    t.last('get').resolve(page({ rev: 'rev4', body: '林\n' }))
    await t.settle()
    expect(t.onMerge).toHaveBeenCalledExactlyOnceWith(undefined)
  })

  it('names those of both saves, each once, when it is shown after the second', async () => {
    const t = setup()
    const who = (...names: string[]) => names.map((name) => ({ name, at: '2026-11-21T08:30:00Z' }))
    t.edit({ title: 'A' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    t.edit({ title: 'AB' })
    await t.answerCommit({ rev: 'rev3', textRev: 'mine', merged: true, mergedBy: who('周明') })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    await t.answerCommit({ rev: 'rev4', textRev: 'mine2', merged: true, mergedBy: who('暮雪', '周明') })
    expect(t.onMerge.mock.calls).toEqual([[{ mergedBy: who('暮雪', '周明') }]])
  })

  it('is told also when the server saved the draft with nothing to merge, and somebody saved after it', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'v1' })
    void t.c.commit()
    const { meta } = t.puts()[0].input
    const theirs = {
      ...page({ rev: 'zhou', meta, body: '* 一\n* 二\n\n周\n' }),
      committed: { version: 'v1', rev: 'm1', textRev: 'm1' },
    }
    t.last('commit').reject(new ApiError(409, 'conflict', '', theirs, undefined, null))
    await t.settle()
    expect(t.onMerge).toHaveBeenCalledExactlyOnceWith(undefined)
  })

  it('is told once: a later change of somebody’s is no second merge', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'v1' })
    void t.c.commit()
    await t.answerCommit({ rev: 'm1', textRev: 'mine', merged: true })
    expect(t.onMerge).toHaveBeenCalledTimes(1)
    t.c.noticeVisible()
    t.last('get').resolve({
      ...page({ rev: 'zhou', body: '周\n' }),
      committed: { version: 'v1', rev: 'm1', textRev: 'mine', merged: true as const },
    })
    await t.settle()
    expect(t.onExternalChange).toHaveBeenCalledTimes(2)
    expect(t.onMerge).toHaveBeenCalledTimes(1)
  })

  it('goes on with the person’s own later saves, so that the text is always one the history has', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    await t.answerCommit({ rev: 'm1', textRev: 'mine', merged: true })
    t.edit({ title: 'AB' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    await t.answerCommit({ rev: 'm2' })
    expect(t.onMerge).toHaveBeenCalledTimes(1)
  })

  it('has no save of the person’s own where the server shows their draft merged', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'v1' })
    t.c.noticeVisible()
    t.last('get').resolve(
      page({ rev: 'rev2', draft: serverDraft({ version: 'v2', baseRev: 'rev2', merged: true, textRev: 'x' }) }),
    )
    await t.settle()
    expect(t.onMerge).toHaveBeenCalledExactlyOnceWith(undefined)
  })
})

describe('“Try again” after typing on', () => {
  it('sends at once, without waiting for a timer', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    t.calls[0]!.reject(new ApiError(0, 'network', ''))
    await vi.advanceTimersByTimeAsync(0)
    t.edit({ title: 'AB' })
    expect(t.c.state).toBe('dirty')
    const before = t.calls.length
    void t.c.retry()
    await vi.advanceTimersByTimeAsync(0)
    expect(t.calls.length).toBe(before + 1)
  })
})

describe('no overlapping requests', () => {
  it('stores an edit made while a store is out only after it, and only when the person pauses', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)

    t.edit({ title: 'AB' })
    await vi.advanceTimersByTimeAsync(1500) // the debounce fires while the first request is still out
    t.edit({ title: 'ABC' })
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    expect(t.c.state).toBe('storing')

    await t.answerPut() // first answer: still typing (timer pending), so no request yet
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    expect(t.c.state).toBe('dirty')
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.api.putDraft).toHaveBeenCalledTimes(2)
    expect(t.puts()[1].input.meta.title).toBe('ABC')
    await t.answerPut()
    expect(t.c.state).toBe('drafted')
  })

  it('an edit whose pause has already passed is stored right behind the request that was out', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    t.edit({ title: 'AB' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut()
    expect(t.api.putDraft).toHaveBeenCalledTimes(2)
    expect(t.puts()[1].input.meta.title).toBe('AB')
  })

  it('waitForSaves resolves once the queue is empty', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    let done = false
    void waitForSaves('sp', ID).then(() => (done = true))
    await t.settle()
    expect(done).toBe(false)
    await t.answerPut()
    expect(done).toBe(true)
  })
})

describe('commit ("save version")', () => {
  it('stores the typed text, then writes it to the file', async () => {
    const t = setup()
    t.edit({ title: '新标题' })
    const done = t.c.commit()
    await t.settle()
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    expect(t.api.commit).not.toHaveBeenCalled()
    await t.answerPut()
    expect(t.c.state).toBe('committing')
    expect(t.api.commit).toHaveBeenCalledTimes(1)
    await t.answerCommit()
    await done
    expect(t.c.state).toBe('saved')
    expect(t.c.page.rev).not.toBe('rev1')
    expect(t.c.page.meta.title).toBe('新标题')
    expect(t.onCommitted).toHaveBeenCalledTimes(1)
  })

  it('with the draft already stored, only commits', async () => {
    const t = setup()
    t.edit({ title: 'X' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut()
    void t.c.commit()
    await t.settle()
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    expect(t.api.commit).toHaveBeenCalledTimes(1)
  })

  it('while a draft store is in flight, waits for it and then commits: one store, one commit', async () => {
    const t = setup()
    t.edit({ title: 'X' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    const done = t.c.commit()
    await t.settle()
    expect(t.api.commit).not.toHaveBeenCalled()
    await t.answerPut()
    expect(t.api.commit).toHaveBeenCalledTimes(1)
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    await t.answerCommit()
    await done
    expect(t.c.state).toBe('saved')
  })

  it('while a store is in flight and more was typed, stores the newer text before committing', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    t.edit({ title: 'AB' })
    void t.c.commit()
    await t.answerPut()
    expect(t.api.commit).not.toHaveBeenCalled()
    expect(t.puts()).toHaveLength(2)
    expect(t.puts()[1].input.meta.title).toBe('AB')
    await t.answerPut()
    expect(t.api.commit).toHaveBeenCalledTimes(1)
  })

  it('does nothing when there is nothing to commit', async () => {
    const t = setup()
    await t.c.commit()
    expect(t.calls).toHaveLength(0)
    expect(t.c.state).toBe('saved')
  })

  it('commits a server draft the page was opened on, without storing again', async () => {
    const t = setup({ draft: serverDraft() })
    expect(t.c.state).toBe('drafted')
    void t.c.commit()
    await t.settle()
    expect(t.api.putDraft).not.toHaveBeenCalled()
    expect(t.api.commit).toHaveBeenCalledTimes(1)
  })

  it('typing during a commit is stored on the new rev afterwards', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    expect(t.c.state).toBe('committing')
    t.edit({ title: 'AB' }) // while the commit is out
    expect(t.c.state).toBe('committing')
    await t.answerCommit({ rev: 'revC' })
    // The pause has not passed yet, so the new text waits for it.
    expect(t.c.state).toBe('dirty')
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[1].input.baseRev).toBe('revC')
    expect(t.puts()[1].input.meta.title).toBe('AB')
    await t.answerPut()
    expect(t.c.state).toBe('drafted')
    // That was autosave: it does not commit again.
    expect(t.api.commit).toHaveBeenCalledTimes(1)
  })

  // The commit renamed the page and the server rewrote a link in its own text
  // (`textRev` is the rev the sent text stands for, `rev` the file after the
  // rewrite). The editor still holds the old link: its next store is based on
  // `textRev`, so the server makes the rewrite again on top of the typing.
  it('typing during a commit that rewrote links stores on textRev, not on the rewritten rev', async () => {
    const t = setup()
    t.edit({ title: '新', body: '[上](原标题.md "回到上面")\n', bodyTyped: true })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    t.edit({ body: '[上](原标题.md "回到上面")\n又写了一句\n' }) // while the commit is out
    await t.answerCommit({ rev: 'revW', textRev: 'revT', path: '新.md', body: '[上](新.md "回到上面")\n' })
    await vi.advanceTimersByTimeAsync(1500)
    const next = t.puts()[1].input
    expect(next.baseRev).toBe('revT')
    expect(next.body).toBe('[上](原标题.md "回到上面")\n又写了一句\n')
    // The editor is not replaced: the typing is the person's.
    expect(t.onExternalChange).not.toHaveBeenCalled()
    await t.answerPut()
    expect(t.c.state).toBe('drafted')
    // Committed on textRev, the file holds both: the server rebased it.
    void t.c.commit()
    await t.settle()
    expect(t.api.commit).toHaveBeenCalledTimes(2)
    await t.answerCommit({ rev: 'revX', textRev: 'revX', body: '[上](新.md "回到上面")\n又写了一句\n' })
    expect(t.c.page.body).toBe('[上](新.md "回到上面")\n又写了一句\n')
    // Then the editor's text and the file are the server's, and the next store is on rev again.
    t.edit({ body: '[上](新.md "回到上面")\n又写了一句\n三\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[2].input.baseRev).toBe('revX')
  })

  it('without typing, a commit that rewrote links shows the server text and saves on its rev', async () => {
    const t = setup()
    t.edit({ title: '新', body: '[上](原标题.md "回到上面")\n', bodyTyped: true })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    const rewritten = { rev: 'revW', textRev: 'revT', path: '新.md', body: '[上](新.md "回到上面")\n' }
    await t.answerCommit(rewritten)
    expect(t.c.state).toBe('saved')
    expect(t.onExternalChange).toHaveBeenCalledTimes(1)
    expect(t.onExternalChange.mock.calls[0][0]).toMatchObject({ rev: 'revW', path: '新.md', body: rewritten.body })
    // The editor now shows the server's text (PageEditor's reload): typing is on revW.
    t.setContent({ body: undefined, bodyTyped: undefined })
    t.edit({ title: '新二' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[1].input).toMatchObject({ baseRev: 'revW', body: '[上](新.md "回到上面")\n' })
  })

  it('typing during a commit and undoing it again leaves the committed file as it is', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    t.edit({ title: 'AB' })
    t.setContent({ title: 'A' })
    t.c.markDirty()
    await t.answerCommit()
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    expect(t.api.deleteDraft).not.toHaveBeenCalled()
    expect(t.c.state).toBe('saved')
  })
})

// The server merged what was sent with what somebody else saved (docs/api.md, "Merging on save"). Whole sequences of
// it are in mergeWorld.test.ts.
describe('a save the server merged', () => {
  const start = page({ meta: { id: ID, title: 'T', status: 'open' }, body: 'one\n\ntwo\n' })
  const opts = { page: start, draftFields: { title: 'T', tags: [] } }
  const file = { rev: 'revM', textRev: 'revT', merged: true as const }

  it('text typed meanwhile goes out on the text that was sent, and nothing on screen changes', async () => {
    const t = setup(opts)
    t.edit({ body: 'one\n\ntwo, mine\n' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    t.edit({ body: 'one\n\ntwo, mine too\n' })
    await t.answerCommit({
      ...file,
      meta: { id: ID, title: 'T', status: 'closed' },
      body: 'one, theirs\n\ntwo, mine\n',
    })
    expect(t.onExternalChange).not.toHaveBeenCalled()
    // What the header shows goes with the text too, so that nobody sends it back as their own.
    expect(t.c.page.meta.status).toBe('open')
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[1].input).toMatchObject({
      baseRev: 'revT',
      meta: { status: 'open' },
      body: 'one\n\ntwo, mine too\n',
    })
  })

  it('with nothing typed the merged page is shown, and what follows is on it', async () => {
    const t = setup(opts)
    t.edit({ body: 'one\n\ntwo, mine\n' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    await t.answerCommit({ ...file, body: 'one, theirs\n\ntwo, mine\n' })
    expect(t.onExternalChange).toHaveBeenCalledTimes(1)
    expect(t.onExternalChange.mock.calls[0][0]).toMatchObject({ rev: 'revM', merged: true })
    t.setContent({ body: undefined })
    t.edit({ title: 'T2' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[1].input).toMatchObject({ baseRev: 'revM', body: 'one, theirs\n\ntwo, mine\n' })
  })

  it('the icon set while text is on an older rev moves the file on, not the text', async () => {
    const t = setup(opts)
    t.edit({ body: 'one\n\ntwo, mine\n' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    t.edit({ body: 'one\n\ntwo, mine too\n' })
    const merged = page({ ...file, meta: start.meta, body: 'one, theirs\n\ntwo, mine\n' })
    await t.answerCommit(merged)
    const saved = { ...merged, rev: 'revI', meta: { ...start.meta, icon: 'x' } }
    await t.c.rebaseOnto(saved, { kind: 'keys', keys: ['icon'] })
    expect(t.c.page.meta.icon).toBe('x')
    await vi.advanceTimersByTimeAsync(1500)
    // On revI it would take the other person's line out again.
    expect(t.puts()[1].input).toMatchObject({ baseRev: 'revT', body: 'one\n\ntwo, mine too\n' })
    expect('icon' in t.puts()[1].input.meta).toBe(false)
  })

  it('what is typed while the delete of an emptied draft is out goes on from the file it was typed on', async () => {
    const t = setup(opts)
    t.edit({ body: 'one\n\ntwo\n\nthree, mine\n' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut()
    t.edit({ body: 'one\n\ntwo\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.api.deleteDraft).toHaveBeenCalledTimes(1)
    t.edit({ body: 'one\n\ntwo, mine\n' })
    const put = t.puts()[0].input
    const theirs = page({ rev: 'revX', meta: start.meta, body: 'one, theirs\n\ntwo\n' })
    const draft = serverDraft({ version: 'ver2', baseRev: put.baseRev, meta: put.meta, body: put.body, stale: true })
    t.last('delete').reject(new ApiError(409, 'conflict', '', theirs, undefined, draft))
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.puts()[1].input).toMatchObject({ prev: 'ver2', baseRev: 'rev1', body: 'one\n\ntwo, mine\n' })
  })

  it('an icon that is in the file already is no change of a text on an older rev, also when others wrote besides', async () => {
    const t = setup({ ...opts, draftFields: { title: 'T', tags: [], others: { status: 'open' } } })
    const theirs = 'one, theirs\n\ntwo\n'
    const saved = page({ rev: 'revI', meta: { ...start.meta, icon: 'x' }, body: theirs })
    await t.c.rebaseOnto(saved, { kind: 'keys', keys: ['icon'] })
    // The header being edited takes the icon, as the session does it.
    t.edit({ body: 'one\n\ntwo, mine\n', others: { status: 'open', icon: 'x' } })
    void t.c.flush()
    await t.settle()
    const get = t.calls.find((x) => x.kind === 'get')
    if (get?.kind === 'get') get.reject(new ApiError(0, 'network', ''))
    await vi.advanceTimersByTimeAsync(5000)
    expect(t.puts()[0].input.baseRev).toBe('rev1')
    expect('icon' in t.puts()[0].input.meta).toBe(false)
  })

  // The server applied my draft, and somebody took just my paragraph out again: the file is what it was when I began.
  describe('a draft that was committed, and the page is back at the rev it was typed on', () => {
    const mine = 'one\n\ntwo\n\nthree, mine\n'
    const typed = 'one\n\ntwo, mine\n\nthree, mine\n'
    const done = { version: 'ver1', rev: 'revD', textRev: 'revD' }
    const gone = (t: ReturnType<typeof setup>, over: Partial<Page> = {}) =>
      t.last('put').reject(new ApiError(409, 'conflict', '', { ...start, ...over }, undefined, null))
    const stored = async () => {
      const t = setup(opts)
      t.edit({ body: mine })
      await vi.advanceTimersByTimeAsync(1500)
      await t.answerPut()
      t.edit({ body: typed })
      await vi.advanceTimersByTimeAsync(1500)
      return t
    }

    it('what is typed on goes out on the text that was committed, so the paragraph stays out', async () => {
      const t = await stored()
      gone(t, { committed: done })
      await vi.advanceTimersByTimeAsync(1500)
      expect(t.onConflict).not.toHaveBeenCalled()
      expect(t.puts()[2].input).toMatchObject({ prev: '', baseRev: 'revD', body: typed })
    })

    it('also when the file is an older text of mine', async () => {
      const t = setup(opts)
      t.edit({ body: 'one\n\ntwo, mine\n' })
      await vi.advanceTimersByTimeAsync(1500)
      await t.answerPut()
      t.edit({ body: typed })
      await vi.advanceTimersByTimeAsync(1500)
      await t.answerPut()
      t.edit({ body: `${typed}\nfour, mine\n` })
      await vi.advanceTimersByTimeAsync(1500)
      gone(t, { rev: 'revO', body: 'one\n\ntwo, mine\n', committed: { ...done, version: 'ver2' } })
      await vi.advanceTimersByTimeAsync(1500)
      expect(t.puts()[3].input.baseRev).toBe('revD')
    })

    it('a server that does not remember what became of the draft: the person is asked', async () => {
      const t = await stored()
      gone(t)
      await vi.advanceTimersByTimeAsync(1500)
      expect(t.puts()).toHaveLength(2)
      expect(t.onConflict).toHaveBeenCalledTimes(1)
    })

    it('a store that was never answered, and was committed: the person is asked', async () => {
      const t = setup(opts)
      t.edit({ body: mine })
      await vi.advanceTimersByTimeAsync(1500)
      const version = `ver7.${t.puts()[0].input.mark}`
      t.last('put').reject(new ApiError(0, 'network', ''))
      t.edit({ body: typed })
      await vi.advanceTimersByTimeAsync(5000)
      t.last('get').resolve({ ...start, committed: { ...done, version } })
      await vi.advanceTimersByTimeAsync(1500)
      expect(t.puts()).toHaveLength(1)
      expect(t.onConflict).toHaveBeenCalledTimes(1)
    })
  })

  it('a draft that may have been in the file already is asked about, and kept only by choice', async () => {
    const t = setup(opts)
    const mine = 'one\n\ntwo\n\nthree, mine\n'
    t.edit({ body: mine })
    await vi.advanceTimersByTimeAsync(1500)
    // The file is at the very rev it was typed on, and the draft is stale all the same.
    await t.answerPut({ stale: true })
    t.last('get').resolve(afterStore(t.puts()[0], 'ver1', start))
    await t.settle()
    expect(t.onConflict).toHaveBeenCalledTimes(1)
    expect(t.puts()).toHaveLength(1)
    expect(t.puts()[0].input.chosen).toBeUndefined()
    void t.c.keepMine()
    await t.settle()
    expect(t.puts()[1].input).toMatchObject({ prev: 'ver1', baseRev: 'rev1', body: mine, chosen: true })
    // Never answered, and it did not land: the choice was made.
    t.last('put').reject(new ApiError(0, 'network', ''))
    await t.settle()
    void t.c.retry()
    await t.settle()
    t.last('get').resolve(afterStore(t.puts()[0], 'ver1', start))
    await t.settle()
    expect(t.onConflict).toHaveBeenCalledTimes(1)
    expect(t.puts()[2].input.chosen).toBe(true)
    await t.answerPut()
    // It counts for that text only.
    t.edit({ body: `${mine}\nfour\n` })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[3].input.chosen).toBeUndefined()
  })

  it('text that cannot be merged after all is asked about once, not sent again and again', async () => {
    const t = setup(opts)
    t.edit({ body: 'one\n\ntwo, mine\n' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    t.edit({ body: 'one, mine\n\ntwo, mine\n' })
    const merged = page({ ...file, meta: start.meta, body: 'one, theirs\n\ntwo, mine\n' })
    await t.answerCommit(merged)
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ stale: true })
    t.last('get').resolve(afterStore(t.puts()[1], 'ver9', merged))
    await t.settle()
    expect(t.onConflict).toHaveBeenCalledTimes(1)
    expect(t.onConflict.mock.calls[0][0]).toMatchObject({ kind: 'file', theirs: { body: merged.body } })
    expect(t.puts()).toHaveLength(2)
  })
})

describe('unchanged content is never sent', () => {
  it('opening a page and leaving sends nothing', async () => {
    const t = setup()
    await t.c.detach()
    expect(t.calls).toHaveLength(0)
    expect(t.read).not.toHaveBeenCalled()
  })

  it('opening a page that has a server draft and leaving without typing sends nothing either', async () => {
    const t = setup({ draft: serverDraft() })
    await t.c.detach()
    expect(t.calls).toHaveLength(0)
  })

  it('a change that is undone before the store sends nothing', async () => {
    const t = setup()
    t.edit({ title: '改了' })
    t.edit({ title: '原标题' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.calls).toHaveLength(0)
    expect(t.c.state).toBe('saved')
  })

  it('a change stored and then undone deletes the draft, so the server cannot commit the undone text', async () => {
    const t = setup()
    t.edit({ title: '改了' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut()
    t.edit({ title: '原标题' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.api.deleteDraft).toHaveBeenCalledTimes(1)
    t.last('delete').resolve()
    await t.settle()
    expect(t.c.state).toBe('saved')
    // Leaving now has nothing to commit.
    await t.c.detach()
    expect(t.api.commit).not.toHaveBeenCalled()
  })

  it('a body edited and restored to the normalized form of the original sends nothing', async () => {
    const t = setup({ normalizeBody: (s) => s.replace(/^\* /gm, '- ') })
    t.edit({ body: '- 一\n- 二\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.calls).toHaveLength(0)
    expect(t.c.state).toBe('saved')
  })

  it('whitespace around title and tags is not a change', async () => {
    const t = setup()
    t.edit({ title: '  原标题 ', tags: [' 甲', '甲'] })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.calls).toHaveLength(0)
  })

  it('a title-only edit sends the original body string unchanged', async () => {
    const t = setup()
    t.edit({ title: '新标题' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[0].input.body).toBe('* 一\n* 二\n')
  })

  it('text equal to the server draft it was opened on sends nothing', async () => {
    const t = setup({ draft: serverDraft(), draftFields: { title: '草稿标题' } })
    t.setContent({ body: '草稿正文\n' })
    t.c.markDirty()
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.calls).toHaveLength(0)
    expect(t.c.state).toBe('drafted')
  })
})

describe('a page opened on its server draft', () => {
  it('builds the next draft on the draft, keeping its header fields', async () => {
    const draft = serverDraft({ meta: { id: ID, title: '草稿标题', zeta: { n: 1 }, created: '2026-01-01' } })
    const t = setup({ draft, draftFields: { title: '草稿标题', tags: [] } })
    t.edit({ body: '又改了\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[0].input).toEqual({
      prev: 'ver0',
      mark: expect.stringMatching(/^[a-z0-9]{8}-1$/),
      baseRev: 'rev1',
      meta: draft.meta,
      body: '又改了\n',
    })
  })

  it('text brought back to the file while the server holds another draft deletes that draft', async () => {
    const t = setup({ draft: serverDraft(), draftFields: { title: '草稿标题' } })
    t.setContent({ title: '原标题', tags: ['甲'], body: '* 一\n* 二\n' })
    t.c.markDirty()
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.api.deleteDraft).toHaveBeenCalledTimes(1)
    expect(t.api.putDraft).not.toHaveBeenCalled()
  })
})

describe('stale: the file moved on', () => {
  const theirs = () =>
    page({ rev: 'revX', meta: { id: ID, title: '别人的标题', created: '2026-01-01' }, body: '别人写的\n' })

  async function stale() {
    const t = setup()
    t.edit({ title: '我的标题', body: '我写的\n' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ stale: true, version: 'verS' })
    expect(t.api.getPage).toHaveBeenCalledTimes(1)
    t.last('get').resolve(afterStore(t.puts()[0], 'verS', theirs()))
    await t.settle()
    return t
  }

  it('a stale store fetches the file and raises a conflict with both versions; the text is kept', async () => {
    const t = await stale()
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict).toHaveBeenCalledTimes(1)
    const info = t.onConflict.mock.calls[0][0]
    expect(info.kind).toBe('file')
    expect(info.theirs.body).toBe('别人写的\n')
    expect(info.mine).toMatchObject({ title: '我的标题', body: '我写的\n' })
    // Typing on does not talk to the server.
    t.edit({ body: '我又写了一点\n' })
    await vi.advanceTimersByTimeAsync(5000)
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    expect(t.c.state).toBe('conflict')
  })

  it('keep mine stores the draft again on the file rev; then it can be committed', async () => {
    const t = await stale()
    void t.c.keepMine()
    await t.settle()
    expect(t.api.putDraft).toHaveBeenCalledTimes(2)
    expect(t.puts()[1].input.baseRev).toBe('revX')
    expect(t.puts()[1].input.body).toBe('我写的\n')
    expect(t.puts()[1].input.meta.title).toBe('我的标题')
    await t.answerPut()
    expect(t.c.state).toBe('drafted')
    void t.c.commit()
    await t.settle()
    expect(t.api.commit).toHaveBeenCalledTimes(1)
  })

  it('keep mine sends what the dialog showed as mine: an untouched body stays the one on screen', async () => {
    const t = setup()
    t.edit({ title: '我的标题' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ stale: true, version: 'verS' })
    t.last('get').resolve(afterStore(t.puts()[0], 'verS', theirs()))
    await t.settle()
    void t.c.keepMine()
    await t.settle()
    // The editor still shows the body the person had; "mine" is not half theirs.
    expect(t.puts()[1].input.body).toBe(t.puts()[0].input.body)
    expect(t.puts()[1].input.body).not.toBe('别人写的\n')
    expect(t.puts()[1].input.baseRev).toBe('revX')
  })

  it('take theirs deletes the draft and shows the file', async () => {
    const t = await stale()
    let shown!: Page
    t.c.useTheirs((p) => (shown = p))
    expect(shown.rev).toBe('revX')
    expect(t.c.page.rev).toBe('revX')
    expect(t.c.hasUnsaved()).toBe(false)
    await t.settle()
    expect(t.api.deleteDraft).toHaveBeenCalledTimes(1)
    // The delete names the file rev the controller holds, so the server can refuse a stale belief.
    expect(t.api.deleteDraft.mock.calls[0][2]).toBe('revX')
    t.last('delete').resolve()
    await t.settle()
    expect(t.c.state).toBe('saved')
    // Later edits are stored against the new rev.
    t.setContent({ title: '别人的标题', tags: [] })
    t.edit({ title: '别人的标题，我补一句' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[1].input.baseRev).toBe('revX')
  })

  it('a 409 from commit is the same conflict', async () => {
    const t = setup({ draft: serverDraft() })
    // The editor shows the draft it was opened on.
    t.setContent({ title: '草稿标题', body: '草稿正文\n' })
    void t.c.commit()
    await t.settle()
    t.last('commit').reject(
      new ApiError(409, 'conflict', '页面已被修改', theirs(), undefined, serverDraft({ stale: true })),
    )
    await t.settle()
    expect(t.c.state).toBe('conflict')
    const info = t.onConflict.mock.calls[0][0]
    expect(info.kind).toBe('file')
    expect(info.theirs.rev).toBe('revX')
    expect(info.mine).toMatchObject({ title: '草稿标题', body: '草稿正文\n' })
  })

  it('a conflict found after the page was left waits for the next visit and does not call into the page', async () => {
    const t = setup()
    t.edit({ title: '离开前写的' })
    const done = t.c.detach()
    await t.settle()
    await t.answerPut({ stale: true })
    t.last('get').resolve(theirs())
    await done
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.api.commit).not.toHaveBeenCalled()
  })
})

describe('every request names the draft it means', () => {
  const other = (over: Partial<PageDraft> = {}) =>
    serverDraft({
      version: 'verOther',
      meta: { id: ID, title: '别处的标题', created: '2026-01-01' },
      body: '别处的正文\n',
      ...over,
    })
  const refused = (draft: PageDraft | null, current: Page) =>
    new ApiError(409, 'conflict', '草稿不是这一份', current, undefined, draft)

  it('a store carries "" while there is no draft, then the version it got back', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[0].input.prev).toBe('')
    await t.answerPut({ version: 'verA' })
    t.edit({ title: 'AB' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[1].input.prev).toBe('verA')
  })

  it('a commit carries the version of the draft it means', async () => {
    const t = setup()
    t.edit({ title: 'A' })
    void t.c.commit()
    await t.settle()
    await t.answerPut({ version: 'verA' })
    expect(t.last('commit').version).toBe('verA')
  })

  it('a delete carries the version it removes', async () => {
    const t = setup()
    t.edit({ title: '改了' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'verA' })
    t.edit({ title: '原标题' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.last('delete').version).toBe('verA')
  })

  // The sequence that used to end in a wiped file: our draft was committed by
  // the server, another device then committed X, and "save version" was pressed.
  it('commit refused, draft gone, the file is something else: a conflict, never "saved"', async () => {
    const t = setup()
    t.edit({ title: '我的', body: '我的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'verA' })
    void t.c.commit()
    await t.settle()
    const x = page({ rev: 'revX', meta: { id: ID, title: '另一台设备', created: '2026-01-01' }, body: 'X 的字\n' })
    t.last('commit').reject(refused(null, x))
    await t.settle()
    expect(t.c.state).toBe('conflict')
    expect(t.onCommitted).not.toHaveBeenCalled()
    const info = t.onConflict.mock.calls[0][0]
    expect(info.kind).toBe('file')
    expect(info.theirs.body).toBe('X 的字\n')
    expect(info.mine).toMatchObject({ title: '我的', body: '我的字\n' })
    // Keeping mine stores on X's rev, replacing nothing blindly: prev is "" (no draft there).
    void t.c.keepMine()
    await t.settle()
    expect(t.puts()[1].input).toMatchObject({ prev: '', baseRev: 'revX', body: '我的字\n' })
  })

  it('commit refused, draft gone, the file is exactly our draft: it was committed already, saved', async () => {
    const t = setup()
    t.edit({ title: '我的', body: '我的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    const stored = t.puts()[0].input
    await t.answerPut({ version: 'verA' })
    void t.c.commit()
    await t.settle()
    t.last('commit').reject(refused(null, page({ rev: 'revS', meta: stored.meta, body: stored.body })))
    await t.settle()
    expect(t.c.state).toBe('saved')
    expect(t.c.page.rev).toBe('revS')
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.onCommitted).toHaveBeenCalledTimes(1)
  })

  it('commit refused because another draft is there: a conflict between my text and that draft', async () => {
    const t = setup()
    t.edit({ title: '我的', body: '我的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'verA' })
    void t.c.commit()
    await t.settle()
    t.last('commit').reject(refused(other(), page()))
    await t.settle()
    const info = t.onConflict.mock.calls[0][0]
    expect(info.kind).toBe('draft')
    expect(info.fileMeta).toBeDefined()
    expect(info.mine.title).toBe('我的')
    expect(info.theirs.meta.title).toBe('别处的标题')
    // Keep mine replaces that draft: the store names it.
    void t.c.keepMine()
    await t.settle()
    expect(t.puts()[1].input.prev).toBe('verOther')
  })

  it('a store refused because another device stored a draft: nothing is stored, the text stays, a conflict with that draft', async () => {
    const t = setup()
    t.edit({ title: '这边的字' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('put').reject(refused(other(), page()))
    await t.settle()
    expect(t.c.state).toBe('conflict')
    expect(t.c.hasUnsaved()).toBe(true)
    const info = t.onConflict.mock.calls[0][0]
    expect(info.kind).toBe('draft')
    expect(info.mine.title).toBe('这边的字')
    expect(info.draft?.version).toBe('verOther')
    // Leaving now commits nothing: the other draft is not ours to commit.
    await t.c.detach()
    expect(t.api.commit).not.toHaveBeenCalled()
  })

  it('a store refused with no draft there, the file being our last draft (past the maximum draft age): re-based and stored again, no dialog', async () => {
    const t = setup()
    t.edit({ title: '第一版' })
    await vi.advanceTimersByTimeAsync(1500)
    const first = t.puts()[0].input
    await t.answerPut({ version: 'verA' })
    t.edit({ title: '第二版' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[1].input.prev).toBe('verA')
    t.last('put').reject(refused(null, page({ rev: 'revS', meta: first.meta, body: first.body })))
    await t.settle()
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.onCommitted).toHaveBeenCalledTimes(1)
    expect(t.puts()).toHaveLength(3)
    expect(t.puts()[2].input).toMatchObject({ prev: '', baseRev: 'revS' })
    expect(t.puts()[2].input.meta.title).toBe('第二版')
    await t.answerPut()
    expect(t.c.state).toBe('drafted')
  })

  it('a store refused with no draft there, the file being something else: a conflict, the text kept', async () => {
    const t = setup()
    t.edit({ title: '第一版' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'verA' })
    t.edit({ title: '第二版' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('put').reject(
      refused(null, page({ rev: 'revX', meta: { id: ID, title: '别人', created: '2026-01-01' }, body: '别人的字\n' })),
    )
    await t.settle()
    expect(t.c.state).toBe('conflict')
    expect(t.onCommitted).not.toHaveBeenCalled()
    expect(t.onConflict.mock.calls[0][0]).toMatchObject({ kind: 'file', mine: { title: '第二版' } })
    expect(t.c.hasUnsaved()).toBe(true)
  })

  it('a store refused with no draft there and the file unchanged (deleted elsewhere, or committed by a server that has restarted): asked', async () => {
    const t = setup({ draft: serverDraft() })
    t.setContent({ title: '草稿标题', body: '草稿正文\n' })
    t.edit({ title: '又改了' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('put').reject(refused(null, page()))
    await t.settle()
    // Stored on the file, what somebody took out of a committed draft would be back.
    expect(t.onConflict).toHaveBeenCalledTimes(1)
    void t.c.keepMine()
    await t.settle()
    expect(t.puts()).toHaveLength(2)
    expect(t.puts()[1].input.prev).toBe('')
  })

  it('a notice that another tab stored a draft, arriving while a request is out, is acted on afterwards', async () => {
    const t = setup()
    t.edit({ title: '这边' })
    await vi.advanceTimersByTimeAsync(1500)
    t.c.noticeExternalDraft('verOther')
    await t.settle()
    expect(t.api.getPage).not.toHaveBeenCalled()
    await t.answerPut({ version: 'verA' })
    await t.settle()
    expect(t.api.getPage).toHaveBeenCalledTimes(1)
    // Our text was confirmed as the server's draft and nothing is unsaved. The server
    // replaces a draft only for a request that names its version, so the other tab
    // had ours in front of it: what is there now succeeds it, and is shown.
    const fresh = page({ draft: other() })
    t.last('get').resolve(fresh)
    await t.settle()
    expect(t.onExternalChange).toHaveBeenCalledWith(fresh)
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.c.state).toBe('drafted')
  })

  it('a notice that another tab committed, arriving while a request is out, is acted on afterwards', async () => {
    const t = setup({ draft: serverDraft() })
    void t.c.commit()
    await t.settle()
    t.c.noticeExternalSave('revElse')
    await t.settle()
    expect(t.api.getPage).not.toHaveBeenCalled()
    await t.answerCommit({ rev: 'revC' })
    await t.settle()
    expect(t.api.getPage).toHaveBeenCalledTimes(1)
  })
})

describe('a store whose answer was lost', () => {
  const lostFirst = async () => {
    const t = setup()
    t.edit({ title: '第一版', body: '第一版的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    const sent = t.puts()[0].input
    t.last('put').reject(new ApiError(0, 'network', '')) // it landed, but we never heard
    await t.settle()
    return { t, sent }
  }

  it('retrying meets a draft that is our own text: adopt its version, no conflict', async () => {
    const { t, sent } = await lostFirst()
    void t.c.retry()
    await t.settle()
    // Nothing new is sent first: the server is asked what it holds.
    expect(t.puts()).toHaveLength(1)
    t.last('get').resolve(
      page({ draft: serverDraft({ version: 'verLanded', baseRev: sent.baseRev, meta: sent.meta, body: sent.body }) }),
    )
    await t.settle()
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.c.state).toBe('drafted')
    // The next store replaces that version.
    t.edit({ title: '第二版' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts().at(-1)!.input.prev).toBe('verLanded')
  })

  it("...but a draft that differs in the header, with the same body, is another person's and a conflict", async () => {
    const { t, sent } = await lostFirst()
    void t.c.retry()
    await t.settle()
    t.last('get').resolve(
      page({
        draft: serverDraft({
          version: 'verOther',
          baseRev: sent.baseRev,
          meta: { ...sent.meta, title: '别处的标题' },
          body: sent.body,
        }),
      }),
    )
    await t.settle()
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict.mock.calls[0][0].kind).toBe('draft')
  })

  // After a store whose answer was lost, nothing new is sent before the server is asked what
  // it holds: here it committed that store (it is the file now), and the newer text goes on top.
  it('more typing, the server committed the lost draft: asked first, the file is our own text, re-based, no dialog', async () => {
    const { t, sent } = await lostFirst()
    t.edit({ title: '第二版', body: '第二版的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()).toHaveLength(1)
    t.last('get').resolve(page({ rev: 'revS', meta: sent.meta, body: sent.body }))
    await t.settle()
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.c.state).not.toBe('conflict')
    expect(t.puts()).toHaveLength(2)
    expect(t.puts()[1].input).toMatchObject({ prev: '', baseRev: 'revS', body: '第二版的字\n' })
    expect(t.onCommitted).toHaveBeenCalledTimes(1)
    await t.answerPut()
    expect(t.c.state).toBe('drafted')
    expect(t.c.hasUnsaved()).toBe(false)
  })

  it('...but a file that is not what was sent is a conflict, even with the same body', async () => {
    const { t, sent } = await lostFirst()
    t.edit({ title: '第二版', body: '第二版的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('get').resolve(page({ rev: 'revX', meta: { ...sent.meta, title: '别人改的标题' }, body: sent.body }))
    await t.settle()
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict.mock.calls[0][0].kind).toBe('file')
  })

  // A 200 `stale: true` still happens (the file changed from outside after we looked); then the file is
  // looked at, and it is a conflict unless it is our own text.
  it('a store answered stale (the file changed from outside) is a conflict with the text kept', async () => {
    const t = setup()
    t.edit({ title: '我的' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'verS', stale: true })
    t.last('get').resolve(afterStore(t.puts()[0], 'verS', page({ rev: 'revX', body: '别人改的\n' })))
    await t.settle()
    expect(t.c.state).toBe('conflict')
  })

  it('with a draft known, a lost store that was then committed: the file the server shows is ours', async () => {
    const t = setup()
    t.edit({ title: '一', body: '一的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'verA' })
    t.edit({ title: '二', body: '二的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    const second = t.puts()[1].input
    expect(second.prev).toBe('verA')
    t.last('put').reject(new ApiError(0, 'network', '')) // landed, unheard
    await t.settle()
    t.edit({ title: '三', body: '三的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    // Asked first; the sweeper committed the second text meanwhile.
    expect(t.puts()).toHaveLength(2)
    t.last('get').resolve(page({ rev: 'revS', meta: second.meta, body: second.body }))
    await t.settle()
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.puts()[2].input).toMatchObject({ prev: '', baseRev: 'revS', body: '三的字\n' })
  })

  it('undoing back to the file while a store is unconfirmed asks the server, and deletes the draft of ours that is there, with its version', async () => {
    const { t, sent } = await lostFirst()
    t.setContent({ title: '原标题', body: '* 一\n* 二\n' })
    t.c.markDirty()
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.api.getPage).toHaveBeenCalledTimes(1)
    t.last('get').resolve(
      page({ draft: serverDraft({ version: 'verLanded', baseRev: sent.baseRev, meta: sent.meta, body: sent.body }) }),
    )
    await t.settle()
    expect(t.api.deleteDraft).toHaveBeenCalledTimes(1)
    expect(t.last('delete').version).toBe('verLanded')
    t.last('delete').resolve()
    await t.settle()
    expect(t.c.state).toBe('saved')
    expect(t.onConflict).not.toHaveBeenCalled()
  })

  it('undoing back while a store is unconfirmed, and the server has already committed it: the file is re-based and the undo is stored', async () => {
    const { t, sent } = await lostFirst()
    t.setContent({ title: '原标题', body: '* 一\n* 二\n' })
    t.c.markDirty()
    await vi.advanceTimersByTimeAsync(1500)
    t.last('get').resolve(page({ rev: 'revS', meta: sent.meta, body: sent.body }))
    await t.settle()
    expect(t.puts()).toHaveLength(2)
    expect(t.puts()[1].input).toMatchObject({ prev: '', baseRev: 'revS', body: '* 一\n* 二\n' })
  })

  it('with nothing unconfirmed, undoing back to the file sends nothing, as before', async () => {
    const t = setup()
    t.edit({ title: '改了' })
    t.edit({ title: '原标题' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.calls).toHaveLength(0)
  })
})

describe('a slow answer to "what does the server have?"', () => {
  it('is dropped when the person typed and a store succeeded since: it never overwrites newer state', async () => {
    const t = setup({ draft: serverDraft() })
    t.setContent({ title: '草稿标题', body: '草稿正文\n' })
    t.c.noticeExternalDraft(null) // another tab deleted the draft: the question goes out
    await t.settle()
    expect(t.api.getPage).toHaveBeenCalledTimes(1)
    t.edit({ title: '我又写了' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'verMine' })
    expect(t.c.state).toBe('drafted')
    // The old answer: no draft, the file.
    t.last('get').resolve(page())
    await t.settle()
    expect(t.onExternalChange).not.toHaveBeenCalled()
    expect(t.c.state).toBe('drafted')
  })

  it('is dropped when the person typed meanwhile, even before anything was sent', async () => {
    const t = setup()
    t.c.noticeExternalSave('revElse')
    await t.settle()
    t.edit({ title: '正在写' })
    t.last('get').resolve(page({ rev: 'revElse', body: '别处的\n' }))
    await t.settle()
    expect(t.onExternalChange).not.toHaveBeenCalled()
    expect(t.c.page.rev).toBe('rev1')
  })

  it('still applies when nothing happened since it was asked', async () => {
    const t = setup()
    t.c.noticeExternalSave('revElse')
    await t.settle()
    t.last('get').resolve(page({ rev: 'revElse' }))
    await t.settle()
    expect(t.onExternalChange).toHaveBeenCalledTimes(1)
  })
})

describe('a versioned delete the server refuses because the draft is gone', () => {
  const refused = (current: Page) => new ApiError(409, 'conflict', '草稿已经没有了', current, undefined, null)
  const X = { title: '原标题', body: '* 一\n* 二\n' }
  const yFile = (sent: { meta: PageDraft['meta']; body: string }) =>
    page({ rev: 'revY', meta: sent.meta, body: sent.body })

  // Type Y, stored as draft V1, the server commits V1 on its own (we are not
  // told), then the text is undone back to X: the file keeps Y.
  async function sweptThenUndone() {
    const t = setup()
    t.edit({ title: 'Y', body: 'Y 的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    const sent = t.puts()[0].input
    await t.answerPut({ version: 'verV1' })
    t.setContent(X)
    t.c.markDirty()
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.last('delete').version).toBe('verV1')
    return { t, sent }
  }

  it('is never "saved" on its own: the file holds our older text, so the undone text is stored on top of it', async () => {
    const { t, sent } = await sweptThenUndone()
    t.last('delete').reject(refused(yFile(sent)))
    await t.settle()
    expect(t.c.state).not.toBe('saved')
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.c.page.rev).toBe('revY')
    expect(t.puts()).toHaveLength(2)
    expect(t.puts()[1].input).toMatchObject({ prev: '', baseRev: 'revY', body: '* 一\n* 二\n' })
    expect(t.puts()[1].input.meta.title).toBe('原标题')
    await t.answerPut()
    expect(t.c.state).toBe('drafted')
    expect(t.onCommitted).toHaveBeenCalledTimes(1)
  })

  it('is "saved" when the file has not moved and is exactly the editor\'s text', async () => {
    const { t } = await sweptThenUndone()
    t.last('delete').reject(refused(page()))
    await t.settle()
    expect(t.c.state).toBe('saved')
    expect(t.c.page.rev).toBe('rev1')
    expect(t.puts()).toHaveLength(1)
  })

  it('is a file conflict when the file is something else', async () => {
    const { t } = await sweptThenUndone()
    t.last('delete').reject(
      refused(page({ rev: 'revZ', body: '别人写的\n', meta: { id: ID, title: '别人', created: '2026-01-01' } })),
    )
    await t.settle()
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict.mock.calls[0][0]).toMatchObject({ kind: 'file', mine: { title: '原标题' } })
  })

  it('variant: a store was lost, the text is undone; the draft that landed is ours and is committed before the delete: stored on top, not saved', async () => {
    const t = setup()
    t.edit({ title: 'Y', body: 'Y 的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    const sent = t.puts()[0].input
    t.last('put').reject(new ApiError(0, 'network', ''))
    await t.settle()
    t.setContent(X)
    t.c.markDirty()
    await vi.advanceTimersByTimeAsync(1500)
    // The page is asked what it holds: our draft (version known now).
    t.last('get').resolve(
      page({ draft: serverDraft({ version: 'verLanded', baseRev: sent.baseRev, meta: sent.meta, body: sent.body }) }),
    )
    await t.settle()
    expect(t.last('delete').version).toBe('verLanded')
    // The sweep lands between that answer and the delete.
    t.last('delete').reject(refused(yFile(sent)))
    await t.settle()
    expect(t.c.state).not.toBe('saved')
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.puts()[1].input).toMatchObject({ prev: '', baseRev: 'revY', body: '* 一\n* 二\n' })
  })

  it('variant: the draft was confirmed, the sweep landed, then a store was lost and the text undone: still not "saved"', async () => {
    const t = setup()
    t.edit({ title: 'Y', body: 'Y 的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    const first = t.puts()[0].input
    await t.answerPut({ version: 'verA' })
    t.edit({ title: 'Z', body: 'Z 的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('put').reject(new ApiError(0, 'network', ''))
    await t.settle()
    t.setContent(X)
    t.c.markDirty()
    await vi.advanceTimersByTimeAsync(1500)
    // The lost store makes the server be asked first: its draft is gone, the file is the first text.
    t.last('get').resolve(yFile(first))
    await t.settle()
    expect(t.c.state).not.toBe('saved')
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.puts().at(-1)!.input).toMatchObject({ prev: '', baseRev: 'revY', body: '* 一\n* 二\n' })
  })

  it('after "take theirs" what was discarded is no longer ours: a delete refused with that text in the file is a file conflict', async () => {
    const t = setup({ draft: serverDraft({ baseRev: 'revOld', stale: true }) })
    t.c.enterConflict(
      {
        kind: 'file',
        theirs: page({ rev: 'revT' }),
        mine: { title: '草稿标题', subtitle: '', source: [], tags: [], body: '草稿正文\n' },
      },
      false,
    )
    t.c.useTheirs(() => {})
    await t.settle()
    expect(t.last('delete').version).toBe('ver0')
    t.last('delete').reject(refused(page({ rev: 'revC', meta: serverDraft().meta, body: '草稿正文\n' })))
    await t.settle()
    expect(t.c.state).toBe('conflict')
    expect(t.puts()).toHaveLength(0)
  })
})

describe('failures at each step, and recovery', () => {
  it('a failed draft store keeps the text, reports it, and retries on demand', async () => {
    const t = setup()
    t.edit({ title: '新' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('put').reject(new ApiError(0, 'network', '无法连接到服务器'))
    await t.settle()
    expect(t.c.state).toBe('error')
    expect(t.c.hasUnsaved()).toBe(true)
    void t.c.retry()
    await t.settle()
    // The failed store may have landed: the server is asked before anything is sent again.
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    t.last('get').resolve(page())
    await t.settle()
    expect(t.api.putDraft).toHaveBeenCalledTimes(2)
    expect(t.c.state).toBe('storing')
    expect(t.puts()[1].input.baseRev).toBe('rev1')
    await t.answerPut()
    expect(t.c.state).toBe('drafted')
  })

  it('typing again after a failure retries by itself at the next pause', async () => {
    const t = setup()
    t.edit({ title: '新' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('put').reject(new ApiError(0, 'network', ''))
    await t.settle()
    t.edit({ title: '新的' })
    expect(t.c.state).toBe('dirty')
    await vi.advanceTimersByTimeAsync(1500)
    // The attempt at the next pause is the question about what the server holds.
    expect(t.api.getPage).toHaveBeenCalledTimes(1)
    t.last('get').resolve(page())
    await t.settle()
    expect(t.api.putDraft).toHaveBeenCalledTimes(2)
  })

  it('coming back online goes on after a failure, first with the question what the server holds', async () => {
    const t = setup()
    t.edit({ title: '新' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('put').reject(new ApiError(500, 'internal', '坏了'))
    await t.settle()
    t.c.noticeOnline()
    await t.settle()
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    t.edit({ title: '新的' })
    await vi.advanceTimersByTimeAsync(1500)
    // A 500 may have landed too: the next step is the question, then the store.
    t.last('get').resolve(page())
    await t.settle()
    t.last('put').reject(new ApiError(0, 'network', ''))
    await t.settle()
    t.c.noticeOnline()
    await t.settle()
    // Online again: the question first, then the store.
    expect(t.api.getPage).toHaveBeenCalledTimes(2)
    t.last('get').resolve(page())
    await t.settle()
    expect(t.api.putDraft).toHaveBeenCalledTimes(3)
  })

  it('a failed commit leaves the draft on the server and retries the commit', async () => {
    const t = setup()
    t.edit({ title: '新' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    t.last('commit').reject(new ApiError(0, 'network', ''))
    await t.settle()
    expect(t.c.state).toBe('error')
    expect(t.c.hasUnsaved()).toBe(false)
    void t.c.retry()
    await t.settle()
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    expect(t.api.commit).toHaveBeenCalledTimes(2)
    await t.answerCommit()
    expect(t.c.state).toBe('saved')
  })

  it('a "save version" whose draft store failed is repeated whole by retry: the store, then the commit', async () => {
    const t = setup()
    t.edit({ title: '新' })
    void t.c.commit()
    await t.settle()
    t.last('put').reject(new ApiError(0, 'network', ''))
    await t.settle()
    expect(t.c.state).toBe('error')
    expect(t.api.commit).not.toHaveBeenCalled()
    void t.c.retry()
    await t.settle()
    t.last('get').resolve(page())
    await t.settle()
    await t.answerPut()
    expect(t.api.commit).toHaveBeenCalledTimes(1)
    await t.answerCommit()
    expect(t.c.state).toBe('saved')
  })

  it('typing after a failed commit does not turn the next autosave into a commit', async () => {
    const t = setup()
    t.edit({ title: '新' })
    void t.c.commit()
    await t.settle()
    await t.answerPut()
    t.last('commit').reject(new ApiError(0, 'network', ''))
    await t.settle()
    t.edit({ title: '新的' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut()
    expect(t.api.commit).toHaveBeenCalledTimes(1)
    expect(t.c.state).toBe('drafted')
  })

  it('a failed delete of an undone draft is retried before anything else', async () => {
    const t = setup()
    t.edit({ title: '改了' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut()
    t.edit({ title: '原标题' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('delete').reject(new ApiError(0, 'network', ''))
    await t.settle()
    expect(t.c.state).toBe('error')
    void t.c.retry()
    await t.settle()
    expect(t.api.deleteDraft).toHaveBeenCalledTimes(2)
    t.last('delete').resolve()
    await t.settle()
    expect(t.c.state).toBe('saved')
  })

  it('a failure fetching the file after a stale answer is retried from the store', async () => {
    const t = setup()
    t.edit({ title: '我的' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ stale: true })
    t.last('get').reject(new ApiError(0, 'network', ''))
    await t.settle()
    expect(t.c.state).toBe('error')
    void t.c.retry()
    await t.settle()
    expect(t.api.putDraft).toHaveBeenCalledTimes(2)
  })

  it('an editor that cannot be serialized ends in the error state instead of throwing', async () => {
    const t = setup()
    t.read.mockImplementation(() => {
      throw new Error('no Markdown form for block node "x"')
    })
    t.edit({ title: '新' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.c.state).toBe('error')
    expect(t.calls).toHaveLength(0)
  })
})

describe('signed out in the middle of editing', () => {
  it('a 401 is an error with the text kept; leaving afterwards sends nothing more', async () => {
    const t = setup()
    t.edit({ title: '写到一半' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('put').reject(new ApiError(401, 'unauthenticated', '登录已失效'))
    await t.settle()
    expect(t.c.state).toBe('error')
    expect((t.c.getSnapshot().error as ApiError).status).toBe(401)
    expect(t.c.hasUnsaved()).toBe(true)
    // The app sends the person to the sign-in page, which unmounts the editor.
    await t.c.detach()
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    expect(t.api.commit).not.toHaveBeenCalled()
  })

  it('a 401 on commit is an error too, and the stored draft stays on the server', async () => {
    const t = setup({ draft: serverDraft() })
    void t.c.commit()
    await t.settle()
    t.last('commit').reject(new ApiError(401, 'unauthenticated', ''))
    await t.settle()
    expect(t.c.state).toBe('error')
    expect(t.api.deleteDraft).not.toHaveBeenCalled()
  })
})

describe('leaving the page', () => {
  it('commits what was typed: the store, then the commit, from the content captured at once', async () => {
    const t = setup()
    t.edit({ title: '离开前改的' })
    const done = t.c.detach()
    // The editor is gone from now on; the controller must not read it again.
    t.read.mockImplementation(() => {
      throw new Error('editor destroyed')
    })
    await t.settle()
    expect(t.puts()[0].input.meta.title).toBe('离开前改的')
    await t.answerPut()
    expect(t.api.commit).toHaveBeenCalledTimes(1)
    await t.answerCommit()
    await done
    expect(t.c.state).toBe('saved')
    expect(t.onCommitted).toHaveBeenCalledTimes(1)
  })

  it('with the draft already stored, only commits', async () => {
    const t = setup()
    t.edit({ title: '改' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut()
    const done = t.c.detach()
    await t.settle()
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    await t.answerCommit()
    await done
  })

  it('while a store is out with more typed behind it, stores the rest from the captured text and commits', async () => {
    const t = setup()
    t.edit({ title: '一' })
    await vi.advanceTimersByTimeAsync(1500)
    t.edit({ title: '二' })
    const done = t.c.detach()
    t.read.mockImplementation(() => {
      throw new Error('editor destroyed')
    })
    await t.answerPut()
    expect(t.puts()[1].input.meta.title).toBe('二')
    await t.answerPut()
    expect(t.api.commit).toHaveBeenCalledTimes(1)
    await t.answerCommit()
    await done
  })

  it('a commit that fails after the page is gone leaves the draft on the server for its own commit', async () => {
    const t = setup()
    t.edit({ title: '改' })
    const done = t.c.detach()
    await t.settle()
    await t.answerPut()
    t.last('commit').reject(new ApiError(0, 'network', ''))
    await done
    expect(t.c.state).toBe('error')
    expect(t.onConflict).not.toHaveBeenCalled()
  })

  it('typed and undone: nothing is committed', async () => {
    const t = setup()
    t.edit({ title: '改了' })
    t.edit({ title: '原标题' })
    await t.c.detach()
    expect(t.calls).toHaveLength(0)
  })

  it('discard drops unsaved changes for good, even through a later detach', async () => {
    const t = setup()
    t.edit({ title: '要删掉的页面' })
    t.c.discard()
    await t.c.detach()
    await vi.advanceTimersByTimeAsync(5000)
    expect(t.calls).toHaveLength(0)
  })

  it('suspend then attach resumes autosave (a failed delete keeps the page alive)', async () => {
    const t = setup()
    t.edit({ title: '删除失败的页面' })
    t.c.suspend()
    await vi.advanceTimersByTimeAsync(5000)
    expect(t.calls).toHaveLength(0)
    t.c.attach()
    t.c.markDirty()
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
  })
})

describe('the tab is hidden or closed', () => {
  it('stores unsaved content with keepalive, once, and does not commit', async () => {
    const t = setup()
    t.edit({ title: '切走了' })
    t.c.flushKeepalive()
    t.c.flushKeepalive()
    await t.settle()
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    expect(t.puts()[0].keepalive).toBe(true)
    await t.answerPut()
    await vi.advanceTimersByTimeAsync(3000)
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
    expect(t.api.commit).not.toHaveBeenCalled()
  })

  it('with nothing unsaved sends nothing', () => {
    const t = setup()
    t.c.flushKeepalive()
    expect(t.calls).toHaveLength(0)
  })

  it('while a store is out, the next one goes with keepalive', async () => {
    const t = setup()
    t.edit({ title: '一' })
    await vi.advanceTimersByTimeAsync(1500)
    t.edit({ title: '二' })
    t.c.flushKeepalive()
    await t.answerPut()
    expect(t.puts()[1].keepalive).toBe(true)
  })
})

describe('two tabs on one page', () => {
  it('another tab committed and this one has nothing unsaved: it reloads what the server has', async () => {
    const t = setup()
    t.c.noticeExternalSave('rev1') // its own rev: nothing new
    await t.settle()
    expect(t.api.getPage).not.toHaveBeenCalled()
    t.c.noticeExternalSave('rev2')
    await t.settle()
    const fresh = page({ rev: 'rev2', body: '另一个标签页写的\n' })
    t.last('get').resolve(fresh)
    await t.settle()
    expect(t.onExternalChange).toHaveBeenCalledWith(fresh)
    expect(t.c.page.rev).toBe('rev2')
    expect(t.c.state).toBe('saved')
  })

  it('another tab committed and this one has unsaved text: it stores now and meets the conflict', async () => {
    const t = setup()
    t.edit({ title: '这边的字' })
    t.c.noticeExternalSave('rev2')
    await t.settle()
    expect(t.onExternalChange).not.toHaveBeenCalled()
    expect(t.puts()).toHaveLength(1)
    expect(t.puts()[0].input.baseRev).toBe('rev1')
    await t.answerPut({ stale: true })
    t.last('get').resolve(
      page({ rev: 'rev2', body: '那边的字\n', meta: { id: ID, title: '那边的标题', created: '2026-01-01' } }),
    )
    await t.settle()
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict).toHaveBeenCalledTimes(1)
  })

  it('the other tab stored a draft and this one has nothing unsaved: it shows that draft', async () => {
    const t = setup()
    t.c.noticeExternalDraft('v9')
    await t.settle()
    const fresh = page({ draft: serverDraft({ version: 'v9', updated: 'u9' }) })
    t.last('get').resolve(fresh)
    await t.settle()
    expect(t.onExternalChange).toHaveBeenCalledWith(fresh)
    expect(t.c.state).toBe('drafted')
  })

  it("the other tab stored a draft and this one has unsaved text: both are the person's, so they choose", async () => {
    const t = setup()
    t.edit({ title: '这边的字' })
    t.c.noticeExternalDraft('v9')
    await t.settle()
    t.last('get').resolve(
      page({
        draft: serverDraft({
          version: 'v9',
          updated: 'u9',
          meta: { id: ID, title: '那边的字', created: '2026-01-01' },
          body: '那边\n',
        }),
      }),
    )
    await t.settle()
    expect(t.c.state).toBe('conflict')
    const info = t.onConflict.mock.calls[0][0]
    expect(info.kind).toBe('draft')
    expect(info.mine.title).toBe('这边的字')
    expect(info.theirs.meta.title).toBe('那边的字')
  })

  it("keeping mine replaces the other tab's draft; taking theirs adopts it", async () => {
    const mk = async () => {
      const t = setup()
      t.edit({ title: '这边的字' })
      t.c.noticeExternalDraft('v9')
      await t.settle()
      t.last('get').resolve(
        page({
          draft: serverDraft({
            version: 'v9',
            updated: 'u9',
            meta: { id: ID, title: '那边的字', created: '2026-01-01' },
            body: '那边\n',
          }),
        }),
      )
      await t.settle()
      return t
    }
    const a = await mk()
    void a.c.keepMine()
    await a.settle()
    expect(a.puts()[0].input.meta.title).toBe('这边的字')
    await a.answerPut()
    expect(a.c.state).toBe('drafted')

    const b = await mk()
    let shown!: Page
    b.c.useTheirs((p) => (shown = p))
    expect(shown.meta.title).toBe('那边的字')
    expect(b.c.state).toBe('drafted')
    expect(b.c.hasUnsaved()).toBe(false)
    expect(b.api.putDraft).not.toHaveBeenCalled()
  })

  it('a draft announcement for the draft it already knows is ignored', async () => {
    const t = setup({ draft: serverDraft({ version: 'ver0', updated: 'u0' }) })
    t.c.noticeExternalDraft('ver0')
    await t.settle()
    expect(t.api.getPage).not.toHaveBeenCalled()
  })
})

describe('opening in a conflict', () => {
  const theirs = () => page({ rev: 'revX', body: '别人改的\n' })

  it('enterConflict puts the controller in the conflict state and keeping mine stores on the file rev', async () => {
    const t = setup()
    const mine = { title: '原标题', subtitle: '', source: [], tags: [] as string[], body: '我的\n' }
    t.c.enterConflict({ kind: 'file', theirs: theirs(), mine }, true)
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict).toHaveBeenCalledWith({ kind: 'file', theirs: theirs(), mine })
    t.setContent({ body: '我的\n' })
    void t.c.keepMine()
    await t.settle()
    expect(t.puts()[0].input).toMatchObject({ baseRev: 'revX', body: '我的\n' })
  })

  it("a server draft that is stale is the person's text; taking the file deletes it", async () => {
    const t = setup({ draft: serverDraft({ baseRev: 'revOld', stale: true }) })
    t.c.enterConflict(
      {
        kind: 'file',
        theirs: theirs(),
        mine: { title: '草稿标题', subtitle: '', source: [], tags: [], body: '草稿正文\n' },
      },
      false,
    )
    t.c.useTheirs(() => {})
    await t.settle()
    expect(t.api.deleteDraft).toHaveBeenCalledTimes(1)
  })

  it("two unrelated drafts, the server's stale: after the choice the file is weighed as well", async () => {
    const t = setup({ draft: serverDraft({ baseRev: 'revOld', stale: true }) })
    const info: ConflictInfo = {
      kind: 'draft',
      theirs: page({ meta: { id: ID, title: '草稿标题' }, body: '草稿正文\n' }),
      mine: { title: '本地', subtitle: '', source: [], tags: [], body: '本地正文\n' },
      draft: {
        version: 'ver0',
        baseRev: 'revOld',
        meta: { id: ID, title: '草稿标题' },
        body: '草稿正文\n',
        updated: 'u0',
      },
      after: theirs(),
    }
    t.c.enterConflict(info, true)
    expect(t.onConflict).toHaveBeenCalledTimes(1)
    void t.c.keepMine()
    // Not stored yet: the file still has a say.
    expect(t.api.putDraft).not.toHaveBeenCalled()
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict).toHaveBeenCalledTimes(2)
    const second = t.onConflict.mock.calls[1][0]
    expect(second.kind).toBe('file')
    expect(second.theirs.rev).toBe('revX')
    expect(second.mine.body).toBe('本地正文\n')
  })
})

describe('flushAllSaves', () => {
  it('stores the unsaved text of every open editor', async () => {
    const t = setup()
    t.edit({ title: '退出登录前' })
    void flushAllSaves()
    await t.settle()
    expect(t.api.putDraft).toHaveBeenCalledTimes(1)
  })
})

describe('tags and scalars as the server serves them', () => {
  it('shows a tag written as a single string, and a numeric or boolean title as text', () => {
    expect(fieldsOf({ id: 'X', tags: '栀子', title: 2026, subtitle: true })).toEqual({
      title: '2026',
      subtitle: 'true',
      source: [],
      tags: ['栀子'],
    })
    expect(fieldsOf({ id: 'X', tags: ['a', null, 7, 'b'] })).toEqual({
      title: '',
      subtitle: '',
      source: [],
      tags: ['a', 'b'],
    })
    expect(fieldsOf({ id: 'X', tags: '' }).tags).toEqual([])
    expect(fieldsOf({ id: 'X', title: null, subtitle: { a: 1 } })).toMatchObject({ title: '', subtitle: '' })
  })

  it('a string tag is not lost when another tag is added', async () => {
    const p = page({ meta: { id: ID, title: '标', tags: '栀子' } })
    const t = setup({ page: p, draftFields: { title: '标', tags: ['栀子'] } })
    t.edit({ tags: ['栀子', 'x'] })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[0].input.meta.tags).toEqual(['栀子', 'x'])
  })

  it('a string tag untouched is sent back as the string', async () => {
    const p = page({ meta: { id: ID, title: '标', tags: '栀子' } })
    const t = setup({ page: p, draftFields: { title: '标', tags: ['栀子'] } })
    t.edit({ title: '新标' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[0].input.meta.tags).toBe('栀子')
  })

  it('non-text entries of a tag list survive an edit of the tags, after the edited ones', () => {
    const meta = { id: 'X', tags: ['a', null, 7, 'b'] }
    const out = applyFields(
      meta,
      { title: '', subtitle: '', source: [], tags: ['b', 'c'] },
      { title: false, subtitle: false, source: false, tags: true },
    )
    expect(out.tags).toEqual(['b', 'c', null, 7])
    // Removing every text tag leaves the rest rather than deleting the key.
    expect(
      applyFields(
        meta,
        { title: '', subtitle: '', source: [], tags: [] },
        { title: false, subtitle: false, source: false, tags: true },
      ).tags,
    ).toEqual([null, 7])
    expect(
      'tags' in
        applyFields(
          { id: 'X', tags: ['a'] },
          { title: '', subtitle: '', source: [], tags: [] },
          { title: false, subtitle: false, source: false, tags: true },
        ),
    ).toBe(false)
  })

  it('a numeric title is rewritten only if the person changes it', async () => {
    const p = page({ meta: { id: ID, title: 2026, created: 'c' } })
    const t = setup({ page: p, draftFields: { title: '2026', tags: [] } })
    t.edit({ body: '改正文\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[0].input.meta.title).toBe(2026)
    await t.answerPut()
    t.edit({ title: '二〇二六' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[1].input.meta.title).toBe('二〇二六')
  })
})

describe('header handling', () => {
  it('sends unknown fields back exactly as received (the server decides their order)', async () => {
    const p = page({
      meta: { id: ID, title: '标', zeta: { a: 1 }, series: '冬季', created: '2026-01-01', alpha: [1, 2] },
    })
    const t = setup({ page: p, draftFields: { title: '标', tags: [] } })
    t.edit({ title: '改标题' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[0].input.meta).toEqual({
      id: ID,
      title: '改标题',
      zeta: { a: 1 },
      series: '冬季',
      created: '2026-01-01',
      alpha: [1, 2],
    })
  })

  it('an untitled page stays untitled: no title key, never an empty string', async () => {
    const p = page({ meta: { id: ID, created: '2026-11-21' }, body: '一句话\n' })
    const t = setup({ page: p, draftFields: { title: '', tags: [] } })
    t.edit({ body: '一句话，加一点\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect('title' in t.puts()[0].input.meta).toBe(false)
    expect('subtitle' in t.puts()[0].input.meta).toBe(false)
    expect(t.puts()[0].input.meta).toEqual({ id: ID, created: '2026-11-21' })
  })

  it('clearing a title removes the key', () => {
    const out = applyFields(
      { id: 'X', title: '甲', subtitle: '乙', created: 'c' },
      { title: '', subtitle: '乙', source: [], tags: [] },
      { title: true, subtitle: false, source: false, tags: false },
    )
    expect(out).toEqual({ id: 'X', subtitle: '乙', created: 'c' })
  })

  it('a field that was absent is added when the person fills it in', () => {
    const base = { id: 'X', created: 'c', series: 's' }
    const a = applyFields(
      base,
      { title: 'T', subtitle: 'S', source: [], tags: ['t'] },
      { title: true, subtitle: true, source: false, tags: true },
    )
    expect(a).toEqual({ id: 'X', created: 'c', series: 's', title: 'T', subtitle: 'S', tags: ['t'] })
  })

  it('never touches header values the person did not edit, whatever their type', async () => {
    const odd = page({
      meta: { id: ID, title: 5, subtitle: ['x'], tags: ['a', 'a', 7], weird: { n: null } },
      body: 'b\n',
    })
    // Shown as: title "5", no subtitle, tags ["a","a"].
    const t = setup({ page: odd, draftFields: { title: '5', subtitle: '', tags: ['a', 'a'] } })
    t.edit({ title: '5' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.calls).toHaveLength(0)
    t.edit({ body: '改了\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[0].input.meta).toEqual(odd.meta)
  })

  it('writes only the field that changed: others keep their served values', async () => {
    const odd = page({ meta: { id: ID, title: 5, tags: ['a', 'a'] } })
    const t = setup({ page: odd, draftFields: { title: '5', subtitle: '', tags: ['a', 'a'] } })
    t.edit({ subtitle: '新副标题' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[0].input.meta).toEqual({ id: ID, title: 5, tags: ['a', 'a'], subtitle: '新副标题' })
  })

  it('cleanFields trims, flattens newlines and de-duplicates tags', () => {
    expect(cleanFields({ title: ' 甲\n乙 ', subtitle: '', source: [' 书\n名 '], tags: [' a ', 'a', '', 'b'] })).toEqual(
      {
        title: '甲 乙',
        subtitle: '',
        source: ['书 名'],
        tags: ['a', 'b'],
      },
    )
  })

  it('sameContent ignores key order and an id or created one side leaves out, nothing else', () => {
    const a = { meta: { id: 'X', title: 't', tags: ['a'], created: 'c' }, body: 'b' }
    expect(sameContent(a, { meta: { tags: ['a'], title: 't' }, body: 'b' })).toBe(true)
    expect(sameContent(a, { meta: { id: 'X', title: 't', tags: ['b'], created: 'c' }, body: 'b' })).toBe(false)
    expect(sameContent(a, { meta: a.meta, body: 'b\n' })).toBe(false)
  })
})

describe('a rev from an answer is adopted only if the content is what the controller believes', () => {
  it('a move that changes nothing is only a new path: no request, the rev stays', async () => {
    const t = setup()
    t.c.adopt(page({ path: 'x/a.md', folder: 'x' }))
    await t.settle()
    expect(t.calls).toHaveLength(0)
    expect(t.c.page.folder).toBe('x')
    expect(t.c.page.rev).toBe('rev1')
  })

  it("a move whose answer has another rev (the page was changed meanwhile) is not adopted: with nothing typed the server's page is fetched and shown", async () => {
    const t = setup()
    t.c.adopt(page({ rev: 'revB', body: '另一台设备写的\n', path: 'x/a.md', folder: 'x' }))
    await t.settle()
    expect(t.c.page.rev).toBe('rev1')
    expect(t.api.getPage).toHaveBeenCalledTimes(1)
    const fresh = page({ rev: 'revB', body: '另一台设备写的\n' })
    t.last('get').resolve(fresh)
    await t.settle()
    expect(t.onExternalChange).toHaveBeenCalledWith(fresh)
    expect(t.c.page.rev).toBe('revB')
  })

  it('...and with text typed it goes through the one decision: a file conflict, not a quiet re-base', async () => {
    const t = setup()
    t.edit({ title: '我在写' })
    t.c.adopt(page({ rev: 'revB', body: '另一台设备写的\n' }))
    await t.settle()
    // The typed text is stored at once, on the rev it has: the server says stale, and the file is looked at.
    await t.answerPut({ stale: true, version: 'verS' })
    t.last('get').resolve(afterStore(t.puts()[0], 'verS', page({ rev: 'revB', body: '另一台设备写的\n' })))
    await t.settle()
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict.mock.calls[0][0].kind).toBe('file')
  })
})

describe('what counts as ours', () => {
  const refused = (draft: PageDraft | null, current: Page) =>
    new ApiError(409, 'conflict', '', current, undefined, draft)

  it('a long offline stretch sends nothing new and ours does not grow: one store is outstanding, then the question, which fails too', async () => {
    const t = setup()
    t.edit({ title: '第一版', body: '第一版的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    const first = t.puts()[0].input
    t.last('put').reject(new ApiError(0, 'network', '')) // landed, unheard
    await t.settle()
    for (let i = 0; i < 300; i++) {
      t.edit({ title: `第${i}次`, body: `${i}\n` })
      await vi.advanceTimersByTimeAsync(31_000)
      t.last('get').reject(new ApiError(0, 'network', ''))
      await t.settle()
    }
    expect(t.puts()).toHaveLength(1)
    expect((t.c as unknown as { ours: unknown[] }).ours.length).toBeLessThan(3)
    // Back online: the server is asked, shows the first store as its draft (ours), the newest text goes up.
    t.c.noticeOnline()
    await t.settle()
    t.last('get').resolve(
      page({
        draft: serverDraft({ version: 'verLanded', baseRev: first.baseRev, meta: first.meta, body: first.body }),
      }),
    )
    await t.settle()
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.puts()[1].input.prev).toBe('verLanded')
  })

  it('retries back off while offline (1 s, 2 s, 4 s … up to 30 s) and going online resumes at once', async () => {
    const t = setup()
    t.edit({ title: '一' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('put').reject(new ApiError(0, 'network', ''))
    await t.settle()
    const asks = () => t.api.getPage.mock.calls.length
    // Second failure: the next attempt waits 2 s, then 4 s, however often the person types.
    t.edit({ title: '二' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('get').reject(new ApiError(0, 'network', ''))
    await t.settle()
    const before = asks()
    t.edit({ title: '三' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(asks()).toBe(before)
    await vi.advanceTimersByTimeAsync(1000)
    expect(asks()).toBe(before + 1)
    t.last('get').reject(new ApiError(0, 'network', ''))
    await t.settle()
    // Coming back online does not wait for the backoff.
    t.c.noticeOnline()
    await t.settle()
    expect(asks()).toBe(before + 2)
  })

  it('if the list ever reached its cap it is not used: the answer is a conflict dialog, never a silent adoption', async () => {
    const t = setup()
    t.edit({ title: '第一版', body: '第一版的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    const first = t.puts()[0].input
    // The cap is unreachable in use; fill the list to see what the guard does.
    const inner = t.c as unknown as { ours: { baseRev: string; digest: string }[]; oursFull: boolean }
    for (let i = 0; i < 520; i++) inner.ours.push({ baseRev: 'rev1', digest: `x${i}` })
    inner.oursFull = true
    t.last('put').reject(new ApiError(0, 'network', ''))
    await t.settle()
    t.edit({ title: '最后', body: '最后\n' })
    await vi.advanceTimersByTimeAsync(1500)
    t.last('get').resolve(
      page({
        draft: serverDraft({ version: 'verLanded', baseRev: first.baseRev, meta: first.meta, body: first.body }),
      }),
    )
    await t.settle()
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict.mock.calls[0][0].kind).toBe('draft')
  })

  it('taking another draft makes it ours: the server committing it is then our own text, not a file conflict', async () => {
    const t = setup()
    t.edit({ title: '我的', body: '我的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    const other = serverDraft({
      version: 'verOther',
      meta: { id: ID, title: '别处', created: '2026-01-01' },
      body: '别处的字\n',
    })
    t.last('put').reject(refused(other, page()))
    await t.settle()
    expect(t.onConflict.mock.calls[0][0].kind).toBe('draft')
    t.c.useTheirs(() => {})
    await t.settle()
    // The server commits that draft; the next store is refused with the file being it.
    t.setContent({ title: '别处', body: '别处的字，我接着写\n' })
    t.c.markDirty()
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts().at(-1)!.input.prev).toBe('verOther')
    t.last('put').reject(refused(null, page({ rev: 'revC', meta: other.meta, body: other.body })))
    await t.settle()
    expect(t.onConflict).toHaveBeenCalledTimes(1)
    expect(t.c.state).not.toBe('conflict')
    expect(t.puts().at(-1)!.input).toMatchObject({ prev: '', baseRev: 'revC' })
  })

  it('what was given up is not ours: after "take theirs" a file that holds that text is a conflict', async () => {
    const t = setup()
    t.edit({ title: '我的', body: '我的字\n' })
    await vi.advanceTimersByTimeAsync(1500)
    const mine = t.puts()[0].input
    t.last('put').reject(
      refused(null, page({ rev: 'revB', body: '别人的\n', meta: { id: ID, title: '别人', created: '2026-01-01' } })),
    )
    await t.settle()
    expect(t.c.state).toBe('conflict')
    t.c.useTheirs(() => {})
    await t.settle()
    t.setContent({ title: '别人', body: '别人的\n' })
    t.c.markDirty()
    t.edit({ body: '又写了\n' })
    await vi.advanceTimersByTimeAsync(1500)
    // The other device now writes the text that was given up.
    t.last('put').reject(refused(null, page({ rev: 'revC', meta: mine.meta, body: mine.body })))
    await t.settle()
    expect(t.c.state).toBe('conflict')
  })
})

// The icon picker and a field rename change the file's header on the server; the editor then takes the new file as its
// base (`rebaseOnto`). Only when that action is all that changed: anything else is someone else's edit, met like any
// other (a conflict, or the page shown afresh), never written over.
describe('an action of the person changed the header on the server', () => {
  const other = '别人写的\n'
  // The file after another device changed the body (rev2), then this tab's action changed the header (rev3).
  const withIcon = (over: Partial<Page> = {}) =>
    page({ rev: 'rev3', meta: { ...page().meta, icon: '🌷', color: 'pink' }, ...over })
  const renamed = (over: Partial<Page> = {}) =>
    page({
      rev: 'rev3',
      meta: { id: ID, title: '原标题', season: '冬季', created: '2026-01-01', tags: ['甲'] },
      ...over,
    })

  const withCover = (over: Partial<Page> = {}) =>
    page({ rev: 'rev3', meta: { ...page().meta, cover: '/assets/01JD3K8Q7Z/sea-3f9a1c2b.jpg' }, ...over })

  for (const [name, saved, change] of [
    ['the icon picker', withIcon, { kind: 'keys', keys: ['icon', 'color'] }],
    ['the cover picker', withCover, { kind: 'keys', keys: ['cover'] }],
    ['a field rename', renamed, { kind: 'rename', from: 'series', to: 'season' }],
  ] as const) {
    describe(name, () => {
      it('after a body change elsewhere, with text typed here: a conflict, never an overwrite', async () => {
        const t = setup()
        t.edit({ body: '我写的\n' })
        await t.c.rebaseOnto(saved({ body: other }), change)
        await vi.advanceTimersByTimeAsync(1500)
        // Whatever is stored is stored on the file this tab knows, never on the one it has not seen.
        for (const p of t.puts()) expect(p.input.baseRev).toBe('rev1')
        if (t.puts().length) await t.answerPut({ stale: true, version: 'verS' })
        if (t.calls.some((x) => x.kind === 'get')) {
          t.last('get').resolve(afterStore(t.puts()[0], 'verS', saved({ body: other })))
          await t.settle()
        }
        expect(t.c.state).toBe('conflict')
        expect(t.onConflict).toHaveBeenCalledTimes(1)
        expect(t.onConflict.mock.calls[0][0].theirs.body).toBe(other)
      })

      it('after a body change elsewhere, with nothing typed: the page as the server has it is shown', async () => {
        const t = setup()
        await t.c.rebaseOnto(saved({ body: other }), change)
        await t.settle()
        expect(t.api.putDraft).not.toHaveBeenCalled()
        t.last('get').resolve(saved({ body: other }))
        await t.settle()
        expect(t.onExternalChange).toHaveBeenCalledTimes(1)
        expect(t.onExternalChange.mock.calls[0][0].body).toBe(other)
        // Typing now is typing on the page shown.
        t.edit({ body: `${other}我又写了\n` })
        await vi.advanceTimersByTimeAsync(1500)
        expect(t.puts()[0].input).toMatchObject({ baseRev: 'rev3', body: `${other}我又写了\n` })
      })

      it('after a header change elsewhere: not taken as the action', async () => {
        const t = setup()
        t.edit({ body: '我写的\n' })
        const theirs = saved()
        await t.c.rebaseOnto({ ...theirs, meta: { ...theirs.meta, title: '别人的标题' } }, change)
        await vi.advanceTimersByTimeAsync(1500)
        for (const p of t.puts()) expect(p.input.baseRev).toBe('rev1')
      })

      it('with nothing else changed: the new file is the base, and typing stores on it', async () => {
        const t = setup()
        t.edit({ body: '我写的\n' })
        await t.c.rebaseOnto(saved(), change)
        await vi.advanceTimersByTimeAsync(1500)
        expect(t.puts()).toHaveLength(1)
        expect(t.puts()[0].input).toMatchObject({ baseRev: 'rev3', meta: saved().meta, body: '我写的\n' })
        expect(t.onConflict).not.toHaveBeenCalled()
      })
    })
  }

  // The person's store was on its way when the rename landed: the server kept it as a stale draft, and the controller
  // met the renamed file as a conflict before the editor heard of the rename. That conflict is the person's own action:
  // it is settled on the renamed file, and the old key is never written back.
  it('a store in flight when the rename landed: no conflict is left, and the old key is not written back', async () => {
    const t = setup({ draftFields: { others: { series: '冬季' } } })
    t.edit({ body: '我写的\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[0].input.meta.series).toBe('冬季')
    await t.answerPut({ stale: true, version: 'verS' })
    t.last('get').resolve(afterStore(t.puts()[0], 'verS', renamed()))
    await t.settle()
    // The editor takes the rename (PageEditor renames the key in the header being edited), then rebases.
    t.setContent({ others: { season: '冬季' } })
    await t.c.rebaseOnto(afterStore(t.puts()[0], 'verS', renamed()), { kind: 'rename', from: 'series', to: 'season' })
    expect(t.c.state).not.toBe('conflict')
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()).toHaveLength(2)
    const sent = t.puts()[1].input
    expect(sent).toMatchObject({ baseRev: 'rev3', prev: 'verS', body: '我写的\n' })
    expect(sent.meta.season).toBe('冬季')
    expect('series' in sent.meta).toBe(false)
  })

  it('a store in flight while someone else also changed the body: the conflict stays', async () => {
    const t = setup()
    t.edit({ body: '我写的\n' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ stale: true, version: 'verS' })
    t.last('get').resolve(afterStore(t.puts()[0], 'verS', renamed({ body: other })))
    await t.settle()
    expect(t.c.state).toBe('conflict')
    await t.c.rebaseOnto(afterStore(t.puts()[0], 'verS', renamed({ body: other })), {
      kind: 'rename',
      from: 'series',
      to: 'season',
    })
    expect(t.c.state).toBe('conflict')
  })
})

describe('headerChangedBy: the announced keys and nothing else', () => {
  const before = { id: ID, title: '甲', icon: '🌷', cover: '/a.png' }
  it('a change of only the announced keys, a key added or removed included', () => {
    expect(headerChangedBy(before, { ...before, cover: '/b.png' }, { kind: 'keys', keys: ['cover'] })).toBe(true)
    const { cover: _c, ...without } = before
    void _c
    expect(headerChangedBy(before, without, { kind: 'keys', keys: ['cover'] })).toBe(true)
    expect(headerChangedBy(without, before, { kind: 'keys', keys: ['cover'] })).toBe(true)
    expect(
      headerChangedBy(before, { ...before, icon: '🌊', color: 'blue' }, { kind: 'keys', keys: ['icon', 'color'] }),
    ).toBe(true)
  })
  it('any other key changed with them is not the action', () => {
    expect(headerChangedBy(before, { ...before, cover: '/b.png', icon: '🌊' }, { kind: 'keys', keys: ['cover'] })).toBe(
      false,
    )
    expect(
      headerChangedBy(before, { ...before, icon: '🌊', cover: '/b.png' }, { kind: 'keys', keys: ['icon', 'color'] }),
    ).toBe(false)
    expect(
      headerChangedBy(before, { ...before, title: '乙', cover: '/b.png' }, { kind: 'keys', keys: ['cover'] }),
    ).toBe(false)
  })
})

// A cover is set from its dialog with a save of the header alone, while the person may be typing: the typing is never
// part of that save, and is neither lost nor shown again from the server. Only the announced keys count as the
// person's action: any other key changed meanwhile is someone else's edit.
describe('a cover set while the page is being edited', () => {
  const cover = '/assets/01JD3K8Q7Z/sea-3f9a1c2b.jpg'
  const coverChange = { kind: 'keys', keys: ['cover'] } as const
  const withCover = (from: Page, over: Partial<Page> = {}): Page => ({
    ...from,
    rev: 'rev3',
    meta: { ...from.meta, cover },
    ...over,
  })

  it('while typing: no conflict, nothing shown afresh, and the typed text is stored on the new file', async () => {
    const t = setup()
    t.edit({ body: '我写的\n' })
    expect(await t.c.rebaseOnto(withCover(page()), coverChange)).toBe(false)
    expect(t.c.state).toBe('dirty')
    expect(t.c.hasUnsaved()).toBe(true)
    expect(t.c.page.meta.cover).toBe(cover)
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()).toHaveLength(1)
    expect(t.puts()[0].input).toMatchObject({ baseRev: 'rev3', body: '我写的\n' })
    expect(t.puts()[0].input.meta.cover).toBe(cover)
    await t.answerPut()
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.onExternalChange).not.toHaveBeenCalled()
    expect(t.calls.some((x) => x.kind === 'get')).toBe(false)
  })

  it('a removed cover is removed the same way', async () => {
    const t = setup({ page: withCover(page(), { rev: 'rev1' }) })
    t.edit({ body: '我写的\n' })
    await t.c.rebaseOnto(page({ rev: 'rev3' }), coverChange)
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[0].input.baseRev).toBe('rev3')
    expect('cover' in t.puts()[0].input.meta).toBe(false)
    expect(t.onConflict).not.toHaveBeenCalled()
  })

  it('another header key changed elsewhere at the same time: a conflict, never an overwrite', async () => {
    const t = setup()
    t.edit({ body: '我写的\n' })
    const theirs = withCover(page(), { meta: { ...page().meta, cover, icon: '🌊' } })
    await t.c.rebaseOnto(theirs, coverChange)
    await vi.advanceTimersByTimeAsync(1500)
    for (const p of t.puts()) expect(p.input.baseRev).toBe('rev1')
    await t.answerPut({ stale: true, version: 'verS' })
    t.last('get').resolve(afterStore(t.puts()[0], 'verS', theirs))
    await t.settle()
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict).toHaveBeenCalledTimes(1)
    expect(t.onConflict.mock.calls[0][0].theirs.meta.icon).toBe('🌊')
  })

  it('the cover key changed with a title elsewhere: not taken as the action either', async () => {
    const t = setup()
    t.edit({ body: '我写的\n' })
    await t.c.rebaseOnto(withCover(page(), { meta: { ...page().meta, cover, title: '别人的标题' } }), coverChange)
    await vi.advanceTimersByTimeAsync(1500)
    for (const p of t.puts()) expect(p.input.baseRev).toBe('rev1')
  })

  // The order of events of a real header-only save (saveHeaderKeys): the editor is held, which stores what is typed
  // and waits for a store that is out; the page is read (with that draft); the header is saved; the save is announced
  // with the draft the read saw, now on the old file; the hold is let go.
  it('a store in flight when the cover is chosen: it is answered first, and the cover is no conflict', async () => {
    const t = setup()
    t.edit({ body: '我写的\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()).toHaveLength(1)
    let held: (() => void) | undefined
    const holding = t.c.hold().then((r) => (held = r))
    await t.settle()
    expect(held).toBeUndefined()
    await t.answerPut({ version: 'verS' })
    await holding
    await t.c.rebaseOnto(afterStore(t.puts()[0], 'verS', withCover(page())), coverChange)
    held!()
    expect(t.c.state).not.toBe('conflict')
    t.edit({ body: '我写的，又写了\n' })
    await vi.advanceTimersByTimeAsync(1500)
    const sent = t.puts().at(-1)!.input
    expect(sent).toMatchObject({ baseRev: 'rev3', prev: 'verS', body: '我写的，又写了\n' })
    expect(sent.meta.cover).toBe(cover)
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.onExternalChange).not.toHaveBeenCalled()
    expect(t.calls.some((x) => x.kind === 'get')).toBe(false)
  })

  it('the cover chosen within the pause after typing: the text is stored at once, before the page is read', async () => {
    const t = setup()
    t.edit({ body: '我写的\n' })
    const holding = t.c.hold()
    await t.settle()
    // Not after the pause: now.
    expect(t.puts()).toHaveLength(1)
    await t.answerPut({ version: 'verS' })
    const release = await holding
    // Typed while the header-only save is out: kept, and not sent until the hold is let go.
    t.edit({ body: '我写的，又写了\n' })
    await vi.advanceTimersByTimeAsync(3000)
    expect(t.puts()).toHaveLength(1)
    await t.c.rebaseOnto(afterStore(t.puts()[0], 'verS', withCover(page())), coverChange)
    release()
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.c.state).not.toBe('conflict')
    const sent = t.puts().at(-1)!.input
    expect(sent).toMatchObject({ baseRev: 'rev3', prev: 'verS', body: '我写的，又写了\n' })
    expect(sent.meta.cover).toBe(cover)
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.onExternalChange).not.toHaveBeenCalled()
  })

  it('without the hold, a store that crossed the save is not guessed to be the person’s: met as a change elsewhere', async () => {
    // What the save read had no draft; the editor's store reached the server after that read. The announcement cannot
    // tell this from a draft stored on another device, so it is never taken as the person's own action.
    const t = setup()
    t.edit({ body: '我写的\n' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'verS' })
    expect(await t.c.rebaseOnto(withCover(page()), coverChange)).toBe(false)
    expect(t.c.page.rev).toBe('rev1')
  })

  it('a draft another device stored is in the announcement: met as a change made elsewhere, never adopted', async () => {
    const t = setup()
    t.edit({ body: '我写的\n' })
    const holding = t.c.hold()
    await t.settle()
    await t.answerPut({ version: 'verS' })
    const release = await holding
    const theirs = serverDraft({ version: 'verX', body: '另一台设备写的\n', stale: true })
    expect(await t.c.rebaseOnto({ ...withCover(page()), draft: theirs }, coverChange)).toBe(false)
    release()
    expect(t.c.page.rev).toBe('rev1')
  })

  it('a commit in flight when the cover is announced: waits for it, then takes the cover on the committed file', async () => {
    const t = setup()
    t.edit({ body: '我写的\n' })
    const done = t.c.commit()
    await t.answerPut()
    expect(t.c.state).toBe('committing')
    const rebased = t.c.rebaseOnto(withCover(page({ body: '我写的\n' }), { rev: 'rev9' }), coverChange)
    await t.answerCommit()
    await done
    await rebased
    expect(t.c.state).toBe('saved')
    expect(t.c.page.rev).toBe('rev9')
    expect(t.c.page.meta.cover).toBe(cover)
    expect(t.c.page.body).toBe('我写的\n')
    expect(t.onConflict).not.toHaveBeenCalled()
    expect(t.onExternalChange).not.toHaveBeenCalled()
  })

  it('a draft stored and not yet committed: it is stored again on the new file, with the cover', async () => {
    const t = setup()
    t.edit({ body: '我写的\n' })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'verD' })
    expect(t.c.state).toBe('drafted')
    // The header-only save made the stored draft stale: the server answers with it so.
    const saved = afterStore(t.puts()[0], 'verD', withCover(page()))
    await t.c.rebaseOnto(saved, coverChange)
    expect(t.c.state).not.toBe('conflict')
    await vi.advanceTimersByTimeAsync(1500)
    const sent = t.puts().at(-1)!.input
    expect(t.puts()).toHaveLength(2)
    expect(sent).toMatchObject({ baseRev: 'rev3', prev: 'verD', body: '我写的\n' })
    expect(sent.meta.cover).toBe(cover)
    expect(t.onConflict).not.toHaveBeenCalled()
  })

  it('a page opened on a server draft: the draft moves onto the new file with the cover', async () => {
    const draft = serverDraft()
    const t = setup({ draft, draftFields: { title: '草稿标题' } })
    const saved: Page = { ...withCover(page()), draft: { ...draft, stale: true } }
    await t.c.rebaseOnto(saved, coverChange)
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.c.state).not.toBe('conflict')
    const sent = t.puts().at(-1)!.input
    expect(sent).toMatchObject({ baseRev: 'rev3', prev: 'ver0', body: draft.body })
    expect(sent.meta.cover).toBe(cover)
    expect(sent.meta.title).toBe('草稿标题')
  })

  it('with nothing typed: the new file is taken quietly, and nothing is sent', async () => {
    const t = setup()
    await t.c.rebaseOnto(withCover(page()), coverChange)
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.c.state).toBe('saved')
    expect(t.c.page.meta.cover).toBe(cover)
    expect(t.api.putDraft).not.toHaveBeenCalled()
    expect(t.calls).toHaveLength(0)
  })
})

// Leaving the page while a header-only save holds the editor ends exactly as leaving after it: the save is taken in
// (the announced keys, the new file as the base), then the leave-commit stores and commits the text on that file, and
// a page opened again waits for all of it.
describe('the page left while a header-only save holds the editor', () => {
  const cover = '/assets/01JD3K8Q7Z/sea-3f9a1c2b.jpg'
  // A header-only save whose read and write are answered by the test.
  function headerClient() {
    let read!: (p: Page) => void
    let write!: { resolve: (p: Page) => void; reject: (e: unknown) => void }
    const api = {
      getPage: vi.fn(() => new Promise<Page>((r) => (read = r))),
      savePage: vi.fn(
        (_id: string, input: SavePageInput) =>
          new Promise<Page>((resolve, reject) => {
            write = {
              resolve: (p) => resolve({ ...p, meta: input.meta, body: input.body }),
              reject,
            }
          }),
      ),
    }
    return { api, read: (p: Page) => read(p), write: () => write }
  }

  // A space of its own: the editors other tests left open on the page are not held by this save.
  let n = 0
  async function leftDuringHold() {
    const space = `held-${++n}`
    const t = setup({ scope: space })
    const h = headerClient()
    t.edit({ body: '我写的\n' })
    const saving = saveHeaderKeys(h.api, space, ID, ['cover'], (meta) => {
      meta.cover = cover
    })
    await t.settle()
    // The hold stores what is typed at once.
    expect(t.puts()).toHaveLength(1)
    await t.answerPut({ version: 'verS' })
    // The save reads the page with that draft on it, and writes the header.
    h.read(afterStore(t.puts()[0], 'verS', page(), false))
    await t.settle()
    expect(h.api.savePage).toHaveBeenCalledTimes(1)
    // The person leaves while the write is out.
    const left = t.c.detach()
    t.read.mockImplementation(() => {
      throw new Error('editor destroyed')
    })
    let reopened = false
    void waitForSaves(space, ID).then(() => (reopened = true))
    let leftDone = false
    void left.then(() => (leftDone = true))
    await t.settle()
    expect(leftDone).toBe(false)
    expect(reopened).toBe(false)
    // Nothing goes out on the file the save is replacing.
    expect(t.puts()).toHaveLength(1)
    expect(t.api.commit).not.toHaveBeenCalled()
    return { t, h, saving, left, done: () => leftDone, reopenedNow: () => reopened }
  }

  it('the draft is stored again on the new file, with the cover, then committed; a page opened again waits', async () => {
    const { t, h, saving, left, done, reopenedNow } = await leftDuringHold()
    h.write().resolve(page({ rev: 'rev3' }))
    await saving
    await t.settle()
    const sent = t.puts().at(-1)!.input
    expect(t.puts()).toHaveLength(2)
    expect(sent).toMatchObject({ baseRev: 'rev3', prev: 'verS', body: '我写的\n' })
    expect(sent.meta.cover).toBe(cover)
    expect(done()).toBe(false)
    expect(reopenedNow()).toBe(false)
    await t.answerPut({ version: 'verT' })
    expect(t.last('commit').version).toBe('verT')
    await t.answerCommit()
    await left
    await t.settle()
    expect(done()).toBe(true)
    expect(reopenedNow()).toBe(true)
    expect(t.c.state).toBe('saved')
    expect(t.c.page.meta.cover).toBe(cover)
    expect(t.calls.some((x) => x.kind === 'get')).toBe(false)
    expect(t.onConflict).not.toHaveBeenCalled()
  })

  it('the header save fails: the leave-commit goes ahead on the file as it was', async () => {
    const { t, h, saving, left, done } = await leftDuringHold()
    h.write().reject(new ApiError(400, 'invalid', 'meta.cover must be the address of an image.'))
    await expect(saving).rejects.toMatchObject({ status: 400 })
    await t.settle()
    expect(t.puts()).toHaveLength(1)
    expect(t.last('commit').version).toBe('verS')
    expect(done()).toBe(false)
    await t.answerCommit()
    await left
    expect(t.c.state).toBe('saved')
    expect(t.onConflict).not.toHaveBeenCalled()
  })
})

// "Save first, then act" (save version, restore a version, move): what is typed is saved when the promise says so,
// never earlier because a header-only save holds the editor.
describe('a commit asked while a header-only save holds the editor', () => {
  it('settles only after the hold is let go, with what was typed stored and committed', async () => {
    const t = setup({ scope: 'commit-held' })
    t.edit({ body: '我写的\n' })
    const holding = t.c.hold()
    await t.settle()
    await t.answerPut({ version: 'verS' })
    const release = await holding
    t.edit({ body: '我写的，又写了\n' })
    let done = false
    void t.c.commit().then(() => (done = true))
    await vi.advanceTimersByTimeAsync(3000)
    expect(done).toBe(false)
    expect(t.c.state).toBe('dirty')
    expect(t.puts()).toHaveLength(1)
    expect(t.api.commit).not.toHaveBeenCalled()
    release()
    await t.settle()
    expect(t.puts().at(-1)!.input).toMatchObject({ prev: 'verS', body: '我写的，又写了\n' })
    await t.answerPut({ version: 'verT' })
    expect(t.last('commit').version).toBe('verT')
    expect(done).toBe(false)
    await t.answerCommit()
    expect(done).toBe(true)
    expect(t.c.state).toBe('saved')
  })

  it('a failure after the hold is the outcome the caller sees', async () => {
    const t = setup({ scope: 'commit-held-fail' })
    const release = await t.c.hold()
    t.edit({ body: '我写的\n' })
    let done = false
    void t.c.commit().then(() => (done = true))
    await t.settle()
    expect(done).toBe(false)
    release()
    await t.settle()
    t.last('put').reject(new ApiError(0, 'network', 'offline'))
    await t.settle()
    expect(done).toBe(true)
    expect(t.c.state).toBe('error')
  })

  it('a save that never answers holds the editor HOLD_LIMIT_MS at most: then the text goes out', async () => {
    const t = setup({ scope: 'held-too-long' })
    await t.c.hold()
    t.edit({ body: '我写的\n' })
    let done = false
    void t.c.commit().then(() => (done = true))
    await vi.advanceTimersByTimeAsync(HOLD_LIMIT_MS - 1)
    expect(t.puts()).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(t.puts()).toHaveLength(1)
    await t.answerPut()
    await t.answerCommit()
    expect(done).toBe(true)
    expect(t.c.state).toBe('saved')
  })

  // flushAllSaves (sign-out, a reload keeping the work) is a flush of every open editor; its callers race it against
  // a short timeout of their own.
  it('a flush waits for the hold, then stores', async () => {
    const t = setup({ scope: 'flush-held' })
    const release = await t.c.hold()
    t.edit({ body: '我写的\n' })
    let done = false
    void t.c.flush().then(() => (done = true))
    await t.settle()
    expect(done).toBe(false)
    expect(t.puts()).toHaveLength(0)
    release()
    await t.settle()
    await t.answerPut()
    expect(done).toBe(true)
    expect(t.c.state).toBe('drafted')
  })
})

// The server applied the draft on its own while the person kept typing, and
// rewrote a link in it. The next store is refused (the draft is gone) and says
// what the server did: no dialog, and the typing goes out on textRev.
describe('a commit the server made on its own', () => {
  const refused = (current: Page) => new ApiError(409, 'conflict', '草稿不是这一份', current, undefined, null)
  const swept = (over: Partial<Page> = {}) =>
    page({
      rev: 'revW',
      path: '新.md',
      body: '[上](新.md "回到上面")\n',
      committed: { version: 'verA', rev: 'revW', textRev: 'revT' },
      ...over,
    })
  const storedOnce = async () => {
    const t = setup()
    t.edit({ title: 'A', body: '[上](原标题.md "回到上面")\n', bodyTyped: true })
    await vi.advanceTimersByTimeAsync(1500)
    await t.answerPut({ version: 'verA' })
    t.edit({ body: '[上](原标题.md "回到上面")\n又写了一句\n' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()[1].input.prev).toBe('verA')
    return t
  }

  it('with link rewrites, while typing: no dialog, and the next store is on textRev with the rewrite kept', async () => {
    const t = await storedOnce()
    t.last('put').reject(refused(swept()))
    await t.settle()
    expect(t.c.state).not.toBe('conflict')
    expect(t.onConflict).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1500)
    expect(t.puts()).toHaveLength(3)
    expect(t.puts()[2].input).toMatchObject({
      prev: '',
      baseRev: 'revT',
      body: '[上](原标题.md "回到上面")\n又写了一句\n',
    })
    // Not replaced under the person's hands.
    expect(t.onExternalChange).not.toHaveBeenCalled()
    expect(t.c.page.rev).toBe('revW')
    await t.answerPut({ version: 'verB' })
    expect(t.c.state).toBe('drafted')
  })

  it('another person saved after the idle commit: the dialog, as before', async () => {
    const t = await storedOnce()
    // The server leaves `committed` out once the file is not at the rev it made.
    t.last('put').reject(refused(swept({ rev: 'revZ', body: '别人改的\n', committed: undefined })))
    await t.settle()
    expect(t.c.state).toBe('conflict')
    expect(t.onConflict.mock.calls[0][0].kind).toBe('file')
  })

  it('a record of a draft this editor did not store is not taken for its own', async () => {
    const t = await storedOnce()
    t.last('put').reject(refused(swept({ committed: { version: 'verElsewhere', rev: 'revW', textRev: 'revT' } })))
    await t.settle()
    expect(t.c.state).toBe('conflict')
  })

  it('found by a read after a store with no answer: adopted the same way', async () => {
    const t = await storedOnce()
    t.last('put').reject(new ApiError(0, 'network', ''))
    await t.settle()
    t.c.noticeOnline()
    await t.settle()
    t.last('get').resolve(swept())
    await t.settle()
    expect(t.c.state).not.toBe('conflict')
    expect(t.c.page.rev).toBe('revW')
  })
})
