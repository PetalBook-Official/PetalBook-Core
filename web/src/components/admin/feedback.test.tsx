// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { seedOrgFeedback, seedSiteFeedback, type FeedbackRec } from '@/api/fixtures/data/feedback'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tfba } from '@/i18n/feedbackAdmin'
import { absoluteTime } from '@/lib/time'
import { addTenant } from '@/testing/adminScene'
import {
  asPhone,
  chooseChip,
  click,
  installDomShims,
  mount,
  settle,
  type,
  type FxMounted,
  press,
} from '@/testing/harness'
import { hold } from '@/testing/reopen'
import { AdminGate } from './AdminGate'

// The administration's Feedback list (docs/api.md, "Feedback"): in the site's console what was sent to the site, in an
// organization's what was sent to the organization; the open and the closed, one item in full, and closing it with an
// optional reply. What people wrote is shown as plain text.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)

let tenant = ''
async function open(
  path: 'site' | 'org',
  scene?: (d: FixtureData, tenant: string) => void,
  list = true,
  delay?: (method: string, url: string) => number | Promise<unknown>,
) {
  await m?.unmount()
  m = await mount(routes, {
    signIn: true,
    delay,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        d.features['features.tenancy'] = true
        tenant = addTenant(d, 'acme', 'Acme').id
        d.admin.scopeTenants.push(tenant)
        seedSiteFeedback(d.admin.feedback.items)
        seedOrgFeedback(d.admin.feedback.items, tenant)
        scene?.(d, tenant)
      },
    },
    entries: () => [path === 'site' ? '/admin/feedback/feedback' : `/admin/t/${tenant}/feedback/feedback`],
  })
  if (!list) return await settle(() => document.querySelector('nav') !== null, 'the console')
  await settle(
    () =>
      panel() !== null && document.querySelector('[data-slot="feedback-row"], [data-slot="feedback-empty"]') !== null,
    'the list',
  )
}
const panel = () => document.querySelector<HTMLElement>('[data-slot="feedback-panel"]')
const rowIds = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="feedback-row"]')].map((r) => r.dataset.feedback)
const row = (id: string) => document.querySelector<HTMLElement>(`[data-slot="feedback-row"][data-feedback="${id}"]`)!
// The whole open dialog once an item is loaded in it (its header, body and footer).
const detail = () => document.querySelector<HTMLElement>('[data-slot="feedback-detail"]:has([data-feedback-state])')
const reads = () => m!.requests.filter((r) => r.method === 'GET' && r.url.startsWith('/api/admin/feedback?'))
async function openItem(id: string) {
  await click(row(id).querySelector('button'))
  await settle(() => detail() !== null, 'the detail')
}
const closeButton = () =>
  [...document.querySelectorAll<HTMLButtonElement>('[data-slot="feedback-detail"] button')].find(
    // While its request runs, the button also holds the name of the wait, said and not shown.
    (b) => (b.querySelector('[data-slot="button-words"]') ?? b).textContent === tfba.close.button,
  )!

