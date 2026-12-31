// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, it, vi } from 'vitest'
import { act } from 'react'
import type { Page } from '@/api/types'
import { connection } from '@/api/exchange'
import { forgetPlaces } from '@/lib/navPlaces'
import { click, installDomShims, settle } from '@/testing/harness'
import { openApp, type PhoneApp } from '@/testing/phoneApp'
import { t } from '@/i18n'
import { tcn } from '@/i18n/connection'

// What is around a page that is open while nothing answers.

// Its code is on its way, and never comes.
vi.mock('@/components/editor/BacklinksPanel', () => new Promise(() => {}))

beforeAll(installDomShims)

let app: PhoneApp | undefined
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  vi.restoreAllMocks()
  await act(async () => connection.heard('one', 10))
  await app?.close()
  app = undefined
  window.history.replaceState(null, '', '/')
})

it('the panel of the backlinks says in its own place that it cannot be read', async () => {
  app = await openApp(
    (fx) => {
      const { info } = fx.data.spaces[0]
      const made = fx.on(info.id)('POST', '/pages', { folder: '', meta: { title: '断网页' }, body: '第一段\n' })
      return `/s/${info.id}/p/${(made.body as Page).id}`
    },
    { width: 1280 },
  )
  const button = () => document.querySelector(`button[aria-label="${t.pageLinks.backlinksOpen}"]`)
  await settle(() => button() !== null, 'the page', 750)
  await click(button())
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'))
  await act(async () => void window.dispatchEvent(new Event('offline')))
  const panel = () => document.querySelector(`aside[aria-label="${t.pageLinks.backlinks}"]`)
  await settle(() => !!panel()?.textContent?.includes(tcn.under.part.title), 'the notice', 750)
  await click(panel()!.querySelector(`[aria-label="${t.pageLinks.backlinksClose}"]`))
  await settle(() => panel() === null, 'the panel closed', 750)
}, 40_000)
