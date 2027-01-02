// @vitest-environment jsdom
// Every setting has one place, and there everything its layers allow can be done: for a site, its value and the rule
// for the levels below; for an organization, a value of its own or following the site, the rule for its own people and
// spaces, and a note with the rule.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { SETTING_DEFS, TENANT_KEYS } from '@/api/fixtures/data/settingDefs'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tt } from '@/i18n/tenants'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { openLine, pickRule, revealSetting, ruleModes } from '@/testing/settingsPage'
import { AdminGate } from '../AdminGate'
import { orgPlace } from './places'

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
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)

// Edited by a form or a page of their own (their values are no lines): the captcha's service and keys, the list of
// third-party apps, the words of the filter, the welcome space.
const OWN_EDITOR = ['captcha.provider', 'thirdParty.apps', 'moderation.words', 'welcome.space']

// A document has no value typed on a line: its own form writes it, and the line has the rule.
const DOCS = new Set(SETTING_DEFS.filter((s) => s.kind === 'doc').map((s) => s.key))

const pages = new Map<string, string[]>()
for (const s of SETTING_DEFS) {
  if (!s.layers.includes('tenant') || !TENANT_KEYS.includes(s.key) || OWN_EDITOR.includes(s.key)) continue
  const { section, tab } = orgPlace(s.key)!
  const page = `${section}/${tab}`
  pages.set(page, [...(pages.get(page) ?? []), s.key])
}

describe("an organization's console", () => {
  it.each([...pages])(
    '%s: value, following, rule and note for each key',
    async (page, keys) => {
      let org = ''
      m = await mount(routes, {
        signIn: true,
        fixtures: {
          mode: 'accounts',
          data: (d) => {
            tenancyOn(d)
            org = addTenant(d, 'ours', 'Ours').id
          },
        },
        entries: () => [`/admin/t/${org}/${page}`],
      })
      await settle(() => document.querySelector('[data-slot="setting-row"], [data-slot="fold"]') !== null, page, 750)
      const lacking: string[] = []
      for (const key of keys) {
        const id = `tenant:${org}:${key}`
        const row = () => document.querySelector<HTMLElement>(`[data-setting-id="${id}"]`)
        try {
          await revealSetting(key)
          await openLine(id)
        } catch {
          lacking.push(`${key}: no line`)
          continue
        }
        const follow = row()!.querySelector<HTMLButtonElement>(`[role="switch"][aria-label$="${tt.settings.follow}"]`)
        if (!follow && !DOCS.has(key)) lacking.push(`${key}: cannot follow`)
        else if (follow && follow.getAttribute('aria-checked') === 'true') await click(follow)
        if (!DOCS.has(key) && !row()!.querySelector('[data-slot="value-editor"]')?.firstElementChild)
          lacking.push(`${key}: no value`)
        const modes = ruleModes(row()!)
        if (modes.length === 0) {
          lacking.push(`${key}: no rule`)
          continue
        }
        // (The rule's control is the last segmented one of the line.)
        await pickRule(row()!, 'lock')
        if (!row()!.querySelector('[data-slot="add-note"], input[data-slot="input"][maxlength]'))
          lacking.push(`${key}: no note`)
      }
      expect(lacking).toEqual([])
    },
    60_000,
  )
})
