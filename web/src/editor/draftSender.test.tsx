// @vitest-environment jsdom
import { appTooOld } from '@/lib/appTooOld'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useState } from 'react'
import { useParams, type RouteObject } from 'react-router'
import { sharedSpace, type SpaceData } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { sweepDrafts } from '@/api/fixtures/routes/drafts'
import type { FixtureServer } from '@/api/fixtures/server'
import type { DraftInput, Page } from '@/api/types'
import { EditorHost } from '@/components/editor/EditorHost'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import { UnsentTexts } from '@/components/UnsentTexts'
import { adoptCurrentPersonId } from '@/lib/currentPerson'
import { badWire } from '@/testing/badWire'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { pace, startSending } from './draftSender'
import { draftRef, loadDraft, saveDraft, sharedDraftId, type DraftContent } from './draftStore'
import { beat, hold, pageOf } from './pageLock'
import { contentDigest } from './reconcile'
import { unsentAfter, unsentMark, watchUnsent } from './unsentTexts'

// Text that an editor could not store and that waits on this device: sent by itself, once, as a draft, and only where
// nothing is to be decided (docs/design/storage-and-sync.md, 4.4).

const real = { ...pace }
beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  beat.settle = 5
  unsentAfter.ms = 30
  Object.assign(pace, { start: [1, 5], back: [1, 5], backForAll: [1, 5], busy: [30, 40], first: 40, longest: 200 })
})
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  Object.assign(pace, real)
  vi.unstubAllGlobals()
})

const nap = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
type Call = (method: string, path: string, body?: unknown) => { status: number; body: Page }

interface Scene {
  fx: FixtureServer
  own: string
  space: SpaceData
  id: string
  ref: string
  on: Call
}
let at: Scene
let net: ReturnType<typeof badWire>
const copy = (page: Page, text: string, over: Partial<DraftContent> = {}): DraftContent => ({
  baseRev: page.rev,
  fields: { title: String(page.meta.title), subtitle: '', source: [], tags: [] },
  bodyText: `${text}\n`,
  savedAt: Date.now() - 60_000,
  token: `t-${text}`,
  mark: 'aaaaaaaa-5',
  ...over,
})
const keep = (text: string, over: Partial<DraftContent> = {}) =>
  saveDraft(at.ref, copy(at.on('GET', `/pages/${at.id}`).body, text, over))

// The app with nobody in an editor. `before`: what is there when it starts.
async function start(before: () => void, role: 'owner' | 'viewer' = 'owner', routes?: RouteObject[]) {
  m = await mount(<UnsentTexts />, {
    signIn: true,
    routes,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      const own = fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id
      const space = sharedSpace(fx.data, 'owner')
      const on = fx.on(space.info.id) as Call
      const id = on('POST', '/pages', { folder: '', meta: { title: '页' }, body: '原文\n' }).body.id
      if (role === 'viewer') space.info.permissions = ['read']
      at = { fx, own, space, id, ref: draftRef(own, space.info.id, id), on }
      net = badWire(globalThis.fetch)
      globalThis.fetch = net.wire
      before()
      return [routes ? `/s/${space.info.id}/p/${id}` : '/']
    },
  })
}
const puts = () =>
  net
    .writes()
    .filter((r) => r.path.includes('/pages/'))
    .map((r) => ({ method: r.method, path: r.path, body: r.body ? (JSON.parse(r.body) as DraftInput) : undefined }))
const draft = () => at.space.drafts[at.id]
const mark = () => unsentMark(at.space.info.id, at.id)
const gone = () => settle(() => loadDraft(at.ref) === null, 'the copy gone')

