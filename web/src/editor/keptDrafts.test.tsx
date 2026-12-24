// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import {
  getTermsNeeded,
  onForbidden,
  onHold,
  onSignedOut,
  onSpaceAccess,
  onTenantGate,
  onUnavailable,
  setTermsNeeded,
} from '@/api/client'
import { sharedSpace } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { RescuedTexts } from '@/components/RescuedTexts'
import { t } from '@/i18n'
import { dismissRescued, rescuedTexts } from '@/lib/rescuedText'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import type { Page } from '@/api/types'
import { draftRef, draftsToOpen, loadDraft, saveDraft, type DraftContent } from './draftStore'
import { offerOthers } from './keptDrafts'

// Drafts in this browser that were never sent and whose page or space is gone: shown to their owner, and stored until
// the owner lets them go.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  rescuedTexts().forEach(dismissRescued)
})

const YEAR = 365 * 24 * 60 * 60 * 1000
const content = (text: string, over: Partial<DraftContent> = {}): DraftContent => ({
  baseRev: 'r',
  fields: { title: text, subtitle: '', source: [], tags: [] },
  bodyText: `${text}的正文\n`,
  savedAt: Date.now() - YEAR,
  token: text,
  ...over,
})
const texts = () => [...document.querySelectorAll('textarea')].map((x) => x.value)
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === label)!

async function show(put: (fx: FxMounted['fx'], own: string) => void) {
  let own = ''
  m = await mount(<RescuedTexts />, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      own = fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id
      put(fx, own)
      return ['/']
    },
  })
  return own
}

