// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { InvitesPanel } from '@/components/admin/users/InvitesPanel'
import type { BatchAnswer } from '@/api/people'
import { click, installDomShims, mount, settle, type, type FxMounted, press } from '@/testing/harness'
import { hold } from '@/testing/reopen'
import { t } from '@/i18n'
import { tp } from '@/i18n/people'

// Adding people to the organization by file, from the invites page, against the fixture server.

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
      <Route path="/admin/*" element={<InvitesPanel />} />
    </Routes>
  </SidebarProvider>
)
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null
const dialog = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1)!

async function openDialog(delay?: (method: string, url: string) => number | Promise<unknown>) {
  m = await mount(routes, {
    entries: ['/admin/users/invites'],
    signIn: true,
    delay,
    fixtures: { mode: 'accounts' },
  })
  // No invitation is open.
  m.fx.reply('GET', '/api/invites', { invites: [] })
  await m.qc.invalidateQueries({ queryKey: ['invites'] })
  await settle(() => button(tp.add) !== null, 'the add button')
  await click(button(tp.add))
  await settle(() => document.querySelector('[role="dialog"]') !== null, 'the dialog')
  await click([...dialog().querySelectorAll('[role="tab"]')].find((b) => b.textContent === tp.tabCsv))
}

// The rows, as the server answers them: what the check says, and what the real run did.
const rowsOf = (...r: [string, BatchAnswer['results'][number]['status']][]) =>
  r.map(([user, status], i) => ({ row: i + 1, user, status }))

