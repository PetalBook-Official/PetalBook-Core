// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FixtureData } from '@/api/fixtures/data/model'
import { tc } from '@/i18n/console'
import { tsg } from '@/i18n/safeguards'
import { click, installDomShims, mount, settle, type, type FxMounted, press } from '@/testing/harness'
import { Reopen, reopen, hold } from '@/testing/reopen'
import { addPerson, setSite } from '@/testing/adminScene'
import { ViewAsDialog } from './ViewAsDialog'

// The administrator's dialog for viewing the app as a person (5.14 part 4): a view that starts at once opens in the tab
// made for it; one that waits for a second administrator, or for the person, shows what it waits for, asks again every
// few seconds, and ends with a message and a way to try again.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
let closed = 0
let tab: { location: { href: string }; close: ReturnType<typeof vi.fn>; opener: unknown }
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
})

const dl = tc.person.viewAsDialog
const AMY = '01FPAMYXXX'
async function open(
  scene?: (d: FixtureData) => void,
  delay?: (method: string, url: string) => number | Promise<unknown>,
) {
  closed = 0
  tab = { location: { href: '' }, close: vi.fn(), opener: window }
  vi.spyOn(window, 'open').mockImplementation(() => tab as unknown as Window)
  const host = (
    <Reopen>
      {(close) => (
        <ViewAsDialog
          user={AMY}
          name="名 amy"
          onClose={() => {
            closed++
            close()
          }}
          pollMs={20}
        />
      )}
    </Reopen>
  )
  m = await mount(host, {
    signIn: true,
    delay,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        addPerson(d, 'amy')
        scene?.(d)
      },
    },
    entries: ['/'],
  })
}
const dialog = () => document.querySelector('[data-slot="view-as-dialog"]')
const button = (label: string) =>
  [...(dialog()?.querySelectorAll('button, a') ?? [])].find((b) => b.textContent?.trim() === label) ?? null
async function ask(reason = 'Support ticket 12') {
  await settle(() => dialog() !== null, 'the dialog')
  await type(dialog()!.querySelector('textarea')!, reason)
  await click(button(dl.start))
}
const views = () => m!.fx.data.admin.safeguards.views
const approvals = () => m!.fx.data.admin.safeguards.approvals