describe('drafts left over in this browser', () => {
  it('those of a page or space that is gone, or that the person may only read, are shown to their owner alone', async () => {
    let left: string[] = []
    let quiet: string[] = []
    await show((fx, own) => {
      const mine = sharedSpace(fx.data, 'owner').info.id
      const reading = sharedSpace(fx.data, 'viewer').info.id
      const on = fx.on(mine) as (method: string, path: string, body?: unknown) => { body: { id: string } }
      const there = on('POST', '/pages', { folder: '', meta: { title: 'x' }, body: '在\n' }).body.id
      left = [draftRef(own, mine, 'GONE'), draftRef(own, 'NOSPACE', 'P'), draftRef(own, reading, 'P')]
      quiet = [draftRef(own, mine, there), draftRef('someone', mine, 'GONE')]
      ;['页面没了', '空间没了', '只能读'].forEach((x, i) => saveDraft(left[i], content(x)))
      ;['页面还在', '别人的'].forEach((x, i) => saveDraft(quiet[i], content(x)))
    })
    await settle(() => rescuedTexts().length === 3, 'the three')
    for (const x of ['页面没了', '空间没了', '只能读'])
      expect(rescuedTexts().some((v) => v.text.includes(`title: ${x}`) && v.text.includes(`${x}的正文`))).toBe(true)
    // One at a time, with how many more there are; put off, all are.
    expect(texts()).toEqual([rescuedTexts()[0].text])
    expect(document.body.textContent).toContain(t.modes.rescued.keptTitle)
    expect(document.body.textContent).toContain(t.modes.rescued.keptMore(2))
    await act(async () => button(t.modes.rescued.later).click())
    expect(texts()).toEqual([])
    for (const ref of [...left, ...quiet]) expect(loadDraft(ref)).not.toBeNull()
  })

  it('stays stored when put off, and goes when discarded', async () => {
    let ref = ''
    await show((_, own) => saveDraft((ref = draftRef(own, 'NOSPACE', 'P')), content('旧文字')))
    await settle(() => texts().length === 1, 'the text')
    await act(async () => button(t.modes.rescued.later).click())
    expect(texts()).toEqual([])
    expect(loadDraft(ref)).not.toBeNull()
    await m!.unmount()
    await show(() => {})
    await settle(() => texts().length === 1, 'the text again')
    await act(async () => button(t.modes.rescued.dismiss).click())
    expect(texts()).toEqual([])
    expect(loadDraft(ref)).toBeNull()
  })

  it('one whose text the page has goes, unseen', async () => {
    let ref = ''
    await show((fx, own) => {
      const mine = sharedSpace(fx.data, 'owner').info.id
      const on = fx.on(mine) as (method: string, path: string, body?: unknown) => { body: { id: string } }
      const id = on('POST', '/pages', { folder: '', meta: { title: '存好了' }, body: '存好了的正文\n' }).body.id
      saveDraft((ref = draftRef(own, mine, id)), content('存好了'))
    })
    await settle(() => loadDraft(ref) === null, 'the draft gone')
    expect(texts()).toEqual([])
  })

  it.each([
    [403, 'terms_required', { layer: 'site', version: '2' }],
    [403, 'tenant_sso_required', { tenant: 'other' }],
    [403, 'passkey_required', {}],
    [403, 'forbidden', {}],
    [403, 'no_permission', {}],
    [401, 'unauthenticated', {}],
    [503, 'unavailable', {}],
  ])('a check in the background that is refused with %i %s changes nothing in the app', async (status, code, extra) => {
    const heard: string[] = []
    const off = [
      onForbidden(() => heard.push('forbidden')),
      onHold(() => heard.push('hold')),
      onSignedOut(() => heard.push('signed out')),
      onSpaceAccess(() => heard.push('access')),
      onTenantGate(() => heard.push('gate')),
      onUnavailable(() => heard.push('unavailable')),
    ]
    try {
      let ref = ''
      await show((fx, own) => {
        fx.fail('GET', '/api/spaces/ELSEWHERE/tenant', status, { code, ...extra })
        saveDraft((ref = draftRef(own, 'ELSEWHERE', 'P')), content('别处的'))
      })
      const asked = () => m!.fx.requests.some((r) => JSON.stringify(r).includes('/ELSEWHERE/tenant'))
      await settle(asked, 'the check')
      await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
      expect(heard).toEqual([])
      expect(getTermsNeeded()).toBeNull()
      expect(texts()).toEqual([])
      expect(loadDraft(ref)).not.toBeNull()
    } finally {
      off.forEach((f) => f())
      setTermsNeeded(null)
    }
  })

  it('one that cannot be checked does not hide the later ones', async () => {
    await show((fx, own) => {
      const mine = sharedSpace(fx.data, 'owner').info.id
      fx.fail('GET', '/api/spaces/SSO/tenant', 403, { code: 'tenant_sso_required', tenant: 'other' })
      fx.fail('GET', `/api/spaces/${mine}/pages/BROKEN`, 500, { code: 'internal' })
      saveDraft(draftRef(own, 'SSO', 'P'), content('一', { savedAt: Date.now() - 4 * YEAR }))
      saveDraft(draftRef(own, mine, 'BROKEN'), content('二', { savedAt: Date.now() - 3 * YEAR }))
      saveDraft(draftRef(own, mine, 'GONE'), content('三'))
    })
    await settle(() => rescuedTexts().length === 1, 'the later one')
    expect(rescuedTexts()[0].title).toBe('三')
  })

  it.each([
    [401, 'unauthenticated'],
    [429, 'rate_limited'],
  ])('after a %i nothing more is asked', async (status, code) => {
    await show((fx, own) => {
      fx.fail('GET', '/api/spaces/FIRST/tenant', status, { code })
      saveDraft(draftRef(own, 'FIRST', 'P'), content('一', { savedAt: Date.now() - 2 * YEAR }))
      saveDraft(draftRef(own, 'NOSPACE', 'P'), content('二'))
    })
    const asked = (x: string) => m!.fx.requests.some((r) => JSON.stringify(r).includes(`/${x}/tenant`))
    await settle(() => asked('FIRST'), 'the check')
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(asked('NOSPACE')).toBe(false)
  })

  it('a body this version cannot turn into Markdown is shown as plain text, and the next ones too', async () => {
    const strange = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '第一段' }] },
        { type: 'fromTheFuture', content: [{ type: 'paragraph', content: [{ type: 'text', text: '第二段' }] }] },
        { type: 'futureFormula', attrs: { latex: 'x^2', id: null } },
      ],
    }
    await show((fx, own) => {
      const mine = sharedSpace(fx.data, 'owner').info.id
      const on = fx.on(mine) as (method: string, path: string, body?: unknown) => { body: { id: string } }
      const there = on('POST', '/pages', { folder: '', meta: { title: 'x' }, body: '在\n' }).body.id
      const odd = { bodyText: undefined, bodyJson: strange, savedAt: Date.now() - 2 * YEAR }
      saveDraft(draftRef(own, 'NOSPACE', 'P'), content('读不懂的', odd as Partial<DraftContent>))
      // Its page is there, but could not offer it either.
      saveDraft(draftRef(own, mine, there), content('页面还在', odd as Partial<DraftContent>))
      saveDraft(draftRef(own, 'NOSPACE', 'Q'), content('读得懂的'))
    })
    await settle(() => rescuedTexts().length === 3, 'all')
    expect(rescuedTexts().map((x) => x.title)).toContain('页面还在')
    expect(rescuedTexts()[0].text).toContain('title: 读不懂的')
    expect(rescuedTexts()[0].text).toContain('第一段\n\n第二段\n\nx^2')
  })

  it('one put beside the draft of its page is left for the page to offer, and is shown at any age when that cannot read it', async () => {
    let ref = ''
    await show((fx, own) => {
      const mine = sharedSpace(fx.data, 'owner').info.id
      const on = fx.on(mine) as (method: string, path: string, body?: unknown) => { body: { id: string } }
      const id = on('POST', '/pages', { folder: '', meta: { title: 'x' }, body: '在\n' }).body.id
      const odd = { bodyText: undefined, bodyJson: { type: 'doc', content: [{ type: 'fromTheFuture' }] } }
      saveDraft(`${draftRef(own, mine, id)}/a`, content('读得懂的', { savedAt: Date.now() - 1 }))
      saveDraft((ref = `${draftRef(own, mine, id)}/b`), content('放在一旁', { savedAt: Date.now(), ...odd }))
    })
    await settle(() => rescuedTexts().length === 1, 'the text')
    expect(rescuedTexts()[0].title).toBe('放在一旁')
    expect(loadDraft(ref)).not.toBeNull()
  })

  it('a page opened with one of two texts shows the other to copy, unless the server has it', () => {
    const page = {
      id: 'P',
      path: 'p.md',
      folder: '',
      rev: 'r',
      updated: '2026-12-01T00:00:00Z',
      meta: { id: 'P', title: '存好了' },
      body: '存好了的正文\n',
    } as Page
    const main = draftRef('me', 'S', 'P')
    saveDraft(main, content('这份打开了'))
    saveDraft(`${main}/a`, content('另一个窗口的'))
    saveDraft(`${main}/b`, content('存好了'))
    const { local, others } = draftsToOpen(main)
    expect(local?.token).toBe('这份打开了')
    offerOthers(page, others)
    expect(rescuedTexts().map((x) => x.title)).toEqual(['另一个窗口的'])
    expect(loadDraft(`${main}/b`)).toBeNull()
    rescuedTexts()[0].discard!()
    expect(loadDraft(`${main}/a`)).toBeNull()
    expect(loadDraft(main)).not.toBeNull()
  })

  it('nothing is shown on the sign-in page', async () => {
    m = await mount(<RescuedTexts />, {
      fixtures: { mode: 'accounts' },
      entries: () => {
        saveDraft(draftRef('someone', 'NOSPACE', 'P'), content('别人的'))
        return ['/']
      },
    })
    await new Promise((r) => setTimeout(r, 50))
    expect(texts()).toEqual([])
  })
})
