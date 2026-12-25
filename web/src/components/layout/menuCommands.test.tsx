// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { installDomShims, settle } from '@/testing/harness'
import { bootApp } from '@/testing/shellApp'

beforeAll(installDomShims)
let app: Awaited<ReturnType<typeof bootApp>> | null = null
afterEach(async () => {
  await app?.stop()
  app = null
})

const choose = (id: string) => act(async () => app!.fake!.emit('menu.command', { id }))
const ready = () =>
  settle(() => document.querySelector('[data-slot="topbar-title"], header[data-fold]') !== null, 'page')

it('"Settings…" of the menu bar opens the settings over the page, and leaves open ones on their page', async () => {
  app = await bootApp({ shell: { events: ['menu.command'] }, path: '/inbox' })
  await ready()
  await choose('search')
  expect(window.location.pathname).toBe('/inbox')
  await choose('preferences')
  await settle(() => window.location.pathname === '/settings/profile', 'the settings')
  const entries = window.history.length
  await choose('preferences')
  expect(window.location.pathname).toBe('/settings/profile')
  expect(window.history.length).toBe(entries)
})
