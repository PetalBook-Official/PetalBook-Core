// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Changed } from '@/components/admin/settings/Changed'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { SettingsRow } from '@/components/settings/SettingsParts'
import { CopyButton } from '@/components/ui/copy-button'
import { SidebarProvider } from '@/components/ui/sidebar'
import { forgeHost } from '@/api/fixtures/data/connections'
import { tc } from '@/i18n/console'
import { tf } from '@/i18n/forge'
import { tg } from '@/i18n/github'
import { tp } from '@/i18n/pressure'
import { tk } from '@/i18n/tokens'
import { byLabel, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { chooseFrom, openLine, revealSetting } from '@/testing/settingsPage'
import { asHighAsFull, recordMotion } from '@/testing/motion'
import { setSite } from '@/testing/adminScene'
import type { FixtureData } from '@/api/fixtures/data/model'
import { AdminGate } from './AdminGate'
import { resetChartChoice, TrendChart } from './home/TrendChart'

// The motion of the settings and the administration (docs/design/motion.md): what is pressed stays where it is, and
// what needs room opens it.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
const motion = recordMotion()
let host: HTMLElement | undefined
let root: Root | undefined
afterEach(async () => {
  toast.dismiss()
  await m?.unmount()
  await act(async () => root?.unmount())
  host?.remove()
  m = root = host = undefined
})

const draw = async (node: React.ReactNode) => {
  host ??= document.body.appendChild(document.createElement('div'))
  root ??= createRoot(host)
  await act(async () => root!.render(node))
}
const button = (label: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const q = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)
const admin = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)
const openAdmin = async (path: string, data?: (d: FixtureData) => void) => {
  m = await mount(admin, { entries: [path], signIn: true, fixtures: { mode: 'accounts', data } })
}

describe('the "Changed" mark', () => {
  const row = (changed: boolean) => (
    <SettingsRow title="Sign-in" changed={changed} inline>
      <button type="button">x</button>
    </SettingsRow>
  )

  it('stands on the line of the title, and fades in', async () => {
    await draw(row(true))
    const mark = q('[data-slot="changed-mark"]')!
    const line = mark.parentElement!
    expect(line.getAttribute('data-slot')).toBe('settings-title')
    expect(line.textContent).toContain('Sign-in')
    expect(mark.classList.contains('pb-fade')).toBe(true)
    expect(mark.classList.contains('mt-1')).toBe(false)
  })

  it('under a field, opens its room', async () => {
    const field = (on: boolean) => (
      <Changed on={on}>
        <input />
      </Changed>
    )
    await draw(field(false))
    motion.start()
    await draw(field(true))
    expect(motion.opening()).toHaveLength(1)
    expect(q('[data-slot="changed-mark"]')!.closest('[data-slot="reveal"]')).not.toBeNull()
  })
})

describe('adding: the button closes as the form opens', () => {
  const press = async (label: string) => {
    await settle(() => button(label) !== undefined, label)
    motion.start()
    await click(button(label))
    // The button's own room shuts, and another opens (a part that was still being read may open beside them).
    const has = (p: { el: HTMLElement }) => button(label, p.el) !== undefined
    expect(motion.closing().filter(has)).toHaveLength(1)
    expect(motion.opening().filter((p) => !has(p)).length).toBeGreaterThan(0)
    motion.stop()
  }

  it('a new API token', async () => {
    m = await mount(
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
      </Routes>,
      { entries: ['/settings/tokens'], signIn: true, fixtures: { mode: 'accounts' } },
    )
    await press(tk.create)
  })

  it('a GitHub provider', async () => {
    await openAdmin('/admin/storage/connections')
    motion.start()
    await chooseFrom(tg.admin.add, tg.providers.addTitle)
    expect(motion.opening().length).toBeGreaterThan(0)
    motion.stop()
  })

  it('a host, and editing one', async () => {
    await openAdmin('/admin/storage/connections', (d) => void forgeHost(d))
    motion.start()
    await chooseFrom(tg.admin.add, tf.admin.typeGitLab)
    expect(motion.opening().length).toBeGreaterThan(0)
    motion.stop()
    await openLine('forge:gitlab-acme')
    await press(tg.admin.replace)
  })
})

