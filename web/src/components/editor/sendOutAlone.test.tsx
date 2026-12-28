// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { t } from '@/i18n'
import { tso } from '@/i18n/sendOut'
import { byLabel, click, settle } from '@/testing/harness'
import { closeEditorPage, installPageShims, openEditorPage } from './editorPageKit'

// A browser on this device itself (localhost): the page has no address for others, and no shell takes files.

beforeAll(installPageShims)
afterEach(async () => {
  await closeEditorPage()
  Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
})

it('opens the sheet at once where the text is all there is, without a "…"', async () => {
  const share = vi.fn<(data: ShareData) => Promise<void>>(async () => {})
  Object.defineProperty(navigator, 'share', { configurable: true, value: share })
  await openEditorPage('只有文字')
  await click(byLabel(t.editor.more)!)
  const option = (label: string) =>
    [...document.querySelectorAll('[data-slot="action-menu"] [role="option"]')].find(
      (o) => o.textContent?.trim() === label,
    )
  await settle(() => !!option(tso.menuNow), 'the item')
  expect(option(tso.menu)).toBeUndefined()
  await click(option(tso.menuNow))
  expect(share.mock.calls[0]![0].text).toBe('当前页\n\n只有文字')
  expect(document.querySelector('[data-slot="send-dialog"]')).toBeNull()
})