describe('text that waits on this device', () => {
  it('is sent once, as a draft and not as a version, and the copy goes', async () => {
    await start(() => keep('断网时写的'))
    await gone()
    await nap(80)
    expect(puts().map((p) => p.method)).toEqual(['PUT'])
    expect(puts()[0].path).toMatch(/\/draft$/)
    expect(draft()).toMatchObject({ body: '断网时写的\n', version: expect.stringMatching(/\.aaaaaaaa-5$/) })
    expect(at.on('GET', `/pages/${at.id}`).body.body).toBe('原文\n')
    expect(mark()).toBeUndefined()
  })

  it('is what the editor document says, and the title that was typed', async () => {
    const bodyJson = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '富文本' }] }] }
    await start(() =>
      keep('x', { bodyText: undefined, bodyJson, fields: { title: '新题', subtitle: '', source: [], tags: [] } }),
    )
    await gone()
    expect(draft()).toMatchObject({ body: '富文本\n', meta: { title: '新题' } })
  })

  it('goes up on what the server made of an earlier part of it', async () => {
    await start(() => {
      const page = at.on('GET', `/pages/${at.id}`).body
      const sent = { baseRev: page.rev, meta: page.meta, body: '前半\n' }
      at.on('PUT', `/pages/${at.id}/draft`, { ...sent, prev: '', mark: 'aaaaaaaa-3' })
      keep('前半和后半', { sent: [{ baseRev: page.rev, digest: contentDigest(sent) }], held: draft().version })
      sweepDrafts(at.fx.data, Date.now() + 180_000, 120_000, 600_000)
    })
    await gone()
    expect(draft()).toMatchObject({ body: '前半和后半\n', baseRev: at.on('GET', `/pages/${at.id}`).body.rev })
  })

  it('takes its own draft back when the text is the file again', async () => {
    await start(() => {
      const page = at.on('GET', `/pages/${at.id}`).body
      const sent = { baseRev: page.rev, meta: page.meta, body: '改过\n' }
      at.on('PUT', `/pages/${at.id}/draft`, { ...sent, prev: '', mark: 'aaaaaaaa-3' })
      keep('原文', { sent: [{ baseRev: page.rev, digest: contentDigest(sent) }] })
    })
    await gone()
    expect(puts().map((p) => p.method)).toEqual(['DELETE'])
    expect(draft()).toBeUndefined()
  })

  it('goes for a page that the page itself lets them edit, in a space they only read', async () => {
    await start(() => {
      keep('只此一页')
      const page = at.on('GET', `/pages/${at.id}`).body
      at.fx.reply('GET', `/api/spaces/${at.space.info.id}/pages/${at.id}`, {
        ...page,
        pageAccess: { access: 'edit', editTitle: true },
      })
      at.fx.reply('PUT', `/api/spaces/${at.space.info.id}/pages/${at.id}/draft`, {
        version: 'v1',
        baseRev: page.rev,
        updated: page.updated,
        stale: false,
      })
    }, 'viewer')
    await gone()
    expect(puts()[0].body).toMatchObject({ body: '只此一页\n' })
  })
})

