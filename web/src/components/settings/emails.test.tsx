// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addPerson } from '@/api/fixtures/data/scenes'
import { tm } from '@/i18n/mail'
import { tp } from '@/i18n/people'
import { t } from '@/i18n'
import {
  openHelp,
  openLines,
  profileRow,
  byLabel,
  byText,
  click,
  installDomShims,
  mount,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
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
const text = () => document.body.textContent ?? ''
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
    expect(list()).toBeNull()
    // The "?" speaks of a link and of resetting the password: there is none without mail.
    expect(section()!.textContent).not.toContain(tm.emails.help)
    expect(section()!.querySelector('[data-slot="help-popover"]')).toBeNull()
  })

  it('on a server without mail speaks of no links when there are addresses either, and draws no rules', async () => {
    await open(noMail, () => list() !== null && section()!.querySelector('[data-slot="help-popover"]') !== null)
    // Behind the "?" of the heading.
    expect(await openHelp(section()!)).toBe(tm.emails.helpNoMail)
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
    expect(section()!.querySelector('[data-slot="help-popover"]')).toBeNull()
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

  it('adds an address: it is sent the link, and waits with nothing but Send again and Remove', async () => {
    // The button waits for what the server says about mail, which arrives after the list: wait for it too.
    await open(undefined, () => list() !== null && byText('button', tm.emails.add) !== null)
    expect(row('admin@example.test')!.textContent).toContain(tm.emails.primary)
    await click(byText('button', tm.emails.add))
    await settle(() => document.querySelector('#add-email-form input') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('#add-email-form input')!, 'two@example.test')
    await click(byText('button', tm.emails.send))
    await settle(() => row('two@example.test') !== null, 'the new address')
    expect(m!.fx.sent.mail.filter((x) => x.kind === 'verify').map((x) => x.to)).toEqual(['two@example.test'])
    expect(row('two@example.test')!.textContent).toContain(tm.emails.pending)
    await openLines(list()!)
    expect(byLabel(t.fmt.labeled(tm.emails.resend, 'two@example.test'))).not.toBeNull()
    expect(byLabel(t.fmt.labeled(tm.emails.remove, 'two@example.test'))).not.toBeNull()
    expect(byLabel(t.fmt.labeled(tm.emails.makePrimary, 'two@example.test'))).toBeNull()
    // The primary is never removed.
    expect(byLabel(t.fmt.labeled(tm.emails.remove, 'admin@example.test'))).toBeNull()
  })

  it('makes a verified address primary, then removes the old one after asking', async () => {
    await open(second, () => row('work@example.test') !== null)
    expect(row('work@example.test')!.textContent).toContain(tm.emails.verified)
    await openLines(list()!)
    await click(byLabel(t.fmt.labeled(tm.emails.makePrimary, 'work@example.test')))
    await settle(() => row('work@example.test')!.textContent!.includes(tm.emails.primary), 'the new primary')
    expect(row('admin@example.test')!.textContent).not.toContain(tm.emails.primary)
    await openLines(list()!)
    await click(byLabel(t.fmt.labeled(tm.emails.remove, 'admin@example.test')))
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
    await openLines(list()!)
    await click(byLabel(t.fmt.labeled(tm.emails.makePrimary, 'work@example.test')))
    await settle(() => hint() === null, 'the hint to go')
  })

  it('marks a relay address that Apple no longer forwards to, and says what to do in place of the suggestion', async () => {
    const relay = 'x7k2@privaterelay.appleid.com'
    await open((d) => {
      second(d)
      Object.assign(d.auth.users[0], { email: relay, emailVerified: true, emailUndeliverable: true })
    })
    await settle(() => row(relay)?.textContent?.includes(tm.emails.undeliverable) === true, 'the mark')
    expect(row('work@example.test')!.textContent).not.toContain(tm.emails.undeliverable)
    await settle(() => text().includes(tm.emails.undeliverableHelp), 'the hint')
    expect(document.querySelector('[data-slot="relay-hint"]')).toBeNull()
  })

  it('marks it beside the one address too, while the switch for more is off', async () => {
    const relay = 'x7k2@privaterelay.appleid.com'
    await open(
      (d) => {
        off(d)
        Object.assign(d.auth.users[0], { email: relay, emailVerified: true, emailUndeliverable: true })
      },
      () => document.querySelector('[data-slot="email-verification"]') !== null,
    )
    await settle(() => text().includes(tm.emails.undeliverable), 'the mark')
    expect(text()).toContain(tm.emails.undeliverableHelpOne)
  })

  it('adds an address another account holds in the same way; only the message to it differs', async () => {
    await open(
      (d) => void addPerson(d, 'vera', { email: 'vera@example.test', emailVerified: true }),
      () => list() !== null && byText('button', tm.emails.add) !== null,
    )
    await click(byText('button', tm.emails.add))
    await settle(() => document.querySelector('#add-email-form input') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('#add-email-form input')!, 'vera@example.test')
    await click(byText('button', tm.emails.send))
    await settle(() => row('vera@example.test') !== null, 'the new address')
    expect([...document.querySelectorAll('[role="dialog"]')].at(-1)!.textContent).toContain(
      tm.emails.sent('vera@example.test'),
    )
    expect(row('vera@example.test')!.textContent).toContain(tm.emails.pending)
    expect(m!.fx.sent.mail.map((x) => x.kind)).toEqual(['email_held'])
  })

  it('leaves the list as it was while a new primary typed in the profile waits for its link', async () => {
    await open((d) => void (d.auth.users[0].emailVerified = true))
    await click(profileRow())
    await settle(() => document.querySelector('input[type="email"]') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('input[type="email"]')!, 'new@example.test')
    await click(byText('button', tp.profile.save))
    await settle(() => document.querySelector('[data-slot="email-pending"]') !== null, 'the waiting line')
    expect(row('new@example.test')).toBeNull()
    expect(row('admin@example.test')!.textContent).toContain(tm.emails.primary)
  })

  it('lists a pending address as waiting, sends it again, and withdraws it', async () => {
    const claim = (d: FixtureData) => {
      d.area.account.emails.push({
        email: 'held@example.test',
        primary: false,
        verified: false,
        pending: true,
        created,
      })
    }
    // The button comes once the server has said that it sends mail.
    await open(claim, () => row('held@example.test')?.querySelector('[data-spot-opens]') != null)
    await openLines(list()!)
    await settle(() => byLabel(t.fmt.labeled(tm.emails.resend, 'held@example.test')) !== null, 'the button')
    expect(row('held@example.test')!.textContent).toContain(tm.emails.pending)
    await click(byLabel(t.fmt.labeled(tm.emails.resend, 'held@example.test')))
    await settle(() => section()!.textContent!.includes(tm.emails.sent('held@example.test')), 'the word of it')
    expect(byLabel(t.fmt.labeled(tm.emails.makePrimary, 'held@example.test'))).toBeNull()
    await click(byLabel(t.fmt.labeled(tm.emails.remove, 'held@example.test')))
    await settle(() => byText('[role="alertdialog"] button', tm.emails.remove) !== null, 'the question')
    await click(byText('[role="alertdialog"] button', tm.emails.remove))
    await settle(() => row('held@example.test') === null, 'the withdrawal')
    expect(m!.requests.some((r) => r.method === 'DELETE' && r.url === '/api/account/emails/held%40example.test')).toBe(
      true,
    )
  })
})
