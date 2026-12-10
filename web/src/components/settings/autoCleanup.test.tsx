// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { t } from '@/i18n'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// The automatic cleanup of attachments no page refers to, in the space's general settings.

beforeAll(installDomShims)

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const a = t.general.auto
const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
  </Routes>
)
const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')!
const sw = () => dialog().querySelector<HTMLElement>('[role="switch"]')!
const days = () => dialog().querySelector<HTMLInputElement>('#auto-cleanup-days')!
const button = (label: string) => [...dialog().querySelectorAll('button')].find((b) => b.textContent === label)
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.endsWith('/attachments/auto-cleanup'))

const open = async (fx: object = {}) => {
  m = await mount(routes, { entries: ['/settings/general'], signIn: true, fixtures: { mode: 'accounts', ...fx } })
  await settle(() => dialog()?.querySelector('#auto-cleanup-days') !== null, 'the automatic cleanup section')
}

describe('the automatic cleanup in the space settings', () => {
  it('is off with 30 days to begin with; the switch saves at once and the days are saved with their button', async () => {
    await open()
    expect(sw().getAttribute('aria-checked')).toBe('false')
    expect(days().value).toBe('30')
    await click(sw())
    await settle(() => puts().length === 1, 'the switch request')
    expect(JSON.parse(puts()[0].body!)).toEqual({ enabled: true })
    await settle(() => sw().getAttribute('aria-checked') === 'true', 'on')
    // Days outside 7 to 365 are refused in the page, before any request.
    await type(days(), '3')
    await click(button(a.save))
    expect(dialog().textContent).toContain(a.invalid(7, 365))
    expect(puts()).toHaveLength(1)
    await type(days(), '90')
    await click(button(a.save))
    await settle(() => puts().length === 2, 'the days request')
    expect(JSON.parse(puts()[1].body!)).toEqual({ days: 90 })
    // "Use the default above" gives the switch back to the layers above.
    await click(button(a.useDefault))
    await settle(() => puts().length === 3, 'the default request')
    expect(JSON.parse(puts()[2].body!)).toEqual({ enabled: null })
    await settle(() => sw().getAttribute('aria-checked') === 'false', 'follows again')
  })

  it('shows a value a layer above locks, and cannot change it', async () => {
    await open({
      data: (d: { spaces: { autoCleanup: { rule: Record<string, unknown> } }[] }) => {
        const r = d.spaces[0].autoCleanup.rule
        Object.assign(r, {
          enabled: true,
          enabledBy: 'site',
          enabledLocked: true,
          days: 45,
          daysBy: 'tenant',
          daysLocked: true,
        })
      },
    })
    expect(sw().getAttribute('aria-checked')).toBe('true')
    expect(
      sw().hasAttribute('disabled') ||
        sw().getAttribute('aria-disabled') === 'true' ||
        sw().dataset.disabled !== undefined,
    ).toBe(true)
    expect(days().disabled).toBe(true)
    expect(days().value).toBe('45')
    expect(dialog().textContent).toContain(a.lockedBy('site'))
    expect(dialog().textContent).toContain(a.lockedBy('tenant'))
    expect(button(a.save)).toBeUndefined()
  })

  it('says why when the person may not manage the space', async () => {
    await open({
      data: (d: { spaces: { info: { role: string; permissions: string[] } }[] }) => {
        d.spaces[0].info.role = 'viewer'
        d.spaces[0].info.permissions = ['read']
      },
    })
    expect(dialog().textContent).toContain(a.noManage)
    expect(days().disabled).toBe(true)
  })

  it('cannot be turned on when a layer above restricts the switch to off, and says why', async () => {
    await open({
      data: (d: { spaces: { autoCleanup: { rule: Record<string, unknown> } }[] }) => {
        d.spaces[0].autoCleanup.rule.enabledOnlyOff = true
      },
    })
    expect(sw().getAttribute('aria-checked')).toBe('false')
    expect(
      sw().hasAttribute('disabled') ||
        sw().getAttribute('aria-disabled') === 'true' ||
        sw().dataset.disabled !== undefined,
    ).toBe(true)
    expect(dialog().textContent).toContain(a.onlyOff)
    await click(sw())
    expect(puts()).toHaveLength(0)
  })
})
