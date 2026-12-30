// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import type { Editor } from '@tiptap/core'
import type { Page } from '@/api/types'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { sweepDrafts } from '@/api/fixtures/routes/drafts'
import { forgetPlaces } from '@/lib/navPlaces'
import { badWire } from '@/testing/badWire'
import { click, installDomShims, settle, type } from '@/testing/harness'
import { openApp, type PhoneApp } from '@/testing/phoneApp'
import { t } from '@/i18n'
import { tcn } from '@/i18n/connection'

// A page with text the server does not have is opened on that text while nothing answers, and goes on by itself once the
// connection is back (docs/design/connection.md, "A page with unsent text").

beforeAll(installDomShims)

let app: PhoneApp | undefined
let net: ReturnType<typeof badWire>
let id = ''
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  vi.restoreAllMocks()
  await nap(250)
  net.clear()
  const { flushAllSaves, waitForSaves } = await import('@/editor/saveController')
  await act(async () => void (await Promise.all([flushAllSaves(), app && waitForSaves(app.space, id)])))
  await app?.close()
  app = undefined
  window.history.replaceState(null, '', '/')
})

const nap = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const at = () => window.location.pathname
const title = () => document.querySelector<HTMLTextAreaElement>('textarea.pb-title')!
const prose = () => document.querySelector<HTMLElement & { editor?: Editor }>('.tiptap.pb-prose')!
const editor = () => prose().editor!
const words = () => prose().textContent
const write = (text: string) =>
  act(async () => void editor().commands.insertContentAt(editor().state.doc.content.size, text))
const icon = () => document.querySelector('[data-slot="save-state"]')?.getAttribute('data-icon')
const onServer = (method: string, path = '', body?: unknown) =>
  app!.fx.on(app!.space)(method, `/pages/${id}${path}`, body) as { status: number; body: Page }
const page = () => onServer('GET').body
const puts = () => net.writes().filter((r) => r.method === 'PUT' && r.path.endsWith('/draft'))
const link = () => document.querySelector(`main a[href$="/p/${id}"]`)
const ref = () => {
  const who = app!.fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id
  return [who, app!.space, id].map(encodeURIComponent).join('/')
}
const kept = () => localStorage.getItem(`pb.draft.${ref()}`)
const asks = () =>
  [t.conflict.title, t.conflict.draftTitle, t.conflict.olderTitle].some((x) => document.body.textContent!.includes(x))

const back = async () => {
  await click(document.querySelector('[data-slot="bar-back"]'))
  await settle(() => at().endsWith('/recent') && title() === null, 'the list')
}
const open = async () => {
  await click(link())
  await settle(() => title() !== null && !!prose()?.editor, 'the page', 750)
}

// A page of the list, opened; then the network goes, two lines are written, and it is left.
async function start(write2 = true) {
  app = await openApp((fx) => {
    const { info } = fx.data.spaces[0]
    const made = fx.on(info.id)('POST', '/pages', { folder: '', meta: { title: '断网页' }, body: '第一段\n\n第二段\n' })
    id = (made.body as Page).id
    return `/s/${info.id}/recent`
  })
  const { pace } = await import('@/lib/connection')
  Object.assign(pace, { background: 20, between: 20 })
  net = badWire(globalThis.fetch)
  globalThis.fetch = net.wire
  await settle(() => link() !== null, 'the list')
  await open()
  net.fault(/./, { kind: 'reset' })
  if (!write2) return
  await write('<p>离线一</p><p>离线二</p>')
  await settle(() => icon() === 'cloud-off', 'the failed save', 750)
}
const returns = () =>
  act(async () => {
    net.clear()
    window.dispatchEvent(new Event('online'))
    await Promise.resolve()
  })
const saved = () => settle(() => icon() === 'cloud-check', 'the save', 750)

