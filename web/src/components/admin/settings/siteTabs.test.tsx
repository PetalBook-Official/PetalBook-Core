// @vitest-environment jsdom
// Settings that once had no line: the daily text's and the storage cache's.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { revealSetting } from '@/testing/settingsPage'
import { AdminGate } from '../AdminGate'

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

describe("the site's settings tabs", () => {
  it.each([['daily', ['daily.own', 'daily.api', 'daily.useSiteApis', 'daily.default', 'daily.languages']]])(
    '%s has a line for each of these',
    async (section, keys) => {
      m = await mount(routes, {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: () => [`/admin/${section}/settings`],
      })
      await settle(() => document.querySelector('[data-slot="setting-row"]') !== null, 'the lines', 750)
      for (const key of keys) {
        await revealSetting(key)
        await settle(() => document.querySelector(`[data-setting-id="site:${key}"]`) !== null, key)
      }
      expect(document.querySelectorAll('[data-slot="save-bar"]')).toHaveLength(0)
    },
  )

  // The others stand in a form on the page they belong to, which names the keys it writes.
  it.each([
    [
      '/admin/storage/usage?setting=storage.advanced.evictDays',
      '[data-slot="storage-advanced"]',
      ['storage.advanced.evictDays', 'storage.advanced.prefetch.enabled'],
    ],
  ])('%s has a form for each of these', async (at, ready, keys) => {
    m = await mount(routes, { signIn: true, fixtures: { mode: 'accounts' }, entries: () => [at] })
    for (const key of keys)
      await settle(() => document.querySelector(`${ready} [data-edits~="${key}"]`.trim()) !== null, key, 750)
    expect(document.querySelectorAll('[data-slot="save-bar"]')).toHaveLength(0)
  })
})