describe('nothing is decided here', () => {
  const page = () => at.on('GET', `/pages/${at.id}`).body
  it.each<[string, () => void, ('owner' | 'viewer')?]>([
    [
      'the page has another version',
      () => at.on('PUT', `/pages/${at.id}`, { ...page(), baseRev: page().rev, body: '别人\n' }),
    ],
    [
      'another device has a draft of it',
      () =>
        at.on('PUT', `/pages/${at.id}/draft`, {
          ...page(),
          baseRev: page().rev,
          prev: '',
          body: '手机\n',
          mark: 'bbbbbbbb-1',
        }),
    ],
    ['the page is gone', () => at.on('DELETE', `/pages/${at.id}`)],
    ['the person may only read', () => undefined, 'viewer'],
    [
      'the space is over a quota',
      () => void (at.space.info.readOnly = { quota: 'bytes', scope: 'person', limit: 1, used: 2 }),
    ],
    ['the space is switched off', () => void (at.space.info.disabled = true)],
    [
      'the space is archived',
      () =>
        void (at.fx.data.admin.spaceExtra[at.space.info.id] = {
          storage: { cache: 'archived' } as never,
        }),
    ],
    ['the space is gone', () => void at.fx.data.spaces.splice(at.fx.data.spaces.indexOf(at.space), 1)],
  ])('stays as it is, and says so, when %s', async (what, change, role) => {
    let was = ''
    await start(() => {
      keep('我的')
      change()
      was = localStorage.getItem(`pb.draft.${at.ref}`)!
    }, role)
    await settle(() => mark() === 'attention', 'the mark')
    await nap(60)
    expect(puts()).toEqual([])
    expect(localStorage.getItem(`pb.draft.${at.ref}`)).toBe(was)
    // An archived space is not woken.
    if (what.includes('archived')) expect(net.asked.some((a) => a.path.includes(`/pages/${at.id}`))).toBe(false)
  })

  it('stays when somebody stores something between the question and the answer', async () => {
    await start(() => {
      keep('我的')
      const put = `/api/spaces/${at.space.info.id}/pages/${at.id}/draft`
      const through = net.wire
      globalThis.fetch = async (input, init) => {
        if (String(input) === put && !draft())
          at.on('PUT', `/pages/${at.id}/draft`, {
            ...page(),
            baseRev: page().rev,
            prev: '',
            body: '手机\n',
            mark: 'bbbbbbbb-1',
          })
        return through(input, init)
      }
    })
    await settle(() => mark() === 'attention', 'the mark')
    expect(draft().body).toBe('手机\n')
    expect(loadDraft(at.ref)).toMatchObject({ bodyText: '我的\n', token: 't-我的' })
  })

  // What the server cannot merge it stores beside the page, and never writes into it by itself.
  const theirs = () => at.on('PUT', `/pages/${at.id}`, { ...page(), baseRev: page().rev, body: '别人\n' })
  it.each<[string, () => void]>([
    [
      'the page is saved between the question and the store',
      () => {
        keep('我的')
        const through = net.wire
        globalThis.fetch = async (input, init) => {
          if (init?.method === 'PUT' && String(input).endsWith('/draft') && !draft()) theirs()
          return through(input, init)
        }
      },
    ],
    [
      'the text comes after a draft that is shown merged, and overlaps what others wrote',
      () => {
        const was = page()
        const sent = { baseRev: was.rev, meta: was.meta, body: '前半\n' }
        const { version } = at.on('PUT', `/pages/${at.id}/draft`, { ...sent, prev: '', mark: 'aaaaaaaa-3' })
          .body as unknown as { version: string }
        keep('我的', { sent: [{ baseRev: was.rev, digest: contentDigest(sent) }], held: version })
        theirs()
        const through = net.wire
        let first = true
        globalThis.fetch = async (input, init) => {
          const answer = await through(input, init)
          if (!first || !String(input).endsWith(`/pages/${at.id}`)) return answer
          first = false
          const now = (await answer.json()) as Page
          const merged = { ...now.draft!, baseRev: now.rev, body: '别人，前半\n', stale: false, merged: true }
          return new Response(JSON.stringify({ ...now, draft: merged }), answer)
        }
      },
    ],
  ])('stays, and says so, when %s', async (_, before) => {
    await start(before)
    await settle(() => mark() === 'attention', 'the mark')
    expect(draft()).toMatchObject({ body: '我的\n' })
    expect(page().draft?.stale).toBe(true)
    expect(page().body).toBe('别人\n')
    expect(loadDraft(at.ref)).toMatchObject({ bodyText: '我的\n', token: 't-我的' })
    // Nor does it go when the app is started again.
    // (What was found out about a text goes with the watching.)
    watchUnsent(at.own)()
    const off = watchUnsent(at.own)
    const stop = startSending(at.own, () => undefined)
    await nap(120)
    stop()
    off()
    expect(loadDraft(at.ref)).not.toBeNull()
    expect(puts()).toHaveLength(1)
  })

  // The text went on from a draft the server had; `gone`: what became of that draft while this device was offline.
  it.each<[string, (version: string) => void]>([
    [
      'became a version that somebody took back',
      () => {
        const before = page()
        sweepDrafts(at.fx.data, Date.now() + 180_000, 120_000, 600_000)
        expect(page().body).toBe('前半\n')
        at.on('PUT', `/pages/${at.id}`, { ...before, baseRev: page().rev })
        expect(page()).toMatchObject({ rev: before.rev, committed: expect.anything() })
      },
    ],
    [
      'was discarded on another device',
      (version) => void at.on('DELETE', `/pages/${at.id}/draft?version=${encodeURIComponent(version)}`),
    ],
  ])('stays, and says so, when the draft it was typed after %s', async (_, gone) => {
    await start(() => {
      const was = page()
      const sent = { baseRev: was.rev, meta: was.meta, body: '前半\n' }
      const stored = at.on('PUT', `/pages/${at.id}/draft`, { ...sent, prev: '', mark: 'aaaaaaaa-3' })
      const { version } = stored.body as unknown as { version: string }
      keep('前半和后半', { sent: [{ baseRev: was.rev, digest: contentDigest(sent) }], held: version })
      gone(version)
      expect(draft()).toBeUndefined()
    })
    await settle(() => mark() === 'attention', 'the mark')
    expect(puts()).toEqual([])
    expect(page().body).toBe('原文\n')
    expect(loadDraft(at.ref)).toMatchObject({ bodyText: '前半和后半\n' })
  })

  it('stays when a store that was never answered became a version that somebody took back', async () => {
    await start(() => {
      const was = page()
      const sent = { baseRev: was.rev, meta: was.meta, body: '前半\n' }
      at.on('PUT', `/pages/${at.id}/draft`, { ...sent, prev: '', mark: 'aaaaaaaa-3' })
      keep('前半和后半', { sent: [{ baseRev: was.rev, digest: contentDigest(sent) }], lost: 'aaaaaaaa-3' })
      sweepDrafts(at.fx.data, Date.now() + 180_000, 120_000, 600_000)
      at.on('PUT', `/pages/${at.id}`, { ...was, baseRev: page().rev })
    })
    await settle(() => mark() === 'attention', 'the mark')
    expect(puts()).toEqual([])
  })

  it('leaves a text put aside, and one of a page that is shared on its own', async () => {
    const shared = () => draftRef(at.own, at.space.info.id, sharedDraftId(at.id))
    await start(() => {
      saveDraft(`${at.ref}/aside`, copy(page(), '搁置的'))
      saveDraft(shared(), copy(page(), '共享的'))
    })
    await settle(() => mark() === 'attention', 'the mark')
    await nap(60)
    expect(puts()).toEqual([])
    expect(loadDraft(shared())).not.toBeNull()
  })
})