describe('a page with unsent text, while nothing answers', () => {
  it('opens on that text, can be written on, and keeps what is written', async () => {
    await start()
    await back()
    await open()
    expect(title().value).toBe('断网页')
    expect(words()).toBe('第一段第二段离线一离线二')
    expect(prose().getAttribute('contenteditable')).toBe('true')
    expect(document.body.textContent).not.toContain(tcn.under.page.title)
    expect(icon()).toBe('cloud-off')
    // What was said on leaving is over.
    await settle(() => !document.querySelector('[data-sonner-toast][data-removed="false"]'), 'no message', 100)
    // Only looked at, the copy stays as it is.
    const was = kept()
    await back()
    expect(kept()).toBe(was)
    await open()
    await write('<p>离线三</p>')
    await back()
    expect(kept()).toContain('离线三')
    await open()
    expect(words()).toBe('第一段第二段离线一离线二离线三')
    expect(asks()).toBe(false)
  }, 40_000)

  it('opens on it as well while the app is too old for the server, and sends it when it no longer is', async () => {
    await start(false)
    net.clear()
    const old = { code: 'client_too_old', min: '2.0.0' }
    const all = `/api/spaces/${app!.space}/pages/${id}`
    app!.fx.fail('PUT', `${all}/draft`, 426, old, { times: 1000 })
    app!.fx.fail('GET', all, 426, old, { times: 1000 })
    await write('<p>旧版本写的</p>')
    await settle(() => puts().length > 0, 'the refusal', 750)
    await back()
    expect(kept()).toContain('旧版本写的')
    await open()
    expect(words()).toBe('第一段第二段旧版本写的')
    expect(prose().getAttribute('contenteditable')).toBe('true')
    app!.fx.clear()
    await write('<p>更新后写的</p>')
    await settle(() => !!page().draft?.body.includes('更新后写的'), 'the draft', 1000)
    expect(page().draft!.body).toContain('旧版本写的')
  }, 40_000)

  it('opens with a title that was written, over the text as it was last read', async () => {
    await start(false)
    await type(title(), '新的标题')
    await settle(() => icon() === 'cloud-off', 'the failed save', 750)
    await back()
    await open()
    expect(title().value).toBe('新的标题')
    expect(words()).toBe('第一段第二段')
    expect(JSON.parse(kept()!)).not.toHaveProperty('bodyJson')
    await returns()
    await saved()
    expect(page().draft).toMatchObject({ body: '第一段\n\n第二段\n', meta: { title: '新的标题' } })
  }, 40_000)

  it('without its text, a title alone does not open an empty page', async () => {
    await start(false)
    await type(title(), '新的标题')
    await settle(() => icon() === 'cloud-off', 'the failed save', 750)
    await back()
    const copy = JSON.parse(kept()!) as { token: string }
    localStorage.setItem(`pb.draft.${ref()}`, JSON.stringify({ ...copy, token: 'of another window' }))
    await click(link())
    await settle(() => document.body.textContent!.includes(tcn.under.page.title), 'the notice', 750)
    expect(prose()).toBeNull()
  }, 40_000)

  it('without unsent text the page has the notice, as before', async () => {
    await start(false)
    await back()
    await click(link())
    await settle(() => document.body.textContent!.includes(tcn.under.page.title), 'the notice', 750)
    expect(title()).toBeNull()
  }, 40_000)

  it("another person's text is never opened", async () => {
    await start()
    await back()
    const text = kept()!
    localStorage.clear()
    const other = ['somebody', app!.space, id].map(encodeURIComponent).join('/')
    localStorage.setItem(`pb.draft.${other}`, text.replace(ref(), other))
    await click(link())
    await settle(() => document.body.textContent!.includes(tcn.under.page.title), 'the notice', 750)
    expect(title()).toBeNull()
  }, 40_000)
})

