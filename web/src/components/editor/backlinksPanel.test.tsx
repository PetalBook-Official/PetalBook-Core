// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { throughLayers } from '@/lib/layers'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { installDomShims } from '@/testing/harness'
import BacklinksPanel from './BacklinksPanel'

vi.mock('@/api/hooks', () => ({
  useUrls: () => ({ page: (id: string) => `/p/${id}` }),
  useBacklinks: () => ({ data: { pages: [{ items: [], total: 0 }] }, isPending: false, isError: false }),
}))

// The panel in an app whose back goes with the finger: what is held or running on it.
const running = new Set<object>()
let shell: FakeShell
let root: Root
const draw = (props: { overlay: boolean; leaving?: boolean }) =>
  act(async () => root.render(<BacklinksPanel pageId="x" onClose={() => {}} {...props} />))
const backing = (phase: string, progress: number) =>
  act(async () => shell.emit('nav.backing', { phase, progress, edge: 'left' }))

beforeEach(async () => {
  installDomShims()
  exitGhostSwitch.off = false
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('coarse'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  Object.assign(Element.prototype, {
    animate() {
      const a = { currentTime: 0, pause: () => {}, cancel: () => void running.delete(a), finish: () => {} }
      running.add(a)
      return a
    },
  })
  shell = installFakeShell({ platform: 'ios', calls: ['nav.layers'], events: ['nav.back', 'nav.backing'] })
  throughLayers(window)
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  shell.remove()
  exitGhostSwitch.off = true
  running.clear()
  delete (Element.prototype as { animate?: unknown }).animate
  vi.unstubAllGlobals()
})

it('stays where it is when the window becomes wide enough for it under the finger', async () => {
  await draw({ overlay: true })
  await backing('begin', 0.05)
  expect(running.size).toBeGreaterThan(0)
  await draw({ overlay: false })
  expect(running.size).toBe(0)
  await backing('cancel', 0.05)
  expect(running.size).toBe(0)
})

it('goes on from the finger when it is closed', async () => {
  await draw({ overlay: true })
  await backing('begin', 0.05)
  await draw({ overlay: true, leaving: true })
  expect(running.size).toBeGreaterThan(0)
})

it('its ground takes no press while it leaves', async () => {
  const ground = () => document.querySelector('[data-testid="backlinks-backdrop"]')!
  await draw({ overlay: true })
  expect(ground().className).not.toContain('pointer-events-none')
  await draw({ overlay: true, leaving: true })
  expect(ground().className).toContain('pointer-events-none')
})