describe('whose it is', () => {
  it('never sends the text of another person', async () => {
    let other = ''
    await start(() =>
      saveDraft(
        (other = draftRef('someone', at.space.info.id, at.id)),
        copy(at.on('GET', `/pages/${at.id}`).body, '别人的'),
      ),
    )
    await nap(80)
    expect(net.asked.some((a) => a.path.includes('/pages/'))).toBe(false)
    expect(loadDraft(other)).not.toBeNull()
    expect(mark()).toBeUndefined()
  })

  it.each([
    ['another person signs in', () => adoptCurrentPersonId('someone')],
    ['the person signs out', () => m!.unmount()],
  ])('sends nothing more once %s, also between the question and the store', async (_, change) => {
    let answer!: () => void
    const held = new Promise<void>((r) => (answer = r))
    await start(() => {
      keep('我的')
      const through = net.wire
      globalThis.fetch = async (input, init) => {
        const answered = await through(input, init)
        if (String(input).endsWith(`/pages/${at.id}`)) await held
        return answered
      }
    })
    await settle(() => net.asked.some((a) => a.path.endsWith(`/pages/${at.id}`)), 'the question')
    await change()
    answer()
    await nap(80)
    expect(puts()).toEqual([])
    expect(loadDraft(at.ref)).toMatchObject({ token: 't-我的' })
    adoptCurrentPersonId(at.own)
  })
})

// The locks of a browser, for the windows of one test.
function fakeLocks() {
  const held = new Map<string, { mode: string }[]>()
  const request = async (
    name: string,
    o: { mode?: string; ifAvailable?: boolean },
    fn: (lock: object | null) => unknown,
  ): Promise<unknown> => {
    const mode = o.mode ?? 'exclusive'
    const free = () => {
      const all = held.get(name) ?? []
      return mode === 'shared' ? all.every((l) => l.mode === 'shared') : all.length === 0
    }
    if (!free() && o.ifAvailable) return fn(null)
    while (!free()) await new Promise((r) => setTimeout(r, 1))
    const lock = { mode }
    held.set(name, [...(held.get(name) ?? []), lock])
    try {
      return await fn(lock)
    } finally {
      held.set(
        name,
        held.get(name)!.filter((l) => l !== lock),
      )
    }
  }
  return { request }
}

