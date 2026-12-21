// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { useActiveSpace } from '@/api/hooks'
import { addSpaces } from '@/api/fixtures/data/scenes'
import { AppPages } from '@/components/layout/AppPages'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { t } from '@/i18n'
import SettingsRoute from './SettingsRoute'

// The address the account data gives for exporting a space: `/settings/general?space=<id>#space-export-title`.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

function Behind() {
  const { id } = useActiveSpace()
  return <div data-testid="behind" data-space={id ?? ''} />
}

const routes = [{ path: '*', element: <Behind /> }]
const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')
const behind = () => document.querySelector<HTMLElement>('[data-testid="behind"]')?.dataset.space

async function open(path: string) {
  m = await mount(
    <Routes>
      <Route path="*" element={<AppPages routes={routes} dialog={<SettingsRoute />} />} />
    </Routes>,
    { entries: [path], signIn: true, fixtures: { mode: 'accounts', data: (d) => addSpaces(d, 2) } },
  )
}

describe('the settings link of a space', () => {
  it('opens that space on its export section (the address in the account data still names General)', async () => {
    const scrolled: string[] = []
    const real = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id)
    }
    try {
      await open('/settings/general?space=01FMANY002#space-export-title')
      await settle(() => scrolled.includes('space-export-title'), 'the export section to be shown')
      // The dialog is that space's, and so is the page behind it.
      expect(dialog()?.textContent).toContain('Space 02')
      expect(dialog()?.textContent).toContain(t.exporting.spaceTitle)
      expect(behind()).toBe('01FMANY002')
    } finally {
      Element.prototype.scrollIntoView = real
    }
  })

  it("forwards the address of an older zip, naming a space that is not the person's, to Import & export", async () => {
    await open('/settings/general?space=NOSUCHSPACE#space-export-title')
    await settle(
      () => dialog() !== null && (dialog()?.textContent ?? '').includes(t.exporting.spaceTitle),
      'the export section',
    )
    expect(behind()).not.toBe('NOSUCHSPACE')
  })

  it('falls back to General when the space has no Import & export for the person', async () => {
    m = await mount(
      <Routes>
        <Route path="*" element={<AppPages routes={routes} dialog={<SettingsRoute />} />} />
      </Routes>,
      {
        entries: ['/settings/general#space-export-title'],
        signIn: true,
        fixtures: {
          mode: 'accounts',
          data: (d) => {
            d.spaces[0].info.role = 'viewer'
            d.spaces[0].info.permissions = ['read']
            d.spaces[0].info.canExport = false
          },
        },
      },
    )
    await settle(() => (dialog()?.textContent ?? '').includes(t.settingsUi.sections.general), 'the dialog')
    await settle(
      () =>
        document.querySelector('[data-slot="settings-dialog"] header h2')?.textContent ===
        t.settingsUi.sections.general,
      'General',
    )
  })

  it("is the first space's settings when the link names no space of the person", async () => {
    await open('/settings/import?space=NOSUCHSPACE')
    await settle(
      () => dialog() !== null && (dialog()?.textContent ?? '').includes(t.exporting.spaceTitle),
      'the dialog',
    )
    expect(behind()).not.toBe('NOSUCHSPACE')
    expect(behind()).not.toBe('')
  })
})
