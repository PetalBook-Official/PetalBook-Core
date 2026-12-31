// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, useQuery } from '@tanstack/react-query'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { withAuthorizationServer } from '@/api/fixtures/data/area'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SectionSkeleton } from '@/components/skeletons'
import { PageGate } from '@/components/ui/page-gate'
import { t } from '@/i18n'
import { tk } from '@/i18n/tokens'
import { readingClient } from '@/lib/readingClient'
import { forgetTenantClients, mainClientOf, tenantClient, tenantOfClient } from '@/lib/tenantClient'
import { byText, click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// A page of the settings appears as a whole: one placeholder until its code and the first answers of all its parts are
// there (components/ui/page-gate).

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
    <Route path="*" element={<div>elsewhere</div>} />
  </Routes>
)
const open = async (
  section: string,
  delay?: (method: string, url: string) => number | Promise<unknown>,
  data?: (d: FixtureData) => void,
) => {
  m = await mount(routes, {
    entries: [`/settings/${section}`],
    signIn: true,
    delay,
    fixtures: { mode: 'accounts', data },
  })
}
const gate = () => document.querySelector<HTMLElement>('[data-slot="page-gate"]')
const state = () => gate()?.dataset.state
const shownPage = () => state() === 'open'
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
const held = () => {
  let free!: () => void
  const gate = new Promise<void>((r) => (free = r))
  return { gate, free }
}
const nav = (section: string) => document.querySelector<HTMLElement>(`nav a[href^="/settings/${section}"]`)!
const asked = (url: string) => m!.requests.filter((r) => r.url.startsWith(url)).length

describe('a page of the settings', () => {
  it('waits for every part with one placeholder, then shows all of them', async () => {
    const h = held()
    await open('tokens', (_m, url) => (url.startsWith('/api/account/grants') ? h.gate : 0))
    await settle(() => byText('button', tk.create) !== null, 'the tokens to be read')
    await wait(50)
    expect(state()).toBe('waiting')
    // What has come is not seen yet, and there is one placeholder for the page.
    expect(byText('button', tk.create)!.closest('.invisible')).not.toBeNull()
    expect(gate()!.querySelectorAll(':scope > .pb-late [data-skeleton="section"]')).toHaveLength(1)
    h.free()
    await settle(shownPage, 'the page')
    expect(byText('button', tk.create)!.closest('.invisible')).toBeNull()
    expect(gate()!.querySelector('[data-skeleton]')).toBeNull()
  })

  it('waits for nothing that is read outside the page', async () => {
    const Outside = () => {
      useQuery({ queryKey: ['outside'], queryFn: () => new Promise<never>(() => {}) })
      return null
    }
    const Part = () => <p>the page</p>
    m = await mount(
      <>
        <Outside />
        <PageGate waiting={<SectionSkeleton />}>
          <Part />
        </PageGate>
      </>,
      { fixtures: true },
    )
    await wait(100)
    expect(state()).toBe('open')
  })

  it('waits for what a part of its own reads, even one that draws nothing meanwhile', async () => {
    const h = held()
    const Part = () => {
      useQuery({ queryKey: ['inside'], queryFn: () => h.gate.then(() => 1) })
      return <p>the page</p>
    }
    m = await mount(
      <PageGate waiting={<SectionSkeleton />}>
        <Part />
      </PageGate>,
      { fixtures: true },
    )
    await wait(100)
    expect(state()).toBe('waiting')
    h.free()
    await settle(shownPage, 'the page')
  })

  it('reads through a client that stands for its organization and the session like the one above', () => {
    const main = new QueryClient()
    const org = tenantClient(main, 'u', 'acme')
    const view = readingClient(org, () => {})
    expect(tenantOfClient(view)).toBe('acme')
    expect(mainClientOf(view)).toBe(main)
    expect(mainClientOf(readingClient(main, () => {}))).toBe(main)
    forgetTenantClients()
  })

  it('counts a part that failed as there', async () => {
    await open(
      'tokens',
      (_m, url) => {
        if (url.startsWith('/api/account/grants')) throw new TypeError('no network')
        return 0
      },
      withAuthorizationServer,
    )
    await settle(shownPage, 'the page')
    expect(byText('button', tk.create)).not.toBeNull()
    expect(gate()!.querySelector('[role="alert"]')).not.toBeNull()
  })

  it('shows what is there after three seconds, and only the late part keeps a placeholder', async () => {
    // With third-party apps on: while they are off the part is there only for one who has a connection.
    await open('tokens', (_m, url) => (url.startsWith('/api/account/grants') ? Infinity : 0), withAuthorizationServer)
    await wait(2500)
    expect(state()).toBe('waiting')
    await settle(shownPage, 'giving up')
    expect(byText('button', tk.create)!.closest('.invisible')).toBeNull()
    expect(gate()!.querySelectorAll('[data-skeleton="section"]')).toHaveLength(1)
  })

  it('keeps a placeholder that was seen for 300 ms', async () => {
    const h = held()
    await open('storage?part=cloud', (_m, url) => (url.startsWith('/api/account/usage') ? h.gate : 0))
    await wait(260)
    h.free()
    await wait(100)
    expect(state()).toBe('waiting')
    await settle(shownPage, 'the page')
  })

  it('never goes back to the placeholder to read again', async () => {
    let slow = false
    await open('storage?part=cloud', (_m, url) => (slow && url.startsWith('/api/account/usage') ? Infinity : 0))
    await settle(shownPage, 'the page')
    slow = true
    await act(async () => void m!.qc.invalidateQueries())
    await wait(100)
    expect(state()).toBe('open')
  })

  it('shows the usual error, with a way to try again, when the code of a page cannot be had', async () => {
    let broken = true
    const Part = () => {
      if (broken) throw new Error('no code')
      return <p>the page</p>
    }
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    m = await mount(
      <PageGate waiting={<SectionSkeleton />}>
        <Part />
      </PageGate>,
      { fixtures: true },
    )
    await settle(shownPage, 'the error')
    broken = false
    await click(byText('button', t.list.retry))
    expect(gate()!.textContent).toContain('the page')
    log.mockRestore()
  })

  it('reads a section as its entry is pointed at, and then opens it at once', async () => {
    await open('preferences')
    await settle(shownPage, 'the page')
    await settle(() => document.querySelector('nav a[href="/settings/storage"]') !== null, 'the entry')
    expect(asked('/api/account/usage')).toBe(0)
    await act(async () => void nav('storage').dispatchEvent(new PointerEvent('pointerover', { bubbles: true })))
    await settle(() => m!.qc.getQueryData(['account', 'usage']) !== undefined, 'the figures')
    // The figures, and the spaces they are made of.
    await settle(() => asked('/api/account/usage') === 2, 'both')
    expect(asked('/api/account/usage/spaces')).toBe(1)
  })
})
