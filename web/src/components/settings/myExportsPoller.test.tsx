// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { MY_EXPORTS_KEY } from '@/api/myExports'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { ImportPanel } from './ImportPanel'

// The list of exports and the export dialog beside it read one list: one poll while something is made.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

it('reads the exports with one active observer', async () => {
  m = await mount(
    <Routes>
      <Route path="*" element={<ImportPanel space="default" canWrite />} />
    </Routes>,
    { entries: ['/'], signIn: true, fixtures: { mode: 'accounts' } },
  )
  await settle(() => document.querySelector('[data-slot="exports-empty"]') !== null, 'the list')
  const q = m.qc.getQueryCache().find({ queryKey: MY_EXPORTS_KEY })!
  expect(q.observers.filter((o) => o.options.refetchInterval)).toHaveLength(1)
})
