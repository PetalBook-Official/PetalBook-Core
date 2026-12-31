// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { api, ApiError } from '@/api/client'
import type { FixtureServer } from '@/api/fixtures/server'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { foreignSpace } from '@/api/fixtures/data/scenes'
import { hereAddress } from '@/lib/orgAddress'
import { t } from '@/i18n'
import { tps } from '@/i18n/pageSharing'
import LinkPage from '@/pages/shared/LinkPage'
import { click, installDomShims, locationText, mount, settle, type FxMounted } from '@/testing/harness'
import { sharedDoc } from './sharedDoc'
import { markdownToDoc } from '@/markdown'

beforeAll(installDomShims)
let logged: unknown[][] = []
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  logged = []
  for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, name).mockImplementation((...args) => void logged.push(args))
})
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

const PAGE = '01FPLAN001'
const OTHER = '01FPLAN002'
let link = { id: '', key: '' }

// Somebody else's space, one of whose pages is open by its link.
function scene(who: 'signedIn' | 'anyone') {
  return (fx: FixtureServer) => {
    const s = foreignSpace(fx, 'Layoffs 2027')
    const page = (id: string, title: string, body: string) => ({
      id,
      folder: 'Secret folder',
      file: `${title}.md`,
      meta: { id, title },
      body,
      updated: Date.parse('2026-12-01T00:00:00Z'),
    })
    s.pages.push(
      page(PAGE, 'Plan', `See [the other](../Secret%20folder/${OTHER}.md) and [a site](https://example.com/).`),
    )
    s.pages.push(page(OTHER, 'Other', 'words'))
    link = { id: '01FLINK001', key: 'k3yk3yk3yk3yk3yk3yk3y_' }
    ;(s.pageSharing ??= {})[PAGE] = { who, link: { ...link, ends: null }, openers: [] }
    return [`/l/${link.id}`]
  }
}

async function open(
  who: 'signedIn' | 'anyone',
  opts: { signIn?: boolean; key?: string | null; before?: (fx: FixtureServer) => void } = {},
) {
  const entries = scene(who)
  m = await mount(null, {
    signIn: opts.signIn,
    fixtures: { mode: 'accounts' },
    routes: [
      { path: '/l/:link', element: <LinkPage /> },
      { path: '/login', element: <p>sign-in page</p> },
      { path: '/s/:space/p/:id', element: <p>in the space</p> },
    ],
    entries: (fx) => {
      const at = entries(fx)
      opts.before?.(fx)
      const key = opts.key === undefined ? link.key : opts.key
      window.history.replaceState(null, '', at[0] + (key === null ? '' : `#${key}`))
      return at
    },
  })
  return m
}

const text = () => document.body.textContent ?? ''
const says = (words: string) => settle(() => text().includes(words), words)
const button = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('button, a')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label,
  )

// The key is in the body of the request that opens the link, and nowhere else the app keeps or sends things.
function expectKeyOnlyInOpen(mounted: FxMounted) {
  for (const r of mounted.requests) {
    expect(r.url).not.toContain(link.key)
    if (!r.url.endsWith(`/links/${link.id}/open`)) expect(r.body ?? '').not.toContain(link.key)
  }
  expect(locationText()).not.toContain(link.key)
  expect(document.title).not.toContain(link.key)
  expect(document.body.innerHTML).not.toContain(link.key)
  expect(JSON.stringify(localStorage)).not.toContain(link.key)
  expect(logged.map((a) => a.map(String).join(' ')).join('\n')).not.toContain(link.key)
}

