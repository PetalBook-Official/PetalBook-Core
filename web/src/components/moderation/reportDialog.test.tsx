// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReportTarget } from '@/api/types'
import { click, installDomShims, mount, settle, type, type FxMounted, press } from '@/testing/harness'
import { act } from 'react'
import { applySession } from '@/api/hooks'
import { Reopen, reopen, hold } from '@/testing/reopen'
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

async function open(
  kind: 'space' | 'person' = 'space',
  delay?: (method: string, url: string) => number | Promise<unknown>,
) {
  let target: ReportTarget = { kind: 'space', space: '' }
  const Host = () => <Reopen>{(close) => <ReportDialog target={target} subject="Team" onClose={close} />}</Reopen>
  m = await mount(<Host />, {
    signIn: true,
    delay,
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

  const words = () => dialog().querySelector('textarea')!.value
  const escapeAndReopen = async () => {
    await press(dialog().querySelector('textarea')!, 'Escape')
    await settle(() => dialog() === null, 'closed')
    await reopen()
    await settle(() => dialog() !== null, 'opened again')
  }

  it('keeps what was typed when it is closed, and drops it on Cancel or once it is sent', async () => {
    await open()
    await type(category(), 'spam')
    await type(dialog().querySelector('textarea')!, 'A prize draw.')
    await escapeAndReopen()
    expect(words()).toBe('A prize draw.')
    expect(category().value).toBe('spam')
    await click(button(tmo.report.cancel))
    await reopen()
    expect(words()).toBe('')
    await type(category(), 'spam')
    await type(dialog().querySelector('textarea')!, 'Again.')
    await click(button(tmo.report.send))
    await settle(() => dialog().querySelector('[data-slot="report-sent"]') !== null, 'the confirmation')
    await click(button(tmo.report.done))
    await reopen()
    expect(words()).toBe('')
  })

  it('keeps what was typed for the organization it was typed in, and no other', async () => {
    acting.current = '01TNACMEXX'
    await open()
    await type(dialog().querySelector('textarea')!, 'For Acme.')
    await press(dialog().querySelector('textarea')!, 'Escape')
    await settle(() => dialog() === null, 'closed')
    acting.current = '01TNOTHERX'
    await reopen()
    await settle(() => dialog() !== null, 'opened again')
    expect(words()).toBe('')
  })

  it('does not close while it is sending', async () => {
    const held = hold('POST', /^\/api\/reports$/)
    await open('space', held.delay)
    await type(category(), 'spam')
    await click(button(tmo.report.send))
    await press(dialog().querySelector('textarea')!, 'Escape')
    expect(dialog()).not.toBeNull()
    expect(button(tmo.report.cancel).disabled).toBe(true)
    await held.release()
    await settle(() => dialog().querySelector('[data-slot="report-sent"]') !== null, 'the confirmation')
  })

  it('does not show another person what was typed', async () => {
    await open()
    await type(dialog().querySelector('textarea')!, 'Mine alone.')
    await press(dialog().querySelector('textarea')!, 'Escape')
    await settle(() => dialog() === null, 'closed')
    await act(async () => applySession(m!.qc, { ...m!.fx.data.auth.users[0]!, id: '01OTHERXXX' }))
    await reopen()
    await settle(() => dialog() !== null, 'opened again')
    expect(words()).toBe('')
  })

  it('says so when there is nothing there to report', async () => {
    await open('person')
    await type(category(), 'spam')
    await click(button(tmo.report.send))
    await settle(() => dialog().textContent!.includes(tmo.report.errors.gone), 'the refusal')
  })
})
