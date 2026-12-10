// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addNotification } from '@/api/fixtures/data/area'
import type { FixtureData } from '@/api/fixtures/data/model'
import NotificationsPage from '@/components/notifications/NotificationsPage'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tsg } from '@/i18n/safeguards'
import { absoluteTime } from '@/lib/time'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { ViewRequestPrompt } from './ViewRequestPrompt'

// The person's side of an administrator's view that asks first (5.14 part 4): a dialog when a request waits for their
// answer, and the same two answers on the notice that announced it.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const ask = (d: FixtureData, id = 'va_IN1', by = 'Olive') =>
  d.admin.safeguards.inbox.push({
    id,
    by: { name: by },
    reason: 'Support ticket 12',
    created: Date.now() - 60_000,
    startsAt: Date.now() + 20 * 3_600_000,
    state: 'waiting',
  })
const page = (
  <SidebarProvider>
    <NotificationsPage />
  </SidebarProvider>
)
const dialog = () => document.querySelector('[data-slot="view-request-dialog"]')
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null
const answers = () => m!.requests.filter((r) => r.method === 'POST' && r.url.startsWith('/api/me/view-requests/'))

describe('the dialog for a request that waits for the person', () => {
  it('is offered on load, with who, why and when it starts by itself', async () => {
    m = await mount(<ViewRequestPrompt />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void ask(d) },
      entries: ['/'],
    })
    await settle(() => dialog() !== null, 'the dialog')
    expect(dialog()!.textContent).toContain(tsg.consent.title('Olive'))
    expect(dialog()!.textContent).toContain('Support ticket 12')
    const startsAt = new Date(m!.fx.data.admin.safeguards.inbox[0].startsAt).toISOString().replace(/\.\d{3}Z$/, 'Z')
    expect(dialog()!.textContent).toContain(tsg.consent.deadline(absoluteTime(startsAt)))
  })

  it('agrees with one click and goes away', async () => {
    m = await mount(<ViewRequestPrompt />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void ask(d) },
      entries: ['/'],
    })
    await settle(() => dialog() !== null, 'the dialog')
    await click(button(tsg.consent.agree, dialog()!))
    await settle(() => dialog() === null, 'the dialog gone')
    expect(answers().map((r) => [r.url, JSON.parse(r.body!)])).toEqual([
      ['/api/me/view-requests/va_IN1', { agree: true }],
    ])
    expect(m!.fx.data.admin.safeguards.inbox[0].state).toBe('agreed')
  })

  it('declines with one click', async () => {
    m = await mount(<ViewRequestPrompt />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void ask(d) },
      entries: ['/'],
    })
    await settle(() => dialog() !== null, 'the dialog')
    await click(button(tsg.consent.decline, dialog()!))
    await settle(() => dialog() === null, 'the dialog gone')
    expect(JSON.parse(answers()[0].body!)).toEqual({ agree: false })
  })

  it('can be put off without answering, and shows the next request after one is answered', async () => {
    m = await mount(<ViewRequestPrompt />, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          ask(d, 'va_IN1', 'Olive')
          ask(d, 'va_IN2', 'Pam')
        },
      },
      entries: ['/'],
    })
    await settle(() => dialog() !== null, 'the dialog')
    expect(dialog()!.textContent).toContain('Olive')
    await click(button(tsg.consent.agree, dialog()!))
    await settle(() => dialog() !== null && dialog()!.textContent!.includes('Pam'), 'the next request')
    await click(button(tsg.consent.later, dialog()!))
    await settle(() => dialog() === null, 'put off')
    expect(answers()).toHaveLength(1)
  })

  it('is not there when nothing waits', async () => {
    m = await mount(<ViewRequestPrompt />, { signIn: true, fixtures: { mode: 'accounts' }, entries: ['/'] })
    await settle(() => m!.requests.some((r) => r.url === '/api/me/view-requests'), 'the question')
    await new Promise((r) => setTimeout(r, 50))
    expect(dialog()).toBeNull()
  })

  it('says it is not waiting any more when it was decided meanwhile', async () => {
    m = await mount(<ViewRequestPrompt />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void ask(d) },
      entries: ['/'],
    })
    await settle(() => dialog() !== null, 'the dialog')
    m!.fx.data.admin.safeguards.inbox[0].state = 'declined'
    await click(button(tsg.consent.agree, dialog()!))
    await settle(() => dialog() === null, 'the dialog gone')
  })
})

describe('the notice of a request that waits for the person', () => {
  const pending = (d: FixtureData) => {
    ask(d)
    addNotification(d, 'viewed_as', 'va_IN1', {
      by: 'Olive',
      reason: 'Support ticket 12',
      until: '2026-12-11T08:00:00Z',
      pending: true,
    })
  }
  const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="notification"]')]

  it('has Agree and Decline while the request waits', async () => {
    m = await mount(page, { signIn: true, fixtures: { mode: 'accounts', data: pending }, entries: ['/notifications'] })
    await settle(() => rows().length > 0, 'the notice')
    // The row is drawn as a plain one first and replaced when the request is known: ask for it each time.
    const row = () => rows().find((r) => r.textContent!.includes(tsg.notice.askedTitle('Olive')))!
    await settle(() => button(tsg.notice.agree, row()) !== null, 'the buttons')
    await click(button(tsg.notice.agree, row()))
    await settle(() => button(tsg.notice.agree, document.body) === null, 'the buttons gone')
    expect(JSON.parse(answers()[0].body!)).toEqual({ agree: true })
    expect(rows().find((r) => r.textContent!.includes(tsg.notice.askedTitle('Olive')))).toBeDefined()
  })

  it('has no buttons once the request is not waiting (the line stays as the record)', async () => {
    m = await mount(page, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          pending(d)
          d.admin.safeguards.inbox[0].state = 'declined'
        },
      },
      entries: ['/notifications'],
    })
    await settle(() => rows().length > 0, 'the notice')
    await settle(() => m!.requests.some((r) => r.url === '/api/me/view-requests'), 'the question')
    await new Promise((r) => setTimeout(r, 50))
    expect(button(tsg.notice.agree, document.body)).toBeNull()
  })

  it('is a plain line when the view already happened', async () => {
    m = await mount(page, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) =>
          addNotification(d, 'viewed_as', 'va_X', { by: 'Olive', reason: 'r', until: '2026-12-10T08:00:00Z' }),
      },
      entries: ['/notifications'],
    })
    await settle(() => rows().length > 0, 'the notice')
    expect(button(tsg.notice.agree, document.body)).toBeNull()
    expect(m!.requests.some((r) => r.url === '/api/me/view-requests')).toBe(false)
  })
})