describe('a page opened by its link', () => {
  it('shows a stranger the page alone, with hidden links as plain words, and keeps the key to the one request', async () => {
    const mounted = await open('anyone')
    await says('See the other and')
    expect(document.querySelector('h1')?.textContent).toBe('Plan')
    expect(document.querySelector('[data-slot="sidebar"]')).toBeNull()
    for (const nothing of ['Layoffs 2027', 'Secret', 'hidden:', OTHER])
      expect(document.body.innerHTML).not.toContain(nothing)
    const links = [...document.querySelectorAll('.pb-prose a')].map((a) => a.getAttribute('href'))
    expect(links).toEqual(['https://example.com/'])
    expect(button(tps.reader.signIn)?.getAttribute('href')).toBe(`/login?return=%2Fl%2F${link.id}`)
    expect(text()).not.toContain(tps.reader.noted)
    expect(mounted.requests.filter((r) => r.url.endsWith('/open'))).toHaveLength(1)
    expect(sessionStorage.getItem('pb.link')).toBeNull()
    expectKeyOnlyInOpen(mounted)
  })

  it('tells a person from outside that they were noted', async () => {
    await open('signedIn', { signIn: true })
    await says('See the other')
    await says(tps.reader.noted)
    expect(button(tps.reader.openApp)).toBeDefined()
  })

  it('asks for a sign-in in its own words, and opens the link after it without the key in any address', async () => {
    const mounted = await open('signedIn')
    await says(tps.reader.signInTitle)
    expect(text()).not.toContain('invitation')
    expect(JSON.parse(sessionStorage.getItem('pb.link')!)).toMatchObject({ link: link.id, key: link.key })
    await click(button(tps.reader.signIn))
    await says('sign-in page')
    expect(locationText()).toBe(`/login?return=%2Fl%2F${link.id}`)
    expectKeyOnlyInOpen(mounted)

    // Back from the sign-in: the address has no `#`.
    await mounted.unmount()
    const waiting = sessionStorage.getItem('pb.link')!
    const { id, key } = link
    await open('signedIn', {
      signIn: true,
      key: null,
      before: () => sessionStorage.setItem('pb.link', waiting.replace(link.key, key).replace(link.id, id)),
    })
    await says('See the other')
    expect(sessionStorage.getItem('pb.link')).toBeNull()
  })

  it('asks for the link again without a key', async () => {
    const mounted = await open('anyone', { key: null })
    await says(tps.reader.againTitle)
    expect(mounted.requests.some((r) => r.url.endsWith('/open'))).toBe(false)
  })

  it('has one answer for a link that does not open', async () => {
    await open('anyone', { key: 'wrong' })
    await says(tps.reader.deadTitle)
    expect(sessionStorage.getItem('pb.link')).toBeNull()
  })

  it('counts the wait after too many tries', async () => {
    vi.spyOn(api, 'openLink').mockRejectedValue(new ApiError(429, 'rate_limited', 'slow', undefined, 30))
    await open('anyone')
    await says(tps.reader.busyTitle)
    expect(text()).toMatch(/30|29/)
    expect((button(tps.reader.retry) as HTMLButtonElement).disabled).toBe(true)
  })

  it('says that an organization asks for its verification', async () => {
    vi.spyOn(api, 'openLink').mockRejectedValue(
      new ApiError(403, 'tenant_sso_required', 'sso', undefined, undefined, undefined, undefined, { tenant: 'T1' }),
    )
    await open('anyone', { signIn: true })
    await says(tps.reader.proofText)
    expect(button(tps.reader.home)).toBeDefined()
    expect(sessionStorage.getItem('pb.link')).toContain(link.id)
  })

  it('says that it cannot be reached, and tries again', async () => {
    const fail = vi.spyOn(api, 'openLink').mockRejectedValueOnce(new ApiError(0, 'network', 'no answer'))
    await open('anyone')
    await says(tps.reader.unreachable)
    fail.mockRestore()
    await click(button(t.list.retry))
    await says('See the other')
  })

  it('takes the page off the screen when it goes while it is open', async () => {
    const mounted = await open('anyone')
    await says('See the other')
    const s = mounted.fx.data.spaces.find((x) => x.info.name === 'Layoffs 2027')!
    s.pageSharing![PAGE].who = 'members'
    s.pageSharing![PAGE].link = null
    await act(async () => void (await mounted.qc.refetchQueries({ queryKey: ['shared', 'state'] })))
    await says(tps.reader.goneTitle)
    expect(text()).not.toContain('See the other')
  })

  describe('on paper', () => {
    const paper = () => document.querySelector('body > [data-slot="no-copies-print"]')?.textContent
    const marked = () => 'noCopies' in document.documentElement.dataset
    const space = (fx: FixtureServer) => fx.data.spaces.find((s) => s.info.name === 'Layoffs 2027')!
    const ask = (mounted: FxMounted) =>
      act(async () => void (await mounted.qc.refetchQueries({ queryKey: ['shared', 'state'] })))

    it('is the page itself where copies may be made', async () => {
      await open('anyone')
      await says('See the other')
      expect(marked()).toBe(false)
      expect(paper()).toBeUndefined()
    })

    it('is only a sentence where they may not, for a visitor and for a person who is signed in', async () => {
      for (const signIn of [false, true]) {
        const mounted = await open('anyone', { signIn, before: (fx) => void (space(fx).info.canExport = false) })
        await says('See the other')
        expect(marked()).toBe(true)
        expect(paper()).toBe(tps.reader.noCopies)
        await mounted.unmount()
        expect(marked()).toBe(false)
        expect(paper()).toBeUndefined()
      }
    })

    it('is only the sentence where the server does not say', async () => {
      const [page, state] = [api.sharedPage, api.sharedPageState]
      const without = <T extends object>(v: T) => {
        const rest = { ...v } as T & { canExport?: boolean }
        delete rest.canExport
        return rest as T
      }
      vi.spyOn(api, 'sharedPage').mockImplementation(async (...a) => without(await page(...a)))
      vi.spyOn(api, 'sharedPageState').mockImplementation(async (...a) => without(await state(...a)))
      await open('anyone')
      await says('See the other')
      expect(marked()).toBe(true)
      expect(paper()).toBe(tps.reader.noCopies)
    })

    it('follows a change while the page is open, both ways, and does not read the page again for it', async () => {
      let fx!: FixtureServer
      const mounted = await open('anyone', { before: (v) => void (fx = v) })
      await says('See the other')
      const reads = () => mounted.requests.filter((r) => r.url.endsWith(`/${PAGE}`)).length
      const before = reads()
      space(fx).info.canExport = false
      await ask(mounted)
      await settle(marked, 'the sentence')
      expect(paper()).toBe(tps.reader.noCopies)
      expect(text()).toContain('See the other')
      space(fx).info.canExport = true
      await ask(mounted)
      await settle(() => !marked(), 'the page again')
      expect(paper()).toBeUndefined()
      expect(reads()).toBe(before)
    })
  })

  it('takes who can read the space to the page there', async () => {
    await open('anyone', {
      signIn: true,
      before: (fx) => {
        const s = fx.data.spaces.find((x) => x.info.name === 'Layoffs 2027')!
        const me = fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!
        s.info.role = 'viewer'
        s.info.permissions = ['read']
        fx.data.area.members[s.info.id] = [{ userId: me.id, role: 'viewer' }]
      },
    })
    await says('in the space')
    expect(locationText()).toMatch(new RegExp(`/p/${PAGE}$`))
    expect(locationText()).not.toContain('#')
  })
})

