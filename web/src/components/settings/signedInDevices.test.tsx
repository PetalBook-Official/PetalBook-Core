// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import type { FixtureData } from '@/api/fixtures/data/model'
import { t } from '@/i18n'
import { tcl } from '@/i18n/clients'
import { openLines, byText, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// Settings, Security, "Signed-in devices" (docs/api.md, "Client information").

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  toast.dismiss()
  await m?.unmount()
  m = undefined
})

const words = tcl.devices
const at = '2026-12-01T08:00:00Z'
const session = (id: string, platform: string, os: string, browser: string, version: string, current = false) => ({
  id,
  client: { platform, os, browser, version, build: 'b' },
  userAgent: `agent-of-${id}`,
  method: 'passkey',
  created: at,
  lastUsed: at,
  current,
})
const three = (d: FixtureData) => {
  d.admin.people[d.auth.users[0].id] = {
    sessions: [
      session('s1', 'web', 'linux', 'firefox', '', true),
      session('s2', 'desktop', 'windows', '', '1.2.0'),
      session('s3', 'ios', 'ios', '', '1.3.0'),
    ],
    links: [],
    passkeys: [],
  }
}

const open = async (scene = three, shown = 3) => {
  m = await mount(
    <Routes>
      <Route path="/settings/:section?" element={<SettingsRoute />} />
    </Routes>,
    { entries: ['/settings/security'], signIn: true, fixtures: { mode: 'accounts', data: scene } },
  )
  await settle(() => rows().length === shown, 'the devices')
}
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="devices"] li')]
const row = (id: string) => document.querySelector<HTMLElement>(`[data-slot="devices"] li[data-session="${id}"]`)!
const confirm = async (label: string) => {
  await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
  await click(byText('[role="alertdialog"] button', label))
}
const deletes = () => m!.requests.filter((r) => r.method === 'DELETE').map((r) => r.url)

describe('the signed-in devices of one’s own account', () => {
  it('names each by its client and says when it signed in and was used, and nothing more', async () => {
    await open()
    expect(row('s1').textContent).toContain('Firefox')
    expect(row('s1').textContent).toContain(words.current)
    expect(row('s2').textContent).toContain('PetalBook for Windows 1.2.0')
    await openLines()
    for (const r of rows()) {
      expect(r.textContent).toContain(words.signedIn)
      expect(r.textContent).toContain(words.lastUsed)
      expect(r.innerHTML).not.toContain('agent-of-')
      expect(r.textContent).not.toMatch(/passkey|通行密钥/i)
    }
  })

  it('says everything that is kept of a sign-in', async () => {
    await open()
    // In the "?" of the heading.
    await click(
      document.querySelector('[data-slot="devices"]')!.closest('section')!.querySelector('[data-slot="help-popover"]')!,
    )
    await settle(() => document.querySelector('[data-slot="popover-content"]') !== null, 'the help')
    expect(document.querySelector('[data-slot="popover-content"]')!.textContent).toBe(words.help)
    expect(words.help).toContain('User-Agent')
    expect(words.help).toMatch(/interface build|界面版本/)
    expect(words.help).toMatch(/name of the web client|网页端名称/)
    expect(words.help).toMatch(/how you signed in|登录方式/)
    expect(words.help).not.toMatch(/\bonly\b|只保存/)
  })

  it('shows a few of a hundred, then all of them in a box that can be searched', async () => {
    const many = (d: FixtureData) => {
      d.admin.people[d.auth.users[0].id] = {
        sessions: Array.from({ length: 100 }, (_, i) =>
          session(`s${i}`, 'desktop', 'windows', '', `1.0.${i}`, i === 99),
        ),
        links: [],
        passkeys: [],
      }
    }
    await open(many, 5)
    // This device is among the few, wherever it stands in the list.
    expect(row('s99')).not.toBeNull()
    expect(document.querySelector('input[type="search"]')).toBeNull()
    await click(byText('button', words.viewAll(100)))
    await settle(() => rows().length === 100, 'all')
    await type(document.querySelector<HTMLInputElement>('input[type="search"]')!, '1.0.42')
    await settle(() => rows().length === 1, 'the search')
    expect(row('s42')).not.toBeNull()
  })

  it('ends one device after asking', async () => {
    await open()
    await openLines(row('s2'))
    await click(row('s2').querySelector('button[aria-label]'))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    expect(deletes()).toEqual([])
    await confirm(words.end)
    await settle(() => rows().length === 2, 'ended')
    expect(deletes()).toEqual(['/api/account/sessions/s2'])
  })

  it('ends all the others at once and keeps this one', async () => {
    await open()
    await click(byText('button', words.endOthers))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(words.endOthersHelp(2))
    await confirm(words.endOthers)
    await settle(() => rows().length === 1, 'ended')
    expect(deletes()).toEqual(['/api/account/sessions'])
    expect(rows()[0].getAttribute('data-session')).toBe('s1')
    expect(byText('button', words.endOthers)).toBeNull()
  })

  it('says that ending this device signs out here, and can be left', async () => {
    await open()
    await openLines(row('s1'))
    await click(row('s1').querySelector('button[aria-label]'))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(words.endThisHelp)
    await confirm(t.settings.cancel)
    expect(deletes()).toEqual([])
  })
})