describe('the Feedback page of the site’s console', () => {
  it('is in the sidebar and lists what was sent to the site, open first and newest first', async () => {
    await open('site')
    expect(document.querySelector('nav')!.textContent).toContain(tc.sections.feedback)
    expect(rowIds()).toEqual(['01FBSITE01', '01FBSITE02', '01FBSITE03'])
    expect(reads()[0]!.url).toBe('/api/admin/feedback?to=site&state=open')
    // The site's console names no scope.
    expect(reads()[0]!.scope).toBeNull()
  })

  it('shows the closed ones with the other filter', async () => {
    await open('site')
    await chooseChip('state', tfba.filter.closed)
    await settle(() => rowIds().includes('01FBSITE04'), 'the closed')
    expect(rowIds()).toEqual(['01FBSITE04', '01FBSITE05'])
    expect(reads().at(-1)!.url).toBe('/api/admin/feedback?to=site&state=closed')
    expect(document.querySelector('[data-chip="state"]')!.textContent).toContain(
      tc.chips.set(tfba.filter.label, tfba.filter.closed),
    )
  })

  it('shows a row’s kind, excerpt, sender, date, screenshot and replied marks', async () => {
    await open('site')
    const r = row('01FBSITE01')
    expect(r.textContent).toContain(tfba.kinds.problem)
    expect(r.textContent).toContain('The page list is slow')
    // The "From" column says the name; the header says what it is.
    expect(r.textContent).toContain('Ada Lovelace')
    expect(r.querySelector('time')!.getAttribute('datetime')).toBe('2026-12-09T18:20:00Z')
    expect(r.querySelector('[data-slot="feedback-shot"]')).not.toBeNull()
    expect(row('01FBSITE02').querySelector('[data-slot="feedback-shot"]')).toBeNull()
    await chooseChip('state', tfba.filter.closed)
    await settle(() => rowIds().includes('01FBSITE04'), 'the closed')
    expect(row('01FBSITE04').querySelector('[data-slot="feedback-replied"]')).not.toBeNull()
    expect(row('01FBSITE05').querySelector('[data-slot="feedback-replied"]')).toBeNull()
  })

  it('keeps the state as a chip that is always set, with no way to clear it to "all"', async () => {
    await open('site')
    const chip = document.querySelector('[data-chip="state"]')!
    expect(chip.textContent).toContain(tc.chips.set(tfba.filter.label, tfba.filter.open))
    expect(chip.querySelector(`button[aria-label="${tc.chips.clear(tfba.filter.label)}"]`)).toBeNull()
  })

  it('shows each item with its state as a dot, open ones as a warning', async () => {
    await open('site')
    expect(row('01FBSITE01').querySelector('[data-slot="status-dot"]')!.getAttribute('data-tone')).toBe('warning')
    await chooseChip('state', tfba.filter.closed)
    await settle(() => rowIds().includes('01FBSITE04'), 'the closed')
    expect(row('01FBSITE04').querySelector('[data-slot="status-dot"]')!.getAttribute('data-tone')).toBe('neutral')
  })

  it('is stacked cards on a phone, a tap opening the item', async () => {
    const back = asPhone()
    try {
      await open('site')
      expect(document.querySelector('table')).toBeNull()
      expect(document.querySelector('[data-slot="columns-hidden"]')).toBeNull()
      expect(row('01FBSITE01').closest('[data-slot="data-cards"]')).not.toBeNull()
      await click(row('01FBSITE01').querySelector('button'))
      await settle(() => detail() !== null, 'the detail')
    } finally {
      back()
    }
  })

  it('loads more with the next cursor', async () => {
    await open('site', (d) => {
      for (let i = 0; i < 60; i++) {
        const text = `Item ${i}`
        d.admin.feedback.items.push({
          id: `BULK${String(i).padStart(3, '0')}`,
          to: 'site',
          kind: 'idea',
          state: 'open',
          excerpt: text,
          text,
          page: '',
          from: { id: 'u', username: 'u', name: 'U' },
          created: new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString(),
          hasScreenshot: false,
          replied: false,
          diagnostics: null,
          reply: '',
          closed: null,
          screenshot: null,
          tenant: null,
          senderId: 'u',
          shot: null,
        } satisfies FeedbackRec)
      }
    })
    expect(rowIds()).toHaveLength(50)
    const more = [...panel()!.querySelectorAll('button')].find((b) => b.textContent === tfba.more)!
    await click(more)
    await settle(() => rowIds().length === 63, 'the rest')
    expect(reads().at(-1)!.url).toMatch(/cursor=/)
    expect([...panel()!.querySelectorAll('button')].some((b) => b.textContent === tfba.more)).toBe(false)
  })

  it('says when there is nothing', async () => {
    await open('site', (d) => void (d.admin.feedback.items = d.admin.feedback.items.filter((f) => f.to !== 'site')))
    expect(panel()!.querySelector('[data-slot="feedback-empty"]')!.textContent).toBe(tfba.empty.open)
  })

  it('is not offered to a person who holds no key for it: the section has its settings alone', async () => {
    await open(
      'site',
      (d) => {
        d.auth.users[0]!.permissions = d.auth.users[0]!.permissions!.filter((k) => k !== 'site.feedback.read')
      },
      false,
    )
    // The rest of the console is there; this page is not, only the setting that turns feedback on.
    expect(document.querySelector('nav')!.textContent).toContain(tc.sections.audit)
    await settle(() => document.querySelector('[data-key="features.feedback"]') !== null, 'the setting')
    expect(panel()).toBeNull()
    expect(document.querySelector('a[href="/admin/feedback/feedback"]')).toBeNull()
  })

  it('names the client that sent it, with the user agent and the interface build in words', async () => {
    await open('site', (d) => {
      const item = d.admin.feedback.items.find((f) => f.id === '01FBSITE01')!
      const client = { platform: 'desktop', os: 'windows', browser: '', version: '1.2.0', build: 'b' }
      item.diagnostics = { userAgent: 'Mozilla/5.0 long', client }
    })
    await openItem('01FBSITE01')
    const diag = detail()!.querySelector('[data-slot="feedback-diagnostics"]')!
    expect(diag.textContent).toContain('PetalBook for Windows 1.2.0')
    expect(diag.textContent).toContain('Mozilla/5.0 long')
    expect(diag.textContent).toContain(tfba.detail.diag.build)
    expect(diag.querySelector('[title]')).toBeNull()
  })

  it('shows diagnostics without a version when there is none (feedback to an organization has none)', async () => {
    await open('site', (d) => {
      const item = d.admin.feedback.items.find((f) => f.id === '01FBSITE01')!
      item.diagnostics = { userAgent: 'Firefox', screen: '1x1' }
    })
    await openItem('01FBSITE01')
    const diag = detail()!.querySelector('[data-slot="feedback-diagnostics"]')!
    expect(diag.textContent).toContain('Firefox')
    expect(diag.querySelectorAll('dt')).toHaveLength(2)
    expect(diag.textContent).not.toContain(tfba.detail.diag.version)
  })

  it('shows everything of an item as plain text, with its diagnostics, page and screenshot', async () => {
    await open('site')
    await openItem('01FBSITE03')
    const text = detail()!.querySelector('[data-slot="feedback-text"]')!
    expect(text.textContent).toBe(
      '<img src=x onerror=alert(1)> <script>alert("xss")</script> **not bold** [not a link](https://example.com)',
    )
    expect(text.children).toHaveLength(0)
    expect(detail()!.querySelector('img, script, a, strong')).toBeNull()
    expect(text.className).toContain('whitespace-pre-wrap')
    expect(detail()!.querySelector('[data-slot="feedback-page"]')!.textContent).toBe('/settings')

    await click(document.querySelector('[data-slot="dialog-close"]'))
    await settle(() => detail() === null, 'the detail to close')
    await openItem('01FBSITE01')
    // Line breaks are the sender's, kept by the style and not by markup.
    expect(detail()!.querySelector('[data-slot="feedback-text"]')!.textContent).toContain('Steps:\n1. Open the space')
    const diag = detail()!.querySelector('[data-slot="feedback-diagnostics"]')!.textContent!
    for (const v of ['0.9.4', 'Safari', '1512x982', 'en-US']) expect(diag).toContain(v)
    const img = detail()!.querySelector<HTMLImageElement>('[data-slot="feedback-image"]')!
    expect(img.getAttribute('src')).toBe('/api/admin/feedback/01FBSITE01/screenshot')
    expect(img.className).toContain('max-w-full')
    expect(detail()!.textContent).toContain('Ada Lovelace')
    expect(detail()!.textContent).toContain(tfba.detail.state.open)
  })

  it('keeps the close action in the footer of the dialog, outside the scrolling body', async () => {
    await open('site')
    await openItem('01FBSITE02')
    const box = document.querySelector<HTMLElement>('[data-slot="feedback-detail"]')!
    const foot = box.querySelector<HTMLElement>('[data-slot="dialog-footer"]')!
    const body = box.querySelector<HTMLElement>('[data-slot="dialog-body"]')!
    expect(foot.contains(closeButton())).toBe(true)
    expect(body.contains(closeButton())).toBe(false)
    expect(body.querySelector('textarea')).not.toBeNull()
    expect(body.contains(box.querySelector('[data-slot="dialog-header"]'))).toBe(false)
  })

  it('closes with a reply that is sent as typed, and then shows the reply and who closed it', async () => {
    await open('site')
    await openItem('01FBSITE02')
    await type(detail()!.querySelector('textarea')!, '  Thanks, <b>noted</b>.\nSee you.  ')
    await click(closeButton())
    await settle(() => detail()!.querySelector('[data-slot="feedback-closed"]') !== null, 'the closed item')
    const patch = m!.requests.find((r) => r.method === 'PATCH')!
    expect(patch.url).toBe('/api/admin/feedback/01FBSITE02')
    expect(JSON.parse(patch.body!)).toEqual({ state: 'closed', reply: 'Thanks, <b>noted</b>.\nSee you.' })
    const closed = detail()!.querySelector('[data-slot="feedback-closed"]')!
    expect(closed.querySelector('[data-slot="feedback-reply"]')!.textContent).toBe('Thanks, <b>noted</b>.\nSee you.')
    expect(closed.querySelector('b')).toBeNull()
    expect(closed.textContent).toContain('管理员')
    expect(detail()!.querySelector('textarea')).toBeNull()
    // The list moved on: it is no longer among the open.
    await click(document.querySelector('[data-slot="dialog-close"]'))
    await settle(() => !rowIds().includes('01FBSITE02'), 'the list to move on')
  })

  it('keeps a reply that was not sent when the item is closed, for that item alone', async () => {
    await open('site')
    const reply = () => detail()!.querySelector('textarea')!
    const leave = async () => {
      await press(reply(), 'Escape')
      await settle(() => detail() === null, 'the item closed')
    }
    await openItem('01FBSITE02')
    await type(reply(), 'Half an answer')
    await leave()
    await openItem('01FBSITE01')
    expect(reply().value).toBe('')
    await leave()
    await openItem('01FBSITE02')
    expect(reply().value).toBe('Half an answer')
  })

  it('does not close while a reply is on its way, and drops the reply once it is sent', async () => {
    const held = hold('PATCH', /feedback\//)
    await open('site', undefined, true, held.delay)
    await openItem('01FBSITE02')
    const reply = () => detail()!.querySelector('textarea')!
    await type(reply(), 'Thanks.')
    await click(closeButton())
    await settle(() => closeButton().disabled, 'on its way')
    await press(reply(), 'Escape')
    await click(document.querySelector('[data-slot="dialog-close"]'))
    expect(detail()).not.toBeNull()
    await held.release()
    await settle(() => detail()!.querySelector('[data-slot="feedback-closed"]') !== null, 'closed')
    await click(document.querySelector('[data-slot="dialog-close"]'))
    await settle(() => detail() === null, 'the item closed')
    // Open again, as if it were: nothing of the reply is left.
    const item = m!.fx.data.admin.feedback.items.find((f) => f.id === '01FBSITE02')!
    item.state = 'open'
    item.closed = null
    await act(async () => void (await m!.qc.invalidateQueries()))
    await settle(() => row('01FBSITE02') !== null, 'listed again')
    await openItem('01FBSITE02')
    await settle(() => detail()?.querySelector('textarea') != null, 'the reply field')
    expect(reply().value).toBe('')
  })

  it('closes without a reply when none is written', async () => {
    await open('site')
    await openItem('01FBSITE02')
    await click(closeButton())
    await settle(() => detail()!.querySelector('[data-slot="feedback-closed"]') !== null, 'closed')
    expect(JSON.parse(m!.requests.find((r) => r.method === 'PATCH')!.body!)).toEqual({ state: 'closed' })
    expect(detail()!.querySelector('[data-slot="feedback-reply"]')).toBeNull()
    expect(detail()!.textContent).toContain(tfba.detail.noReply)
  })

  it('shows a closed item’s reply and closer', async () => {
    await open('site')
    await chooseChip('state', tfba.filter.closed)
    await settle(() => rowIds().includes('01FBSITE04'), 'the closed')
    await openItem('01FBSITE04')
    const closed = detail()!.querySelector('[data-slot="feedback-closed"]')!
    expect(closed.querySelector('[data-slot="feedback-reply"]')!.textContent).toContain('Fixed in 0.9.4')
    expect(closed.textContent).toContain(tfba.detail.closedBy('管理员', absoluteTime('2026-12-03T08:30:00Z')))
    expect(detail()!.querySelector('textarea')).toBeNull()
  })

  it('stops a reply over 2,000 characters, and says when someone else closed it first', async () => {
    await open('site')
    await openItem('01FBSITE02')
    await type(detail()!.querySelector('textarea')!, 'x'.repeat(2001))
    expect(closeButton().disabled).toBe(true)
    await type(detail()!.querySelector('textarea')!, 'x'.repeat(2000))
    expect(closeButton().disabled).toBe(false)
    m!.fx.fail('PATCH', '/api/admin/feedback/:id', 409, { code: 'conflict' }, { times: 1 })
    await click(closeButton())
    await settle(() => detail()!.textContent!.includes(tfba.close.already), 'the message')
  })
})

describe('the Feedback page of an organization’s console', () => {
  it('reads what was sent to the organization, in its scope, and nothing of the site’s', async () => {
    await open('org')
    await settle(() => rowIds().length > 0, 'the rows')
    expect(rowIds().every((id) => id!.startsWith(tenant))).toBe(true)
    expect(rowIds()).toEqual([`${tenant}FB1`, `${tenant}FB2`])
    expect(reads()[0]!.url).toBe('/api/admin/feedback?to=organisation&state=open')
    expect(reads()[0]!.scope).toBe(`tenant:${tenant}`)
    expect(document.querySelector('nav')!.textContent).toContain(tc.sections.feedback)
  })

  it('shows the screenshot through an address that names the scope', async () => {
    await open('org')
    await settle(() => rowIds().length > 0, 'the rows')
    await openItem(`${tenant}FB2`)
    const src = detail()!.querySelector('img')!.getAttribute('src')!
    expect(src).toBe(`/api/admin/feedback/${tenant}FB2/screenshot?scope=${encodeURIComponent(`tenant:${tenant}`)}`)
  })

  it('closes in the scope too', async () => {
    await open('org')
    await settle(() => rowIds().length > 0, 'the rows')
    await openItem(`${tenant}FB1`)
    await type(detail()!.querySelector('textarea')!, 'Fixed, try again.')
    await click(closeButton())
    await settle(() => detail()!.querySelector('[data-slot="feedback-closed"]') !== null, 'closed')
    expect(m!.requests.find((r) => r.method === 'PATCH')!.scope).toBe(`tenant:${tenant}`)
  })
})