describe('a place to come back to', () => {
  it('leaves out the key on a link page, and keeps the anchor elsewhere', () => {
    window.history.replaceState(null, '', '/l/abc#secretkey')
    expect(hereAddress()).toBe('/l/abc')
    window.history.replaceState(null, '', '/s/x/p/y#part')
    expect(hereAddress()).toBe('/s/x/p/y#part')
  })
})

describe('the links of a shared text', () => {
  const at = {
    space: 'S1',
    page: 'P1',
    openLinks: ['P2'],
    pageHref: (s: string, p: string) => `/shared/${s}/${p}`,
  }
  it('keeps only the words of a link the reader cannot follow, and points files at the shared page', () => {
    const md = [
      '[open](hidden:abc "P2") [shut](hidden:def) [guess](hidden:ghi "P9") [bad](javascript:alert(1)) [rel](../a.md)',
      '![photo](/_/code/a.png) ![gone](hidden:jkl) [file](/assets/P1/b.pdf)',
    ].join('\n\n')
    const out = JSON.stringify(sharedDoc(at, markdownToDoc(md)))
    expect(out).toContain('"/shared/S1/P2"')
    expect(out).toContain('/api/shared/S1/P1/files/_/code/a.png')
    expect(out).toContain('/api/shared/S1/P1/files/assets/P1/b.pdf')
    for (const nothing of ['hidden:', 'javascript:', '../a.md', 'P9']) expect(out).not.toContain(nothing)
    for (const word of ['shut', 'guess', 'bad', 'rel', 'gone']) expect(out).toContain(word)
  })
})