describe.each([
  ['with the locks of the browser', true],
  ['without them', false],
])('several windows, %s', (_, locks) => {
  beforeEach(() => {
    if (locks) Object.defineProperty(navigator, 'locks', { value: fakeLocks(), configurable: true })
  })
  afterEach(() => void Reflect.deleteProperty(navigator, 'locks'))

  it('one that edits the page is left to save it', async () => {
    let release!: () => void
    await start(() => {
      keep('我的')
      release = hold(pageOf(at.ref))
    })
    await nap(120)
    expect(net.asked.some((a) => a.path.endsWith(`/pages/${at.id}`))).toBe(false)
    expect(loadDraft(at.ref)).not.toBeNull()
    // It is closed, or killed: the browser lets go of its lock.
    release()
    await gone()
    expect(puts()).toHaveLength(1)
  })

  it('two that come back at once send once', async () => {
    await start(() => keep('我的'))
    const stop = startSending(at.own, () => undefined)
    await gone()
    await nap(120)
    stop()
    expect(puts()).toHaveLength(1)
  })
})

// The app with the page in the real editor, or left.
function App({ open: first }: { open: boolean }) {
  const { space = '', id = '' } = useParams()
  const [open, setOpen] = useState(first)
  return (
    <SidebarProvider>
      <QuickCaptureProvider>
        <FileOpsProvider>
          <UnsentTexts />
          <button data-testid="toggle" onClick={() => setOpen(!open)} />
          {open && <EditorHost space={space} id={id} />}
        </FileOpsProvider>
      </QuickCaptureProvider>
    </SidebarProvider>
  )
}
const toggle = () => click(document.querySelector('[data-testid="toggle"]'))
const app = (open: boolean): RouteObject[] => [{ path: '/s/:space/p/:id', element: <App open={open} /> }]
const reads = () => net.asked.filter((a) => a.method === 'GET' && a.path.endsWith(`/pages/${at.id}`)).length

describe.each([
  ['with the locks of the browser', true],
  ['without them', false],
])('beside the editor of the page, %s', (_, locks) => {
  beforeEach(() => {
    if (locks) Object.defineProperty(navigator, 'locks', { value: fakeLocks(), configurable: true })
  })
  afterEach(() => void Reflect.deleteProperty(navigator, 'locks'))

  it('nothing is asked while it is open, and the text goes once it is left', async () => {
    await start(
      () => {
        keep('我的')
        // The editor waits for its page all along, so that whatever else is asked is the sender's.
        net.fault(new RegExp(`/pages/${at.id}$`), { kind: 'hang' }, { times: 1 })
      },
      'owner',
      app(true),
    )
    await settle(() => reads() === 1, 'the read of the editor')
    await nap(300)
    expect(reads()).toBe(1)
    expect(puts()).toEqual([])
    await toggle()
    await gone()
    expect(puts()).toHaveLength(1)
    expect(draft().body).toBe('我的\n')
  })

  it('one that opens while the text is on its way reads the page after it', async () => {
    let answer!: () => void
    const held = new Promise<void>((r) => (answer = r))
    await start(
      () => {
        keep('我的')
        const through = net.wire
        globalThis.fetch = async (input, init) => {
          if (init?.method === 'PUT' && String(input).endsWith('/draft')) {
            const answered = await through(input, init)
            await held
            return answered
          }
          return through(input, init)
        }
      },
      'owner',
      app(false),
    )
    await settle(() => puts().length === 1, 'the store')
    await toggle()
    await nap(200)
    expect(reads()).toBe(1)
    answer()
    await settle(() => document.querySelector('.ProseMirror')?.textContent === '我的', 'the text in the editor')
    expect(reads()).toBe(2)
    expect(puts()).toHaveLength(1)
    expect(document.querySelector('[role="alertdialog"], [role="dialog"]')).toBeNull()
  })
})

it('a text typed on between the question and the store is left for the next round', async () => {
  let answer!: () => void
  const held = new Promise<void>((r) => (answer = r))
  await start(() => {
    keep('我的')
    const through = net.wire
    globalThis.fetch = async (input, init) => {
      const answered = await through(input, init)
      if (String(input).endsWith(`/pages/${at.id}`)) await held
      return answered
    }
  })
  await settle(() => reads() === 1, 'the question')
  keep('我的，后来', { mark: 'aaaaaaaa-9', token: 'newer' })
  answer()
  await gone()
  expect(puts().map((p) => p.body?.body)).toEqual(['我的，后来\n'])
})

