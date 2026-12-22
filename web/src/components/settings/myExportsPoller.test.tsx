// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { MY_EXPORTS_KEY } from '@/api/myExports'
import { exportLimits } from '@/api/fixtures/routes/exports'
import { t } from '@/i18n'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { ImportPanel } from './ImportPanel'

// The list of exports and the export dialog beside it read one list: one poll while something is made.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  exportLimits.files = 2000
})

it('reads the exports with one observer, also with the export dialog open', async () => {
  m = await mount(
    <Routes>
      <Route path="*" element={<ImportPanel space="default" canWrite />} />
    </Routes>,
    { entries: ['/'], signIn: true, fixtures: { mode: 'accounts' } },
  )
  await settle(() => document.querySelector('[data-slot="exports-empty"]') !== null, 'the list')
  const observers = () => m!.qc.getQueryCache().find({ queryKey: MY_EXPORTS_KEY })!.observers
  expect(observers()).toHaveLength(1)
  // The dialog, as far as the button that makes a large export in the background.
  exportLimits.files = 1
  await click(document.querySelector('[data-export-space]'))
  const choice = () => document.querySelector(`[data-choice="${t.exporting.folderMarkdown}"]`)
  await settle(() => choice() !== null, 'the dialog')
  await click(choice())
  await settle(() => document.querySelector('[data-export-background]') !== null, 'the background button')
  expect(observers()).toHaveLength(1)
})
