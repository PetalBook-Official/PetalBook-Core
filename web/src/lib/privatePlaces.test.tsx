// @vitest-environment jsdom
import { ownLine, savePage } from '@/testing/settingsPage'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { githubProvider } from '@/api/fixtures/data/connections'
import type { FixtureData } from '@/api/fixtures/data/model'
import { AdminGate } from '@/components/admin/AdminGate'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tg } from '@/i18n/github'
import { tgd } from '@/i18n/guide'
import { tsg } from '@/i18n/setup'
import { tp } from '@/i18n/people'
import { tscim } from '@/i18n/scim'
import { tt } from '@/i18n/tenants'
import { tk } from '@/i18n/tokens'
import { t } from '@/i18n'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { isPrivate, LEFT_MS } from './privateEntry'

// Every place of the app that shows a secret once says so while it does (lib/privateEntry), so that an app keeps no
// picture of it: each is gone to as a person does, up to the secret and away from it.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  await new Promise((r) => setTimeout(r, LEFT_MS + 20))
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="/settings/:section?" element={<SettingsRoute />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)
let tenant = ''
const open = async (entry: string | (() => string), data?: (d: FixtureData) => void) => {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', data },
    entries: () => [typeof entry === 'string' ? entry : entry()],
  })
}
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label) ?? null
const press = async (label: string) => {
  await settle(() => button(label) !== null, label)
  await click(button(label))
}
const dialog = () => all('[role="dialog"]').at(-1)!
const field = (label: string) =>
  dialog().querySelector<HTMLInputElement>(
    `#${CSS.escape(
      all('label')
        .find((l) => l.textContent!.startsWith(label))!
        .getAttribute('for')!,
    )}`,
  )!
const value = (part: string) => all('input').some((i) => (i as HTMLInputElement).value.includes(part))