describe('the view-as dialog', () => {
  it('keeps the reason when it is closed, and drops it on Cancel or once it is sent', async () => {
    await open()
    await settle(() => dialog() !== null, 'the dialog')
    const reason = () => dialog()!.querySelector('textarea')!
    const again = async () => {
      await settle(() => dialog() === null, 'closed')
      await reopen()
      await settle(() => dialog() !== null, 'opened again')
    }
    await type(reason(), 'Ticket 7')
    await press(reason(), 'Escape')
    await again()
    expect(reason().value).toBe('Ticket 7')
    await click(button(dl.cancel))
    await again()
    expect(reason().value).toBe('')
    await ask()
    await again()
    expect(reason().value).toBe('')
  })

  it('does not close while the reason is being sent', async () => {
    const held = hold('POST', /view/)
    await open(undefined, held.delay)
    await ask()
    await press(dialog()!.querySelector('textarea')!, 'Escape')
    expect(dialog()).not.toBeNull()
    expect((button(dl.cancel) as HTMLButtonElement).disabled).toBe(true)
    await held.release()
    await settle(() => closed === 1, 'the dialog closed')
  })

  it('opens the view in the tab made for it when it starts at once', async () => {
    await open()
    await ask()
    await settle(() => closed === 1, 'the dialog closed')
    expect(tab.location.href).toMatch(/^\/as\/va_/)
    expect(tab.close).not.toHaveBeenCalled()
  })

  it('sends the tab back to the console page it was started from when the view is left', async () => {
    history.replaceState(null, '', `/o/contoso/admin/t/northwind/user/${AMY}`)
    try {
      await open()
      await ask()
      await settle(() => closed === 1, 'the dialog closed')
      const to = new URL(tab.location.href, location.origin)
      expect(to.pathname).toMatch(/^\/as\/va_/)
      expect(to.searchParams.get('back')).toBe(`/o/contoso/admin/t/northwind/user/${AMY}`)
    } finally {
      history.replaceState(null, '', '/')
    }
  })

  it('shows that it waits for the person, closes the empty tab, and cancels with a DELETE', async () => {
    await open((d) => setSite(d, 'admin.viewAs.notify', 'before'))
    await ask()
    await settle(() => dialog()!.querySelector('[data-slot="view-as-waiting"]') !== null, 'the waiting state')
    expect(dialog()!.textContent).toContain(tsg.viewAs.waitingTitle('名 amy'))
    expect(tab.close).toHaveBeenCalled()
    expect(closed).toBe(0)
    await click(button(tsg.viewAs.cancelRequest))
    await settle(() => closed === 1, 'closed')
    expect(m!.requests.some((r) => r.method === 'DELETE' && r.url.endsWith('/view-as'))).toBe(true)
    expect(views()).toHaveLength(0)
  })

  it('asks again while it waits and offers the view when the person has agreed', async () => {
    await open((d) => setSite(d, 'admin.viewAs.notify', 'before'))
    await ask()
    await settle(() => dialog()!.querySelector('[data-slot="view-as-waiting"]') !== null, 'the waiting state')
    views()[0].state = 'started'
    await settle(() => dialog()!.querySelector('[data-slot="view-as-ready"]') !== null, 'the ready state')
    const link = button(dl.openLink) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe(`/as/${views()[0].id}`)
    expect(link.target).toBe('_blank')
    await click(link)
    expect(closed).toBe(1)
  })

  it('ends with a message when the person declines, and asks again from the form', async () => {
    await open((d) => setSite(d, 'admin.viewAs.notify', 'before'))
    await ask()
    await settle(() => dialog()!.querySelector('[data-slot="view-as-waiting"]') !== null, 'the waiting state')
    views()[0].state = 'declined'
    await settle(() => dialog()!.querySelector('[data-slot="view-as-ended"]') !== null, 'the end')
    expect(dialog()!.textContent).toContain(tsg.viewAs.declinedBody('名 amy'))
    await click(button(tsg.viewAs.again))
    await settle(() => dialog()!.querySelector('textarea') !== null, 'the form again')
    expect(dialog()!.querySelector('textarea')!.value).toBe('Support ticket 12')
  })

  it('waits for a second administrator, then asks again by itself once approved', async () => {
    await open((d) => setSite(d, 'admin.viewAs.approval', true))
    await ask()
    await settle(() => dialog()!.querySelector('[data-slot="view-as-approval"]') !== null, 'the approval state')
    expect(dialog()!.textContent).toContain(tsg.viewAs.approvalTitle)
    expect(tab.close).toHaveBeenCalled()
    expect(m!.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/view-as'))).toHaveLength(1)
    approvals()[0].state = 'approved'
    // The same request goes again; nothing waits for the person, so the view is ready (no click to open a tab with).
    await settle(() => dialog()!.querySelector('[data-slot="view-as-ready"]') !== null, 'the ready state')
    const posts = m!.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/view-as'))
    expect(posts).toHaveLength(2)
    expect(posts[1].body).toBe(posts[0].body)
    expect(approvals()[0].state).toBe('used')
  })

  it('goes on to wait for the person when both are asked, after the approval', async () => {
    await open((d) => {
      setSite(d, 'admin.viewAs.approval', true)
      setSite(d, 'admin.viewAs.notify', 'before')
    })
    await ask()
    await settle(() => dialog()!.querySelector('[data-slot="view-as-approval"]') !== null, 'the approval state')
    approvals()[0].state = 'approved'
    await settle(() => dialog()!.querySelector('[data-slot="view-as-waiting"]') !== null, 'the waiting state')
  })

  it.each([
    ['denied', tsg.viewAs.deniedBody],
    ['expired', tsg.viewAs.expiredBody],
  ] as const)('ends when the approval is %s', async (state, text) => {
    await open((d) => setSite(d, 'admin.viewAs.approval', true))
    await ask()
    await settle(() => dialog()!.querySelector('[data-slot="view-as-approval"]') !== null, 'the approval state')
    approvals()[0].state = state
    await settle(() => dialog()!.querySelector('[data-slot="view-as-ended"]') !== null, 'the end')
    expect(dialog()!.textContent).toContain(text)
    expect(button(tsg.viewAs.again)).not.toBeNull()
  })

  it('shows the refusal of the server in the form, as before', async () => {
    await open()
    m!.fx.fail('POST', `/api/admin/users/${AMY}/view-as`, 400, { code: 'invalid', message: 'nope' })
    await ask()
    await settle(() => dialog()!.querySelector('[role="alert"]') !== null, 'the message')
    expect(tab.close).toHaveBeenCalled()
  })
})
