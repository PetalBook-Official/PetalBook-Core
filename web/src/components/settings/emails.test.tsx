// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { tm } from '@/i18n/mail'
import { tp } from '@/i18n/people'
import { t } from '@/i18n'
import { byLabel, byText, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// More than one address per account (accounts.multipleEmails), against the fixture server: off, the one address as before;
// on, the list with what each address is, adding one, making a verified one primary and removing one.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
    <Route path="*" element={<div>elsewhere</div>} />
  </Routes>
)
const list = () => document.querySelector<HTMLElement>('[data-slot="email-list"]')
const row = (email: string) => list()?.querySelector<HTMLElement>(`[data-email="${email}"]`) ?? null

const created = '2026-01-05T08:00:00Z'
// Mail on and the primary address set; `off` turns the switch off, and `second` adds a confirmed second address.
async function open(scene: (d: FixtureData) => void = () => undefined, wait = () => list() !== null) {
  m = await mount(routes, {
    entries: ['/settings/profile'],
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        d.auth.forgot = true
        // The address was typed in the profile, so it is not verified yet.
        Object.assign(d.auth.users[0], { email: 'admin@example.test', emailVerified: false })
        scene(d)
      },
    },
  })
  await settle(wait, 'the page')
}
const off = (d: FixtureData) => void (d.features['accounts.multipleEmails'] = false)
const second = (d: FixtureData) => {
  d.area.account.emails.push({ email: 'work@example.test', primary: false, verified: true, created })
}

// An account with no address at all (the first administrator, an account made with a username).
const none = (d: FixtureData) => void Object.assign(d.auth.users[0], { email: '', emailVerified: false })
const noMail = (d: FixtureData) => void (d.auth.forgot = false)
const section = () => document.getElementById('emails-heading')?.closest('section') ?? null

describe('an account without an address', () => {
  it('says so in one line with the one button that opens the dialog, and draws no empty box', async () => {
    await open(none, () => section() !== null && byText('button', tm.emails.add) !== null)
    expect(section()!.textContent).toContain(tm.emails.none)
    expect(list()).toBeNull()
    await click(byText('button', tm.emails.add))
    await settle(() => document.querySelector('#add-email-form input') !== null, 'the dialog')
  })

  it('on a server without mail says why nothing can be added here and where to do it, and names no link', async () => {
    await open(
      (d) => {
        none(d)
        noMail(d)
      },
      () => section() !== null && section()!.textContent!.includes(tm.emails.noneNoMail),
    )
    expect(byText('button', tm.emails.add)).toBeNull()
    expect(section()!.textContent).not.toContain(tm.emails.help)
    expect(list()).toBeNull()
  })

  it('on a server without mail speaks of no links when there are addresses either, and draws no rules', async () => {
    await open(noMail, () => list() !== null && section()!.textContent!.includes(tm.emails.helpNoMail))
    expect(section()!.textContent).toContain(tm.emails.helpNoMail)
    expect(section()!.textContent).not.toContain(tm.emails.help)
    expect(list()!.className).not.toMatch(/divide-|border/)
  })
})

describe('while the server has not said whether it sends mail', () => {
  const unanswered = async (answer: () => number, wait: () => boolean) => {
    m = await mount(routes, {
      entries: ['/settings/profile'],
      signIn: true,
      delay: (_method, url) => (url.startsWith('/api/auth/providers') ? answer() : 0),
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          d.auth.forgot = true
          Object.assign(d.auth.users[0], { email: '', emailVerified: false })
        },
      },
    })
    await settle(wait, 'the section', 6000)
  }
  const shown = () => document.querySelector('[data-slot="page-gate"][data-state="open"]') !== null

  it('says that it failed in the place of the part, speaks of no link, and asks again', async () => {
    let broken = true
    await unanswered(
      () => {
        if (broken) throw new TypeError('no network')
        return 0
      },
      () => shown() && section() !== null,
    )
    await settle(() => section()!.querySelector('[data-slot="error-state"]') !== null, 'the error')
    expect(section()!.textContent).not.toContain(tm.emails.help)
    broken = false
    await click(byText('button', t.list.retry))
    await settle(() => byText('button', tm.emails.add) !== null, 'the button')
    expect(section()!.textContent).toContain(tm.emails.none)
    expect(section()!.querySelector('[data-slot="error-state"]')).toBeNull()
  })

  it('keeps a placeholder of the part when the answer is late', async () => {
    await unanswered(
      () => Infinity,
      () => shown() && section() !== null,
    )
    expect(section()!.querySelector('[data-slot="skeleton"]')).not.toBeNull()
    // Nothing in it can be read or pressed.
    for (const el of section()!.querySelectorAll('[data-slot="skeleton"]'))
      expect(el.closest('[aria-hidden]')).not.toBeNull()
  }, 10_000)
})