describe('when the connection is back', () => {
  async function reopened() {
    await start()
    await back()
    await open()
    net.asked.length = 0
  }

  it('the text goes out once, with what was typed since, in the same editor with the caret where it was', async () => {
    await reopened()
    await write('<p>离线三</p>')
    const same = editor()
    const dom = prose()
    await act(async () => void same.commands.setTextSelection(3))
    await returns()
    // Typed while the page is on its way.
    await act(async () => void same.commands.insertContent('字'))
    await saved()
    await nap(400)
    expect(prose()).toBe(dom)
    expect(editor()).toBe(same)
    expect(same.state.selection.from).toBe(4)
    expect(words()).toBe('第一字段第二段离线一离线二离线三')
    expect(asks()).toBe(false)
    expect(page().draft!.body).toBe('第一字段\n\n第二段\n\n离线一\n\n离线二\n\n离线三\n')
    const bodies = puts().map((p) => p.body)
    expect(new Set(bodies).size).toBe(bodies.length)
    expect(bodies.length).toBeLessThanOrEqual(2)
  }, 40_000)

  it('untouched, it is sent once and nothing more', async () => {
    await reopened()
    await returns()
    await saved()
    await nap(1800)
    expect(puts()).toHaveLength(1)
    expect(page().draft!.body).toBe('第一段\n\n第二段\n\n离线一\n\n离线二\n')
    // Left with a connection it becomes the page.
    await back()
    await settle(() => !page().draft && page().body.includes('离线二'), 'the version', 750)
    expect(kept()).toBeNull()
  }, 40_000)

  it('asks when others have changed the same page, with both texts', async () => {
    await reopened()
    const now = page()
    onServer('PUT', '', { baseRev: now.rev, meta: now.meta, body: '别人的\n' })
    await returns()
    await settle(asks, 'the question', 750)
    expect(words()).toContain('离线二')
    expect(kept()).toContain('离线二')
    expect(puts()).toEqual([])
    expect(page().body).toBe('别人的\n')
  }, 40_000)

  it('asks when an earlier part of the text was taken out of the page meanwhile', async () => {
    await start(false)
    net.clear()
    await write('<p>先存的</p>')
    await settle(() => !!page().draft, 'the draft', 750)
    net.fault(/./, { kind: 'reset' })
    await write('<p>离线</p>')
    await settle(() => icon() === 'cloud-off', 'the failed save', 750)
    await back()
    await open()
    onServer('DELETE', `/draft?version=${encodeURIComponent(page().draft!.version)}`)
    net.asked.length = 0
    await returns()
    await settle(asks, 'the question', 750)
    expect(puts()).toEqual([])
    expect(words()).toContain('离线')
  }, 40_000)

  it('goes on from its own earlier part, that the server has saved meanwhile', async () => {
    await start(false)
    net.clear()
    await write('<p>先存的</p>')
    await settle(() => !!page().draft, 'the draft', 750)
    net.fault(/./, { kind: 'reset' })
    await write('<p>离线</p>')
    await settle(() => icon() === 'cloud-off', 'the failed save', 750)
    await back()
    await open()
    sweepDrafts(app!.fx.data, Date.now() + 180_000, 120_000, 600_000)
    expect(page().draft).toBeUndefined()
    await returns()
    await saved()
    expect(asks()).toBe(false)
    expect(page().draft!.body).toBe('第一段\n\n第二段\n\n先存的\n\n离线\n')
  }, 40_000)

  it.each<[string, () => void]>([
    ['the page is gone', () => void onServer('DELETE')],
    [
      'the page may not be opened any more',
      () =>
        app!.fx.reply(
          'GET',
          `/api/spaces/${app!.space}/pages/${id}`,
          { error: 'no_permission', message: 'no' },
          { status: 403 },
        ),
    ],
  ])(
    '%s: nothing is sent, and the text stays on screen and on this device',
    async (_, change) => {
      await reopened()
      change()
      await write('<p>离线三</p>')
      await returns()
      await settle(() => icon() === 'cloud-alert', 'the failure', 750)
      await nap(1800)
      expect(puts()).toEqual([])
      expect(words()).toContain('离线三')
      expect(kept()).toContain('离线三')
    },
    40_000,
  )

  it('a page that is gone offers the text to be put back when it is opened next', async () => {
    await reopened()
    onServer('DELETE')
    await returns()
    await settle(() => icon() === 'cloud-alert', 'the failure', 750)
    await act(async () => window.history.back())
    await settle(() => title() === null, 'the list', 750)
    await act(async () => window.history.forward())
    await settle(() => document.body.textContent!.includes(t.editor.recoverTitle), 'the offer', 750)
    expect(document.body.textContent).toContain('离线二')
  }, 40_000)

  it('left before the page was read, the text goes by itself, once', async () => {
    const { pace } = await import('@/editor/draftSender')
    const { unsentAfter } = await import('@/editor/unsentTexts')
    Object.assign(pace, { start: [1, 5], back: [1, 5], backForAll: [1, 5], busy: [30, 40] })
    unsentAfter.ms = 30
    await reopened()
    await write('<p>离线三</p>')
    await back()
    await returns()
    await settle(() => kept() === null, 'the text sent', 750)
    await nap(200)
    expect(puts()).toHaveLength(1)
    expect(page().draft!.body).toContain('离线三')
  }, 40_000)

  // Another window that has the page open since before, with the same text.
  it('another window has sent the text already: nothing is sent again, and what it wrote since is shown', async () => {
    await reopened()
    const copy = JSON.parse(kept()!) as { baseRev: string; mark: string }
    const [own, ...rest] = copy.mark.split('_')
    const [who, n] = own!.split('-')
    const later = [`${who}-${(parseInt(n!, 36) + 1).toString(36)}`, ...rest].join('_')
    const { meta } = page()
    const body = '第一段\n\n第二段\n\n离线一\n\n离线二，又写\n'
    onServer('PUT', '/draft', { baseRev: copy.baseRev, meta, body, prev: '', mark: later })
    await returns()
    await settle(() => words()!.includes('又写'), 'its text', 750)
    await nap(1800)
    expect(asks()).toBe(false)
    expect(puts()).toEqual([])
    expect(page().draft!.body).toBe(body)
  }, 40_000)

  it('another window has written something else: it asks, and neither text is lost', async () => {
    await reopened()
    await write('<p>离线三</p>')
    const { meta, rev } = page()
    onServer('PUT', '/draft', { baseRev: rev, meta, body: '另一个窗口\n', prev: '', mark: 'bbbbbbbb-3' })
    await returns()
    await settle(
      () => [...document.querySelectorAll('button')].some((b) => b.textContent === t.conflict.draftKeepMine),
      'the question',
      750,
    )
    expect(puts()).toEqual([])
    expect(page().draft!.body).toBe('另一个窗口\n')
    expect(kept()).toContain('离线三')
  }, 40_000)

  // Another window with the same text wrote on, and was closed before anything answered: its text is the copy now.
  const writeOn = (change: (doc: { content: unknown[] }) => void) => {
    const copy = JSON.parse(kept()!) as { mark: string; bodyJson: { content: unknown[] } }
    change(copy.bodyJson)
    const { mark } = copy
    localStorage.setItem(
      `pb.draft.${ref()}`,
      JSON.stringify({ ...copy, token: 'of another window', mark: `otherwin-2_${mark}` }),
    )
  }
  const line = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })

  it('another window wrote on and was closed: its later text is shown and sent, never the older one', async () => {
    await reopened()
    writeOn((doc) => doc.content.push(line('另一个窗口接着写')))
    await returns()
    await saved()
    await nap(400)
    expect(asks()).toBe(false)
    expect(words()).toBe('第一段第二段离线一离线二另一个窗口接着写')
    expect(puts()).toHaveLength(1)
    expect(page().draft!.body).toBe('第一段\n\n第二段\n\n离线一\n\n离线二\n\n另一个窗口接着写\n')
    // Nothing is left beside it, and it becomes the page.
    expect(Object.keys(localStorage).filter((k) => k.startsWith(`pb.draft.${ref()}/`))).toEqual([])
    await back()
    await settle(() => !page().draft && page().body.includes('接着写'), 'the version', 750)
    expect(kept()).toBeNull()
  }, 40_000)

  it('another window wrote on in Markdown: that text goes out as it was typed', async () => {
    await reopened()
    writeOn((doc) => {
      doc.content.length = 0
    })
    const { bodyJson: _, ...copy } = JSON.parse(kept()!) as Record<string, unknown>
    void _
    const bodyText = '第一段\n\n*  手写的\n'
    localStorage.setItem(`pb.draft.${ref()}`, JSON.stringify({ ...copy, bodyText }))
    await returns()
    await saved()
    expect(words()).toBe('第一段手写的')
    expect(puts()).toHaveLength(1)
    expect(page().draft!.body).toBe(bodyText)
  }, 40_000)

  it('another window wrote on, and others changed the page: it asks with the later text', async () => {
    await reopened()
    writeOn((doc) => doc.content.push(line('另一个窗口接着写')))
    const now = page()
    onServer('PUT', '', { baseRev: now.rev, meta: now.meta, body: '别人的\n' })
    await returns()
    await settle(asks, 'the question', 750)
    expect(puts()).toEqual([])
    expect(words()).toContain('接着写')
    expect(kept()).toContain('接着写')
  }, 40_000)

  it('another window wrote on while the page was being read: its text goes, not the one found first', async () => {
    await reopened()
    const plain = globalThis.fetch
    globalThis.fetch = async (...a: Parameters<typeof fetch>) => {
      const r = await plain(...a)
      const url = a[0] instanceof Request ? a[0].url : String(a[0])
      if (new URL(url, 'http://x').pathname.endsWith(`/pages/${id}`) && !kept()!.includes('接着写'))
        writeOn((doc) => doc.content.push(line('另一个窗口接着写')))
      return r
    }
    await returns()
    await saved()
    globalThis.fetch = plain
    expect(puts()).toHaveLength(1)
    expect(page().draft!.body).toContain('接着写')
    expect(words()).toContain('接着写')
  }, 40_000)

  it('a text that was let go in another window is not sent: it asks, also when it is left without an answer', async () => {
    await reopened()
    localStorage.removeItem(`pb.draft.${ref()}`)
    const { rev } = page()
    await returns()
    await settle(() => document.body.textContent!.includes(t.conflict.goneTitle), 'the question', 750)
    expect(words()).toContain('离线二')
    await act(async () => window.history.back())
    await settle(() => title() === null, 'the list', 750)
    await nap(1800)
    expect(puts()).toEqual([])
    expect(page().rev).toBe(rev)
    await open()
    await settle(asks, 'the question again', 750)
    expect(puts()).toEqual([])
  }, 40_000)

  it.each([
    ['kept', () => t.conflict.keepMine, true],
    ['given up', () => t.conflict.useTheirs, false],
  ])(
    'a text that was let go in another window can be %s',
    async (_, name, mine) => {
      await reopened()
      localStorage.removeItem(`pb.draft.${ref()}`)
      await returns()
      const button = () => [...document.querySelectorAll('button')].find((b) => b.textContent === name())
      await settle(() => !!button(), 'the question', 750)
      await click(button()!)
      await saved()
      expect(words()).toBe(mine ? '第一段第二段离线一离线二' : '第一段第二段')
      expect(puts()).toHaveLength(mine ? 1 : 0)
      if (!mine) expect(kept()).toBeNull()
    },
    40_000,
  )
})