describe('a dialog in the middle that changes what it shows', () => {
  it('Create account: the answer is a step, with the height going along and focus on it', async () => {
    await openAdmin('/admin/users')
    await settle(() => button(tc.users.create) !== undefined, 'the button')
    await click(button(tc.users.create))
    const dlg = () => q('[data-slot="create-account-dialog"]')!
    await settle(() => q('[data-slot="create-account-dialog"] form') !== null, 'the form')
    const d = tc.users.createDialog
    const label = [...dlg().querySelectorAll('label')].find((x) => x.textContent!.startsWith(d.username))!
    await type(dlg().querySelector<HTMLInputElement>(`#${CSS.escape(label.htmlFor)}`)!, 'erin')
    motion.start(asHighAsFull)
    await click(button(d.submit, dlg()))
    await settle(() => q('[data-slot="created-mail"]') !== null, 'the answer')
    expect(dlg().querySelector('[data-motion-room]')).not.toBeNull()
    const step = q('[data-slot="created-mail"]')!.closest('[data-step]')!
    expect(step.contains(document.activeElement)).toBe(true)
  })
})

describe('the trend chart, chart to table', () => {
  it('fades the new view in where the old one was', async () => {
    resetChartChoice()
    await draw(
      <TrendChart title="Changes" days={['2026-11-01', '2026-11-02']} values={[1, 2]} format={String} slot="t" />,
    )
    motion.start()
    await click(q('[data-slot="chart-switch"]'))
    expect(q('[data-slot="chart-table"]')).not.toBeNull()
    expect(motion.all().filter((p) => p.frames[0]?.opacity === 0)).toHaveLength(1)
  })
})

describe('the storage budget, advanced', () => {
  it('folds by its row, keeping what was typed and out of reach while shut', async () => {
    await openAdmin('/admin/storage/usage')
    const toggle = () => q<HTMLButtonElement>('[data-slot="storage-advanced"] button[aria-expanded]')!
    await settle(() => q('[data-slot="storage-advanced"]') !== null, 'the section')
    const panel = () => q('[data-slot="storage-advanced"] [data-slot="fold-panel"]')!
    expect(panel().hasAttribute('inert')).toBe(true)
    await click(toggle())
    await settle(() => byLabel(tp.advanced.fields.protectHours) !== null, 'the fields')
    const field = () => byLabel(tp.advanced.fields.protectHours) as HTMLInputElement
    expect(field().closest('[inert]')).toBeNull()
    await type(field(), '48')
    await click(toggle())
    expect(field().closest('[inert]')).not.toBeNull()
    expect(panel().hidden).toBe(false)
    expect(panel().className).toContain('grid-rows-[0fr]')
    await click(toggle())
    expect(panel().className).toContain('grid-rows-[1fr]')
    expect(field().value).toBe('48')
  })
})

describe('warnings that follow a choice', () => {
  it('the lockout warning closes and opens its room', async () => {
    await openAdmin('/admin/security/settings', (d) => {
      setSite(d, 'signin.lockout.enabled', true)
      setSite(d, 'signin.lockout.scope', 'account')
    })
    await revealSetting('signin.lockout.scope')
    await openLine('site:signin.lockout.scope')
    await settle(() => q('[data-slot="scope-warning"]') !== null, 'the warning')
    const scope = () => q<HTMLSelectElement>('[data-key="signin.lockout.scope"] select')!
    motion.start()
    await type(scope(), 'ip_account')
    expect(motion.closing().some((p) => p.el.querySelector('[data-slot="scope-warning"]'))).toBe(true)
    motion.stop()
    motion.start()
    // (The question before the change is sent is asked at Save: settings/signinRows.test.tsx.)
    await type(scope(), 'account')
    await settle(() => q('[data-slot="scope-warning"][role="alert"]') !== null, 'the warning again')
    expect(q('[data-slot="scope-warning"]')!.closest('[data-slot="reveal"]')).not.toBeNull()
  })
})

describe('a copy button', () => {
  const words = { copy: 'Copy', copied: 'Copied' }
  it('keeps room for both its words, so it keeps its width, and says the result', async () => {
    const pressed = vi.fn()
    await draw(<CopyButton copied={false} words={words} onClick={pressed} />)
    const b = q('button')!
    const room = () => [...b.querySelectorAll<HTMLElement>('[data-words]')].map((el) => el.dataset.words)
    expect([b.textContent, room()]).toEqual(['Copy', ['Copy', 'Copied']])
    expect(q('[role="status"]')!.textContent).toBe('')
    await click(b)
    expect(pressed).toHaveBeenCalled()
    await draw(<CopyButton copied words={words} onClick={pressed} />)
    expect([b.textContent, room()]).toEqual(['Copied', ['Copy', 'Copied']])
    expect(q('[role="status"]')!.textContent).toBe('Copied')
  })
})
