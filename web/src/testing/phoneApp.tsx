// The whole app at a width of the screen, for tests of what a phone shows around its pages.

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import { api, markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import type { FixtureOptions } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { onboardingKey } from '@/lib/onboarding'
import { settle } from './harness'

const listeners = new Map<(e: { matches: boolean; media: string }) => void, () => { matches: boolean; media: string }>()

// The media queries the app asks answer for a window of this width; it can change while the app is on. `coarse` is a
// screen that is touched.
let touched = false
export function setWidth(width: number, coarse = touched) {
  touched = coarse
  vi.stubGlobal('innerWidth', width)
  window.matchMedia = ((asked: string) => {
    const matches = () => {
      let query = asked
      const max = /max-width:\s*(\d+)px/.exec(query)
      const low = /max-height:\s*(\d+)px/.exec(query)
      const min = /min-width:\s*(\d+)px/.exec(query)
      if (query.startsWith('(pointer: coarse)')) {
        if (!touched) return false
        query = query.replace('(pointer: coarse)', '')
      }
      return (
        !/pointer|hover|motion|scheme/.test(query) &&
        (!low || window.innerHeight <= Number(low[1])) &&
        (!max || window.innerWidth <= Number(max[1])) &&
        (!min || window.innerWidth >= Number(min[1]))
      )
    }
    return {
      get matches() {
        return matches()
      },
      media: asked,
      addEventListener: (_: string, fn: (e: { matches: boolean; media: string }) => void) =>
        listeners.set(fn, () => ({ matches: matches(), media: asked })),
      removeEventListener: (_: string, fn: (e: { matches: boolean; media: string }) => void) => listeners.delete(fn),
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      onchange: null,
    }
  }) as unknown as typeof window.matchMedia
  listeners.forEach((event, fn) => fn(event()))
}

export interface PhoneApp {
  fx: FixtureServer
  space: string
  close: () => Promise<void>
}

export async function openApp(
  path: string | ((fx: FixtureServer) => string),
  options: FixtureOptions & {
    width?: number
    coarse?: boolean
    signedOut?: boolean
    state?: (fx: FixtureServer) => unknown
  } = {},
): Promise<PhoneApp> {
  const { width = 390, coarse = false, signedOut = false, state, ...fixtures } = options
  const realFetch = globalThis.fetch
  const realMedia = window.matchMedia
  setWidth(width, coarse)
  const fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts', ...fixtures })
  globalThis.fetch = fixtureFetch(fx)
  // The tour of a first sign-in would lie over everything.
  for (const id of [...fx.data.auth.users.map((u) => u.id), 'local'])
    localStorage.setItem(onboardingKey(id), JSON.stringify({ state: 'done', at: '2026-01-01T00:00:00Z' }))
  markSignedIn()
  if (!signedOut && (fixtures.mode ?? 'accounts') === 'accounts')
    await api.login({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password })
  window.history.pushState(state?.(fx) ?? {}, '', typeof path === 'function' ? path(fx) : path)
  const { installWindowEdges } = await import('@/lib/windowEdges')
  const uninstallEdges = installWindowEdges()
  const { default: App } = await import('@/App')
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root: Root = createRoot(host)
  await act(async () => root.render(<App />))
  return {
    fx,
    space: fx.data.spaces[0]?.info.id ?? '',
    close: async () => {
      await act(async () => root.unmount())
      uninstallEdges()
      host.remove()
      document.body.innerHTML = ''
      globalThis.fetch = realFetch
      window.matchMedia = realMedia
      listeners.clear()
      touched = false
      vi.unstubAllGlobals()
      markSignedIn()
      vi.resetModules()
    },
  }
}

export const bar = () => document.querySelector<HTMLElement>('[data-slot="bottom-bar"]')
export const entry = (id: string) => bar()?.querySelector<HTMLElement>(`[data-nav="${id}"]`) ?? null
export const where = () => window.location.pathname
export const barShown = () => settle(() => bar() !== null, 'the bar')