describe('when the server fails', () => {
  it('waits longer each time, then sends once, the others before the one that fails', async () => {
    const times: number[] = []
    let second = ''
    await start(() => {
      keep('我的')
      const page = at.on('POST', '/pages', { folder: '', meta: { title: '二' }, body: '二\n' }).body
      second = draftRef(at.own, at.space.info.id, page.id)
      saveDraft(second, copy(page, '第二页'))
      net.fault(new RegExp(`${at.id}/draft$`), { kind: 'answer', status: 502 }, { times: 3 })
      const through = net.wire
      globalThis.fetch = (input, init) => {
        if (init?.method === 'PUT' && String(input).includes(at.id)) times.push(performance.now())
        return through(input, init)
      }
    })
    await settle(() => loadDraft(second) === null, 'the other one', 400)
    expect(loadDraft(at.ref)).not.toBeNull()
    await settle(() => loadDraft(at.ref) === null, 'the copy gone', 800)
    expect(times).toHaveLength(4)
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(39)
    expect(draft().body).toBe('我的\n')
  })

  it('asks nothing more before the time that is named', async () => {
    await start(() => {
      keep('我的')
      at.fx.fail(
        'PUT',
        `/api/spaces/${at.space.info.id}/pages/${at.id}/draft`,
        429,
        { code: 'rate_limited' },
        {
          headers: { 'Retry-After': '60' },
        },
      )
    })
    await settle(() => puts().length === 1, 'the first')
    await nap(250)
    expect(puts()).toHaveLength(1)
    expect(mark()).toBe('waiting')
  })

  it('keeps the text while the app is too old for the server, and sends it when it no longer is', async () => {
    await start(() => {
      keep('我的')
      at.fx.fail(
        'PUT',
        `/api/spaces/${at.space.info.id}/pages/${at.id}/draft`,
        426,
        {
          code: 'client_too_old',
          min: '2.0.0',
        },
        { times: 1 },
      )
    })
    await settle(() => puts().length === 1, 'the first')
    await settle(() => appTooOld.get() === 'app', 'what is said')
    expect(loadDraft(at.ref)).not.toBeNull()
    expect(mark()).toBe('waiting')
    await settle(() => draft() !== undefined, 'the draft', 800)
    expect(draft().body).toBe('我的\n')
    expect(appTooOld.get()).toBe(false)
  })

  it('leaves a text beside a page that a newer version has made since', async () => {
    await start(() => {
      keep('我的')
      const page = at.space.pages.find((p) => p.id === at.id)!
      page.meta = { ...page.meta, petalbook_format: 2 }
    })
    await settle(() => mark() === 'attention', 'the mark')
    expect(puts()).toHaveLength(0)
    expect(loadDraft(at.ref)).not.toBeNull()
  })

  it('does not double a text whose answer was lost', async () => {
    await start(() => {
      keep('我的')
      net.fault(/\/draft$/, { kind: 'reset', deliver: true }, { times: 1 })
    })
    await settle(() => draft() !== undefined, 'the draft')
    expect(loadDraft(at.ref)).toMatchObject({ token: 't-我的' })
    await gone()
    expect(puts()).toHaveLength(1)
    expect(draft().body).toBe('我的\n')
  })

  it('keeps what was typed while the text was on its way, and sends that next', async () => {
    await start(() => {
      keep('我的')
      net.fault(/\/draft$/, { kind: 'late', ms: 60 }, { times: 1 })
    })
    await settle(() => puts().length === 1, 'the first')
    const { sent } = loadDraft(at.ref)!
    keep('我的，后来', { sent, mark: 'aaaaaaaa-9', token: 'newer' })
    await settle(() => puts().length === 2, 'the second', 400)
    await gone()
    expect(draft().body).toBe('我的，后来\n')
  })

  it('a refusal of one says nothing of the next', async () => {
    let second = ''
    await start(() => {
      keep('我的')
      const page = at.on('POST', '/pages', { folder: '', meta: { title: '二' }, body: '二\n' }).body
      saveDraft((second = draftRef(at.own, at.space.info.id, page.id)), copy(page, '第二页'))
      at.fx.fail('PUT', `/api/spaces/${at.space.info.id}/pages/${at.id}/draft`, 413, { code: 'too_large' })
    })
    await settle(() => loadDraft(second) === null, 'the second')
    expect(mark()).toBe('attention')
    expect(puts()).toHaveLength(2)
  })
})
