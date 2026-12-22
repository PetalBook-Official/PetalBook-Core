// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReportTarget } from '@/api/types'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { tmo } from '@/i18n/moderation'
import { moderationEn } from '@/i18n/moderation/en-US'
import { moderationZhCN } from '@/i18n/moderation/zh-CN'
import { ReportDialog } from './ReportDialog'

// The dialog a report is sent with (docs/api.md, "POST /api/reports").

const acting = vi.hoisted(() => ({ current: '0000000000' }))
vi.mock('@/components/layout/TenantProvider', () => ({ useTenant: () => acting }))

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  acting.current = '0000000000'
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const dialog = () => document.querySelector<HTMLElement>('[data-slot="report-dialog"]')!
const button = (label: string) => [...dialog().querySelectorAll('button')].find((b) => b.textContent === label)!
const category = () => dialog().querySelector('select')!
const sends = () => m!.requests.filter((r) => r.method === 'POST' && r.url === '/api/reports')

async function open(kind: 'space' | 'person' = 'space') {
  let target: ReportTarget = { kind: 'space', space: '' }
  const Host = () => <ReportDialog target={target} subject="Team" onClose={() => {}} />
  m = await mount(<Host />, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      const space = (fx.call('POST', '/api/spaces', { name: 'Team' }).body as { id: string }).id
      target = kind === 'space' ? { kind, space } : { kind, user: 'nobody', space }
      return ['/']
    },
  })
  await settle(() => dialog() !== null, 'the dialog')
}

describe('the report dialog', () => {
  it('asks for a reason, and for words when the reason is something else, before it sends', async () => {
    await open()
    await click(button(tmo.report.send))
    expect(dialog().textContent).toContain(tmo.report.errors.category)
    await type(category(), 'other')
    await click(button(tmo.report.send))
    expect(dialog().textContent).toContain(tmo.report.errors.text)
    expect(sends()).toHaveLength(0)
    // Says who sees the name, before anything is sent.
    expect(dialog().querySelector('[data-slot="report-seen"]')!.textContent).toContain(tmo.report.seen)
    for (const [words, dict] of [
      ['The person you report does not.', moderationEn],
      ['被举报的人看不到', moderationZhCN],
    ] as const)
      expect(dict.report.seen).toContain(words)
  })

  it('sends, and says who got it and in how many hours', async () => {
    await open()
    await type(category(), 'spam')
    await click(button(tmo.report.send))
    await settle(() => dialog().querySelector('[data-slot="report-sent"]') !== null, 'the confirmation')
    expect(dialog().textContent).toContain(tmo.report.sentSite(72))
    expect(JSON.parse(sends()[0]!.body!)).toEqual({
      target: { kind: 'space', space: expect.any(String) },
      category: 'spam',
    })
    // In the personal home there is no one else to send to.
    expect(dialog().querySelector('input[type="checkbox"]')).toBeNull()
  })

  it('in an organization offers the site instead, except for the safety of minors', async () => {
    acting.current = '01TNACMEXX'
    await open()
    await type(category(), 'child_safety')
    expect(dialog().querySelector('input[type="checkbox"]')).toBeNull()
    expect(dialog().textContent).toContain(tmo.report.childSafety)
    await type(category(), 'spam')
    await click(dialog().querySelector('input[type="checkbox"]'))
    await click(button(tmo.report.send))
    await settle(() => sends().length === 1, 'the report')
    expect(JSON.parse(sends()[0]!.body!).to).toBe('site')
  })

  it('says so when there is nothing there to report', async () => {
    await open('person')
    await type(category(), 'spam')
    await click(button(tmo.report.send))
    await settle(() => dialog().textContent!.includes(tmo.report.errors.gone), 'the refusal')
  })
})