describe('adding people to the organization by file', () => {
  it('checks the rows, then puts people into groups and makes invitations; with no mail the links are shown once', async () => {
    await openDialog()
    const csv = [
      'email,role,name,groups',
      'new@example.test,member,Newcomer,Staff',
      'tang,member,,Staff',
      'ghost,member,,',
      'new@example.test,member,,',
      'x@other.example,member,,',
      'y@example.test,member,,Nowhere',
    ].join('\n')
    await type(dialog().querySelector<HTMLTextAreaElement>('textarea')!, csv)
    // The first request is the check (nothing is written), the second the run: answered in that order.
    const results = rowsOf(
      ['new@example.test', 'invited'],
      ['tang', 'added'],
      ['ghost', 'invalid'],
      ['new@example.test', 'duplicate'],
      ['x@other.example', 'other_tenant'],
      ['y@example.test', 'invalid'],
    )
    const mail = { configured: false, sender: '' as const }
    const done = results.map((r) =>
      r.user === 'new@example.test' && r.status === 'invited'
        ? { ...r, mail: 'none' as const, token: 'invite-token-1' }
        : r,
    )
    m!.fx.reply(
      'POST',
      '/api/admin/members/batch',
      { dryRun: false, results: done, summary: { invited: 1, added: 1 }, mail },
      { times: 1 },
    )
    m!.fx.reply(
      'POST',
      '/api/admin/members/batch',
      { dryRun: true, results, summary: { invited: 1, added: 1, invalid: 2, duplicate: 1, other_tenant: 1 }, mail },
      { times: 1 },
    )
    await click(button(tp.csv.check, dialog()))
    await settle(() => dialog().textContent!.includes(tp.status.invited), 'the check')
    for (const word of [tp.status.added, tp.status.invalid, tp.status.duplicate, tp.status.other_tenant])
      expect(dialog().textContent).toContain(word)
    // Mail is not set up: the warning shows before anything is sent, with where to fix it.
    expect(dialog().textContent).toContain(tp.csv.noMailTitle)
    expect(dialog().querySelector(`a[href$="/admin/mail"]`)).not.toBeNull()
    expect(m!.requests.filter((r) => r.method === 'POST' && r.url === '/api/invites')).toHaveLength(0)
    await click(button(tp.csv.apply(2), dialog()))
    await settle(() => dialog().textContent!.includes(tp.statusDone.invited), 'applied')
    // One invitation was made, and its link can be copied (shown once, from this answer).
    expect(button(tp.csv.copyLink, dialog())).not.toBeNull()
    expect(dialog().textContent).toContain(tp.csv.linkOnce)
    const sent = m!.requests.filter((r) => r.url === '/api/admin/members/batch').map((r) => JSON.parse(r.body!).dryRun)
    expect(sent).toEqual([true, false])
  })

  it('asks before closing over a CSV that was not applied, and not over an empty one', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    try {
      await openDialog()
      const csv = () => dialog().querySelector<HTMLTextAreaElement>('textarea')!
      await type(csv(), 'tang,member,,')
      await press(csv(), 'Escape')
      expect(ask).toHaveBeenLastCalledWith(tp.discardCsv)
      await click(button(tp.cancel, dialog()))
      expect(ask).toHaveBeenCalledTimes(2)
      expect(csv().value).toBe('tang,member,,')
      await type(csv(), '')
      await click(button(tp.cancel, dialog()))
      await settle(() => document.querySelector('[role="dialog"]') === null, 'closed')
      expect(ask).toHaveBeenCalledTimes(2)
    } finally {
      ask.mockRestore()
    }
  })

  it('asks before closing over an invitation link, which is shown only once', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    try {
      await openDialog()
      await click([...dialog().querySelectorAll('[role="tab"]')].find((b) => b.textContent === tp.tabLink))
      await click(button(t.users.createInvite, dialog()))
      await settle(() => dialog().querySelector('input[readonly]') !== null, 'the link')
      await press(dialog().querySelector('input[readonly]')!, 'Escape')
      expect(ask).toHaveBeenCalledWith(tp.discardLinks)
      expect(dialog().querySelector('input[readonly]')).not.toBeNull()
      // Copied, it is theirs already.
      ask.mockClear()
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.resolve() },
      })
      await click(button(t.users.copy, dialog()))
      await press(dialog().querySelector('input[readonly]')!, 'Escape')
      await settle(() => document.querySelector('[role="dialog"]') === null, 'closed')
      expect(ask).not.toHaveBeenCalled()
    } finally {
      ask.mockRestore()
      Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it('does not close, and does not ask, while the CSV is being applied', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true)
    // The check goes through; the run that follows is held.
    const held = hold('POST', /members\/batch/)
    let checked = false
    try {
      await openDialog((method, url) => (checked ? held.delay(method, url) : 0))
      for (const dryRun of [false, true])
        m!.fx.reply(
          'POST',
          '/api/admin/members/batch',
          { dryRun, results: rowsOf(['tang', 'added']), summary: { added: 1 } },
          { times: 1 },
        )
      await type(dialog().querySelector('textarea')!, 'tang,member,,')
      await click(button(tp.csv.check, dialog()))
      await settle(() => button(tp.csv.again, dialog()) !== null, 'the check')
      checked = true
      await click(button(tp.csv.apply(1), dialog()))
      await press(button(tp.csv.again, dialog())!, 'Escape')
      expect(document.querySelector('[role="dialog"]')).not.toBeNull()
      expect(ask).not.toHaveBeenCalled()
      await held.release()
      await settle(() => button(tp.done, dialog()) !== null, 'applied')
    } finally {
      ask.mockRestore()
    }
  })

  it('does not close while an invitation link is being made', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const held = hold('POST', /^\/api\/invites$/)
    try {
      await openDialog(held.delay)
      await click([...dialog().querySelectorAll('[role="tab"]')].find((b) => b.textContent === tp.tabLink))
      await click(button(t.users.createInvite, dialog()))
      await press(dialog().querySelector('input')!, 'Escape')
      await click(button(tp.done, dialog()))
      expect(document.querySelector('[role="dialog"]')).not.toBeNull()
      expect(ask).not.toHaveBeenCalled()
      await held.release()
      await settle(() => dialog().querySelector('input[readonly]') !== null, 'the link')
    } finally {
      ask.mockRestore()
    }
  })

  it('asks on "Done" about a CSV that was not applied, and not about a link', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const tab = (label: string) =>
      click([...dialog().querySelectorAll('[role="tab"]')].find((b) => b.textContent === label))
    try {
      await openDialog()
      await type(dialog().querySelector('textarea')!, 'tang,member,,')
      await tab(tp.tabLink)
      await click(button(t.users.createInvite, dialog()))
      await settle(() => dialog().querySelector('input[readonly]') !== null, 'the link')
      await click(button(tp.done, dialog()))
      expect(ask.mock.calls).toEqual([[tp.discardCsv]])
      await tab(tp.tabCsv)
      await type(dialog().querySelector('textarea')!, '')
      await tab(tp.tabLink)
      await click(button(tp.done, dialog()))
      await settle(() => document.querySelector('[role="dialog"]') === null, 'closed')
      expect(ask).toHaveBeenCalledTimes(1)
    } finally {
      ask.mockRestore()
    }
  })

  it('refuses more than a thousand rows before sending anything', async () => {
    await openDialog()
    await type(dialog().querySelector<HTMLTextAreaElement>('textarea')!, 'a@example.test\n'.repeat(1001))
    await click(button(tp.csv.check, dialog()))
    await settle(() => dialog().textContent!.includes(tp.csv.tooMany(1000)), 'the refusal')
    expect(m!.requests.filter((r) => r.url === '/api/admin/members/batch')).toHaveLength(0)
  })
})