describe('the email addresses of an account', () => {
  it('shows the one address as before while the switch is off', async () => {
    await open(off, () => document.querySelector('[data-slot="email-verification"]') !== null)
    expect(list()).toBeNull()
    expect(byText('button', tm.emails.add)).toBeNull()
  })

  it('adds an address: it is sent the link, and shows unverified with nothing but Verify and Remove', async () => {
    // The button waits for what the server says about mail, which arrives after the list: wait for it too.
    await open(undefined, () => list() !== null && byText('button', tm.emails.add) !== null)
    expect(row('admin@example.test')!.textContent).toContain(tm.emails.primary)
    await click(byText('button', tm.emails.add))
    await settle(() => document.querySelector('#add-email-form input') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('#add-email-form input')!, 'two@example.test')
    await click(byText('button', tm.emails.send))
    await settle(() => row('two@example.test') !== null, 'the new address')
    expect(m!.fx.sent.mail.filter((x) => x.kind === 'verify').map((x) => x.to)).toEqual(['two@example.test'])
    expect(row('two@example.test')!.textContent).toContain(tm.emails.unverified)
    expect(byLabel(t.fmt.labeled(tm.emails.verify, 'two@example.test'))).not.toBeNull()
    expect(byLabel(t.fmt.labeled(tm.emails.removeAsk, 'two@example.test'))).not.toBeNull()
    expect(byLabel(t.fmt.labeled(tm.emails.makePrimary, 'two@example.test'))).toBeNull()
    // The primary is never removed.
    expect(byLabel(t.fmt.labeled(tm.emails.removeAsk, 'admin@example.test'))).toBeNull()
  })

  it('makes a verified address primary, then removes the old one after asking', async () => {
    await open(second, () => row('work@example.test') !== null)
    expect(row('work@example.test')!.textContent).toContain(tm.emails.verified)
    await click(byLabel(t.fmt.labeled(tm.emails.makePrimary, 'work@example.test')))
    await settle(() => row('work@example.test')!.textContent!.includes(tm.emails.primary), 'the new primary')
    expect(row('admin@example.test')!.textContent).not.toContain(tm.emails.primary)
    await click(byLabel(t.fmt.labeled(tm.emails.removeAsk, 'admin@example.test')))
    await settle(() => byText('[role="alertdialog"] button', tm.emails.remove) !== null, 'the question')
    await click(byText('[role="alertdialog"] button', tm.emails.remove))
    await settle(() => row('admin@example.test') === null, 'the removal')
    expect(m!.requests.some((r) => r.method === 'DELETE' && r.url === '/api/account/emails/admin%40example.test')).toBe(
      true,
    )
  })

  it("suggests an address of one's own while the primary is a relay address of Apple", async () => {
    await open((d) => {
      second(d)
      Object.assign(d.auth.users[0], { email: 'x7k2@privaterelay.appleid.com', emailVerified: true })
    })
    const hint = () => document.querySelector('[data-slot="relay-hint"]')
    await settle(() => hint()?.textContent === tm.emails.relayHelp, 'the hint')
    await click(byLabel(t.fmt.labeled(tm.emails.makePrimary, 'work@example.test')))
    await settle(() => hint() === null, 'the hint to go')
  })

  it('lists the old address as another one after a new primary is typed in the profile', async () => {
    await open((d) => void (d.auth.users[0].emailVerified = true))
    await click(byText('button', tp.profile.editProfile))
    await settle(() => document.querySelector('input[type="email"]') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('input[type="email"]')!, 'new@example.test')
    await click(byText('button', tp.profile.save))
    await settle(() => row('new@example.test') !== null, 'the new address')
    expect(row('new@example.test')!.textContent).toContain(tm.emails.primary)
    expect(row('admin@example.test')!.textContent).toContain(tm.emails.verified)
    expect(byLabel(t.fmt.labeled(tm.emails.makePrimary, 'admin@example.test'))).not.toBeNull()
  })

  it('lists a claim of an address another account holds as waiting for confirmation, and withdraws it', async () => {
    // Another account holds the address, not verified: the list says this claim is waiting.
    const claim = (d: FixtureData) => {
      d.area.account.emails.push({
        email: 'held@example.test',
        primary: false,
        verified: false,
        pending: true,
        created,
      })
    }
    await open(claim, () => row('held@example.test') !== null)
    expect(row('held@example.test')!.textContent).toContain(tm.emails.pending)
    expect(byLabel(t.fmt.labeled(tm.emails.verify, 'held@example.test'))).toBeNull()
    expect(byLabel(t.fmt.labeled(tm.emails.makePrimary, 'held@example.test'))).toBeNull()
    await click(byLabel(t.fmt.labeled(tm.emails.removeAsk, 'held@example.test')))
    await settle(() => byText('[role="alertdialog"] button', tm.emails.remove) !== null, 'the question')
    await click(byText('[role="alertdialog"] button', tm.emails.remove))
    await settle(() => row('held@example.test') === null, 'the withdrawal')
    expect(m!.requests.some((r) => r.method === 'DELETE' && r.url === '/api/account/emails/held%40example.test')).toBe(
      true,
    )
  })
})
