// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Dashboard, DashboardServer } from '@/api/types'
import { tc } from '@/i18n/console'
import { installDomShims } from '@/testing/harness'
import { ServerState } from './ServerState'

// The server's card says a state only where the server states one: over its memory budget is a warning, a queue with
// something waiting is info, and nothing else claims to be healthy.

beforeAll(installDomShims)
let host: HTMLElement
let root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

const server = (over: Partial<DashboardServer> = {}): DashboardServer => ({
  version: 'v1',
  build: { commit: 'c', time: '', timeKind: '', modified: false },
  database: 'sqlite',
  startedAt: '2026-12-01T00:00:00Z',
  uptimeSeconds: 5000,
  openSpaces: 3,
  memory: { used: 100, budget: 1000 },
  restores: { running: 0, waiting: 0 },
  rebuilds: { running: 0, waiting: 0, slots: 2 },
  ...over,
})
const show = (s: DashboardServer) =>
  act(async () => {
    const d: Dashboard = { scope: 'site', at: '', attention: { checked: [], items: [] }, server: s }
    root.render(
      <MemoryRouter>
        <ServerState data={d} />
      </MemoryRouter>,
    )
  })
const fact = (slot: string) => host.querySelector(`[data-fact="${slot}"]`)!
const tone = (slot: string) => fact(slot).querySelector('[data-slot="status-dot"]')?.getAttribute('data-tone') ?? null

describe('the server card', () => {
  it('has no dot for the plain facts and a neutral one for a state that is within bounds', async () => {
    await show(server())
    for (const k of ['version', 'database', 'uptime', 'open']) expect(tone(k)).toBeNull()
    expect(tone('memory')).toBe('neutral')
    expect(tone('restores')).toBe('neutral')
    expect(tone('rebuilds')).toBe('neutral')
    expect(host.innerHTML).not.toContain('bg-success')
  })

  it('warns only when memory is over its budget, in words, and has no dot for a budget of 0', async () => {
    await show(server({ memory: { used: 950, budget: 1000 } }))
    expect(tone('memory')).toBe('neutral')
    await show(server({ memory: { used: 1001, budget: 1000 } }))
    expect(tone('memory')).toBe('warning')
    expect(fact('memory').textContent).toContain(tc.dashboard.server.overBudget)
    await show(server({ memory: { used: 5, budget: 0 } }))
    expect(tone('memory')).toBeNull()
  })

  it('marks a queue with something waiting as info', async () => {
    await show(server({ restores: { running: 1, waiting: 2 }, rebuilds: { running: 2, waiting: 0, slots: 2 } }))
    expect(tone('restores')).toBe('info')
    expect(tone('rebuilds')).toBe('neutral')
  })
})
