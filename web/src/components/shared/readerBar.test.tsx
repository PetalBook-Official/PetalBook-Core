// @vitest-environment jsdom
// The bar of a shared page shown alone, and what a page says to somebody who may only read it. jsdom lays nothing out:
// the widths the bar measures are given here.

import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { foreignSpace } from '@/api/fixtures/data/scenes'
import type { FixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { tps } from '@/i18n/pageSharing'
import { pageSharingEn } from '@/i18n/pageSharing/en-US'
import { pageSharingZhCN } from '@/i18n/pageSharing/zh-CN'
import LinkPage from '@/pages/shared/LinkPage'
import SharedRoute from '@/pages/shared/SharedRoute'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

beforeAll(installDomShims)
beforeAll(() => {
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
})
beforeAll(() => import('./SharedEditor').then(() => undefined))
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
})

const PAGE = '01FPLAN001'

async function open(access: 'read' | 'edit', signIn = true) {
  m = await mount(null, {
    signIn,
    fixtures: { mode: 'accounts' },
    routes: [
      { path: '/shared/:space/:id', element: <SharedRoute /> },
      // Signed out, a page is there only by its link.
      { path: '/l/:link', element: <LinkPage /> },
    ],
    entries: (fx: FixtureServer) => {
      const me = fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!
      Object.assign(me, { siteAdmin: false, role: 'member', permissions: [] })
      const space = foreignSpace(fx, 'Layoffs 2027')
      space.pages.push({ id: PAGE, folder: '', file: 'Plan.md', meta: { title: 'Plan' }, body: 'Agenda', updated: 0 })
      space.pageSharing = {
        [PAGE]: signIn
          ? { who: 'members', link: null, openers: [], people: [{ user: me.id, access, at: 0, by: me.id }] }
          : { who: 'anyone', link: { id: '01FLINK001', key: 'k', ends: null }, openers: [] },
      }
      if (signIn) return [`/shared/${space.info.id}/${PAGE}`]
      window.history.replaceState(null, '', '/l/01FLINK001#k')
      return ['/l/01FLINK001']
    },
  })
  await settle(() => !!document.querySelector('[data-slot="reader"] article'), 'the page')
}

const bar = () => document.querySelector<HTMLElement>('[data-slot="reader"] > header')!
const logo = () => bar().querySelector('img')!
const wayOn = () => bar().querySelector<HTMLAnchorElement>('a')!
const classes = (el: Element) => el.className.split(/\s+/)
const mark = () => document.querySelector<HTMLElement>('[data-slot="view-only"]')

describe('the logo of the bar', () => {
  it('has one size, signed in or out, edited or read', async () => {
    for (const access of ['read', 'edit'] as const) {
      await open(access)
      expect(classes(logo())).toEqual(expect.arrayContaining(['size-6', 'shrink-0']))
      await m!.unmount()
    }
  })
})

describe('the bar', () => {
  it('is the app’s own: its strip, its round buttons, the language and theme in one group', async () => {
    await open('edit')
    expect(classes(bar())).toEqual(expect.arrayContaining(['bar-strip', 'bar-line', 'bar-icons', 'sticky']))
    const group = bar().querySelector('[data-slot="bar-group"]')!
    for (const name of [t.language.label, t.theme.toggle])
      expect(classes(group.querySelector(`[aria-label="${name}"]`)!)).toContain('bar-button')
    await settle(() => !!group.querySelector('[data-slot="save-state"]'), 'the save state')
    await settle(() => group.getAttribute('data-n') === '3', 'the count of the group')
    expect(classes(wayOn())).toContain('bar-button')
    expect(wayOn().getAttribute('aria-label')).toBe(tps.reader.openApp)
  })

  // The widths a narrow screen would find: the bar fits from `from` on.
  const narrow = (from: number) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return Number(this.dataset.fold ?? from) < from ? 400 : 300
    })
  }

  it('gives up the name first, then the button’s words, then the words for an icon', async () => {
    for (const step of [0, 1, 2, 3]) {
      narrow(step)
      await open('read')
      expect(bar().dataset.fold).toBe(String(step))
      await m!.unmount()
      vi.restoreAllMocks()
    }
    await open('read')
    const name = [...bar().querySelectorAll('span')].find((s) => s.textContent === t.appName)!
    expect(classes(name)).toContain('fold-1:sr-only')
    const [full, short] = [...wayOn().querySelectorAll('span:not([aria-hidden])')]
    expect([full!.textContent, short!.textContent]).toEqual([tps.reader.openApp, tps.reader.open])
    expect(classes(full!)).toContain('fold-2:hidden')
    expect(classes(short!)).toEqual(expect.arrayContaining(['hidden', 'fold-2:inline', 'fold-3:hidden']))
    expect(classes(wayOn().querySelector('svg')!.parentElement!)).toEqual(
      expect.arrayContaining(['[&>svg]:hidden', 'fold-3:[&>svg]:block']),
    )
    expect(classes(wayOn())).toContain('fold-3:px-0')
  })

  it('has the way to sign in as an icon once folded, with its words still said', async () => {
    await open('read', false)
    expect(wayOn().getAttribute('aria-label')).toBe(tps.reader.signIn)
    expect([...wayOn().querySelectorAll('span:not([aria-hidden])')].map((s) => s.textContent)).toEqual([
      tps.reader.signIn,
    ])
    expect(classes(wayOn().querySelector('span')!)).toContain('fold-3:hidden')
  })

  it('says when the page has gone under it', async () => {
    await open('read')
    expect(bar().hasAttribute('data-scrolled')).toBe(false)
    Object.defineProperty(window, 'scrollY', { value: 70, configurable: true })
    await act(async () => void document.dispatchEvent(new Event('scroll')))
    expect(bar().hasAttribute('data-scrolled')).toBe(true)
  })
})

describe('a page one may only read', () => {
  it('says so beside the day it changed, with the eye', async () => {
    for (const signIn of [true, false]) {
      await open('read', signIn)
      expect(mark()!.textContent).toBe(tps.reader.viewOnly)
      expect(mark()!.querySelector('svg.lucide-eye')).not.toBeNull()
      expect(mark()!.parentElement!.textContent).toContain(tps.reader.updated('').trim())
      await m!.unmount()
    }
  })

  it('says nothing extra where the page may be edited', async () => {
    await open('edit')
    await settle(() => !!document.querySelector('[data-slot="shared-editor"]'), 'the editor')
    expect(mark()).toBeNull()
  })

  it('has its words in both languages', () => {
    expect([pageSharingZhCN.reader.viewOnly, pageSharingEn.reader.viewOnly]).toEqual(['只读', 'View only'])
    expect([pageSharingZhCN.reader.open, pageSharingEn.reader.open]).toEqual(['打开', 'Open'])
  })
})
