// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { sharedSpace } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { RescuedTexts } from '@/components/RescuedTexts'
import { t } from '@/i18n'
import { dismissRescued, rescuedTexts } from '@/lib/rescuedText'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { draftRef, loadDraft, saveDraft, type DraftContent } from './draftStore'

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
