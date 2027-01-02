// @vitest-environment jsdom
// The rules for organizations under a form come from the settings' own read: where that fails, the page says so.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tp } from '@/i18n/pressure'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from '../AdminGate'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

describe("the storage controller's rules for organizations", () => {
  it('say that they could not be read, and come on asking again', async () => {
    let lost = true
    m = await mount(
      <SidebarProvider>
        <Routes>
          <Route path="/admin/*" element={<AdminGate />} />
        </Routes>
      </SidebarProvider>,
      {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: ['/admin/storage/usage?setting=storage.advanced.evictDays'],
        delay: (_method, url) => {
          if (lost && url === '/api/admin/settings') throw new TypeError('no network')
          return 0
        },
      },
    )
    const page = () => document.querySelector('[data-slot="storage-budget"]')
    const retry = () => [...(page()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === '重试')
    await settle(() => retry() !== undefined, 'the error', 750)
    expect(page()!.textContent).toContain(tp.loadFailed)
    lost = false
    await click(retry()!)
    await settle(() => page()!.querySelector('[data-slot="layer-rules"]') !== null, 'the rules', 750)
  })
})