const PLACES: Record<string, { to: () => Promise<void>; shown: () => boolean; away: () => Promise<void> }> = {
  'a personal token': {
    to: async () => {
      await open('/settings/tokens')
      await press(tk.create)
      await type(dialog().querySelector<HTMLInputElement>('input[maxlength="80"]')!, 'Notes')
      await click(button(tk.submit))
    },
    shown: () => value('pbk_'),
    away: () => press(tk.done),
  },
  'the token of a provider that provisions': {
    to: async () => {
      await open(
        () => `/admin/t/${tenant}/settings/scim`,
        (d) => {
          tenancyOn(d)
          tenant = addTenant(d, 'acme', 'Acme').id
        },
      )
      await press(tgd.advanced)
      await settle(() => document.querySelector('[data-add="scim"]') !== null, 'the button')
      await click(document.querySelector('[data-add="scim"]'))
      await type(document.querySelector<HTMLInputElement>('[data-slot="scim-make"] input')!, 'Entra ID')
      await click(button(tscim.make.submit, dialog()))
    },
    shown: () => document.querySelector('[data-slot="scim-fresh"]') !== null,
    away: () => press(tscim.fresh.done),
  },
  'an invitation made by hand': {
    to: async () => {
      await open('/admin/users/invites')
      await press(tp.add)
      await settle(() => all('[role="dialog"]').length > 0, 'the dialog')
      await click(button(t.users.createInvite, dialog()))
    },
    shown: () => value('/invite#'),
    away: () => press(t.users.dismiss),
  },
  'invitations from a file': {
    to: async () => {
      await open('/admin/users/invites')
      await press(tp.add)
      await settle(() => all('[role="dialog"]').length > 0, 'the dialog')
      await click(all('[role="tab"]').find((b) => b.textContent === tp.tabCsv)!)
      await type(dialog().querySelector<HTMLTextAreaElement>('textarea')!, 'email,role\nnew@example.test,member')
      const invited = { row: 1, user: 'new@example.test', status: 'invited' as const }
      const answer = { summary: { invited: 1 }, mail: { configured: false, sender: '' as const } }
      const reply = (dryRun: boolean, results: object[]) =>
        m!.fx.reply('POST', '/api/admin/members/batch', { dryRun, results, ...answer }, { times: 1 })
      reply(true, [invited])
      await click(button(tp.csv.check, dialog()))
      await settle(() => button(tp.csv.apply(1), dialog()) !== null, 'the check')
      expect(isPrivate()).toBe(false)
      reply(false, [{ ...invited, mail: 'none', token: 'invite-token-1' }])
      await click(button(tp.csv.apply(1), dialog()))
    },
    shown: () => button(tp.csv.copyLink) !== null,
    away: async () => {
      await m!.unmount()
      m = undefined
    },
  },
  'an account made by hand': {
    to: async () => {
      const d = tc.users.createDialog
      await open('/admin/users')
      await press(tc.users.create)
      await settle(() => all('#create-account-tenant option').length > 0, 'the tenants')
      await type(field(d.username), 'erin')
      await click(button(d.submit, dialog()))
    },
    shown: () => value('/reset-password#'),
    away: () => press(tc.users.createDialog.done),
  },
  'the first administrator of an organization': {
    to: async () => {
      await open('/admin/tenants', tenancyOn)
      await press(tt.list.create)
      await settle(() => all('[role="dialog"]').length > 0, 'the form')
      const inputs = dialog().querySelectorAll<HTMLInputElement>('input')
      for (const [i, text] of ['Initech', 'initech', 'wu'].entries()) await type(inputs[i]!, text)
      await click(button(tt.list.create, dialog()))
    },
    shown: () => (document.querySelector('[data-slot="tenant-invite"] code')?.textContent ?? '') !== '',
    away: () => press(tt.list.close),
  },
  'the code that connects a device': {
    to: async () => {
      await open('/settings/connections', (d) => void githubProvider(d, 'app'))
      await press(tg.account.connect)
      await press(tgd.advanced)
      await press(tg.device.open)
    },
    shown: () => document.querySelector('[data-testid="device-code"]') !== null,
    away: async () => {
      await act(async () => {
        dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
    },
  },
}

describe('a secret that is shown once', () => {
  it.each(Object.keys(PLACES))('%s', async (name) => {
    const { to, shown, away } = PLACES[name]!
    await to()
    await settle(shown, 'the secret')
    expect(isPrivate()).toBe(true)
    await away()
    await settle(() => !shown(), 'it is gone')
    // What closes is still seen for a moment.
    expect(isPrivate()).toBe(true)
    await settle(() => !isPrivate(), 'nothing of it is left')
  })

  it('is said by the guide too, which has the token to paste after it was made', async () => {
    await open(
      () => `/admin/t/${tenant}/settings/scim`,
      (d) => {
        tenancyOn(d)
        tenant = addTenant(d, 'acme', 'Acme').id
      },
    )
    const step = () => document.querySelector('li[aria-current="step"]')!
    await settle(() => step() !== null, 'the guide')
    await ownLine('features.scim')
    await click(step().querySelector(`[role="switch"][aria-label="${tt.settings.names['features.scim']}"]`))
    await savePage()
    await settle(() => button(tgd.next)?.disabled === false, 'it is on')
    await press(tgd.next)
    await click(document.querySelector('[data-add="scim"]'))
    await type(document.querySelector<HTMLInputElement>('[data-slot="scim-make"] input')!, 'Entra ID')
    await click(button(tscim.make.submit, dialog()))
    await settle(() => button(tgd.next)?.disabled === false, 'the token')
    await press(tgd.next)
    expect(step().textContent).toContain(tsg.scim.paste.title)
    await new Promise((r) => setTimeout(r, LEFT_MS + 50))
    expect(isPrivate()).toBe(true)
  })

  it('is said by whatever draws an answer that has one', () => {
    // The answers of the server that carry a secret once, by their types and fields.
    const ONCE = /\bCreated(?:Token|ScimToken|Invite|Account|Tenant)\b|\.userCode\b|\br\.token\b/
    const files = import.meta.glob('../components/**/*.tsx', { query: '?raw', import: 'default', eager: true })
    // It asks before links are lost, and draws them by people/csvImport.
    const drawsNone = /\/AddPeopleDialog\.tsx$/
    const silent = Object.entries(files as Record<string, string>)
      .filter(
        ([file, text]) =>
          !/\.test\.|\/sharing\//.test(file) &&
          !drawsNone.test(file) &&
          ONCE.test(text) &&
          !/\busePrivate\(/.test(text),
      )
      .map(([file]) => file)
    expect(silent).toEqual([])
  })
})
