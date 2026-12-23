// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act, useEffect } from 'react'
import { Route, Routes, useNavigate, type NavigateFunction } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { MEMBER_PERMISSIONS } from '@/api/fixtures/data/people'
import { foreignSpace, shareSpace } from '@/api/fixtures/data/scenes'
import { useActiveSpace } from '@/api/hooks'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { again, watchQueries } from '@/lib/connectionWatch'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// A space the tab's list of spaces does not have (one shared with the person since the list was read).

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

let nav: NavigateFunction
// What a page of a space decides from, and what a person would have been told at any moment.
let said: string[] = []
function Probe() {
  const navigate = useNavigate()
  const { id, spaces, resolving, failed } = useActiveSpace()
  const current = spaces.find((s) => s.id === id)
  const state = resolving ? 'waiting' : failed ? 'failed' : current ? `in ${current.name}` : t.editor.spaceMissing
  useEffect(() => {
    nav = navigate
    if (said.at(-1) !== state) said.push(state)
  })
  return (
    <button type="button" onClick={() => failed?.retry()}>
      {state}
    </button>
  )
}

const text = () => document.querySelector('button')?.textContent ?? ''
const reads = () => m!.requests.filter((r) => r.url === '/api/spaces').length
const later = () => act(async () => void (await new Promise((r) => setTimeout(r, 200))))

// Not an administrator, who has a way of their own into a space that is not theirs.
const asMember = (d: FixtureData) => {
  const me = d.auth.users[0]
  me.siteAdmin = false
  me.role = 'member'
  me.permissions = MEMBER_PERMISSIONS
}

async function open() {
  said = []
  m = await mount(
    <Routes>
      <Route path="/s/:space" element={<Probe />} />
    </Routes>,
    { entries: ['/s/01FXNOTHERE'], signIn: true, fixtures: { mode: 'accounts', data: asMember } },
  )
  await settle(() => text() === t.editor.spaceMissing, 'the note')
}

describe('an opened space that the list does not have', () => {
  it('is looked for in the list once more before it is said to be missing', async () => {
    await open()
    const before = reads()
    const shared = shareSpace(m!.fx, 'editor', '团队')
    said = []
    await act(async () => void nav(`/s/${shared.space}`))
    await settle(() => text() === 'in 团队', 'the space')
    expect(said).not.toContain(t.editor.spaceMissing)
    expect(reads()).toBe(before + 1)
  })

  it('is read for once for each id, not again and again', async () => {
    await open()
    await later()
    expect(reads()).toBe(2)
    await act(async () => void nav('/s/01FXOTHER'))
    await later()
    await act(async () => void nav('/s/01FXNOTHERE'))
    await later()
    expect(text()).toBe(t.editor.spaceMissing)
    expect(reads()).toBe(3)
  })

  it('is said to be unread, with a way to ask again, when that read fails', async () => {
    await open()
    const shared = shareSpace(m!.fx, 'editor', '团队')
    // Neither the list nor the space's own address.
    for (const url of ['/api/spaces', `/api/spaces/${shared.space}`])
      m!.fx.fail('GET', url, 500, { code: 'internal', message: 'it broke' }, { times: 1 })
    said = []
    await act(async () => void nav(`/s/${shared.space}`))
    await settle(() => text() === 'failed', 'the failure')
    expect(said).not.toContain(t.editor.spaceMissing)
    await click(document.querySelector('button'))
    await settle(() => text() === 'in 团队', 'the space')
    expect(said).not.toContain(t.editor.spaceMissing)
  })

  it('is opened by its address though the list could not be read', async () => {
    await open()
    const shared = shareSpace(m!.fx, 'editor', '团队')
    m!.fx.fail('GET', '/api/spaces', 500, { code: 'internal', message: 'it broke' }, { times: 1 })
    said = []
    await act(async () => void nav(`/s/${shared.space}`))
    await settle(() => text() === 'in 团队', 'the space')
    await later()
    expect(said).not.toContain(t.editor.spaceMissing)
    expect(said).not.toContain('failed')
  })

  it('is not opened by the way of an administrator while the read of the list has failed', async () => {
    said = []
    m = await mount(
      <Routes>
        <Route path="/s/:space" element={<Probe />} />
      </Routes>,
      { entries: ['/s/01FXNOTHERE'], signIn: true, fixtures: { mode: 'accounts' } },
    )
    await settle(() => text() === t.editor.spaceMissing, 'the note')
    // Not a member's: the space's own address refuses, and only the administration knows it.
    const other = foreignSpace(m.fx).info.id
    m.fx.fail('GET', `/api/spaces/${other}`, 403, { code: 'no_permission', message: 'no' })
    m.fx.fail('GET', '/api/spaces', 500, { code: 'internal', message: 'it broke' }, { times: 1 })
    said = []
    await act(async () => void nav(`/s/${other}`))
    await later()
    expect(text()).toBe('failed')
    expect(said).not.toContain('in 别人的')
  })

  it('stays open once a later read of the list answered for one that failed', async () => {
    const steps = again.steps
    again.steps = [300]
    try {
      said = []
      m = await mount(
        <Routes>
          <Route path="/s/:space" element={<Probe />} />
        </Routes>,
        { entries: ['/s/01FXNOTHERE'], signIn: true, fixtures: { mode: 'accounts' } },
      )
      watchQueries(m.qc)
      await settle(() => text() === t.editor.spaceMissing, 'the note')
      const other = foreignSpace(m.fx).info.id
      m.fx.fail('GET', '/api/spaces', 500, { code: 'internal', message: 'it broke' }, { times: 1 })
      await act(async () => void nav(`/s/${other}`))
      await settle(() => text() === 'failed', 'the failure')
      await act(async () => void (await m!.qc.refetchQueries({ queryKey: ['spaces'] })))
      await settle(() => text() === 'in 别人的', 'the space')
      said = []
      await act(async () => void (await new Promise((r) => setTimeout(r, 600))))
      expect(said).not.toContain('waiting')
      expect(said).not.toContain('failed')
    } finally {
      again.steps = steps
    }
  })

  it('stays open when everything is read again and the list cannot be', async () => {
    said = []
    m = await mount(
      <Routes>
        <Route path="/s/:space" element={<Probe />} />
      </Routes>,
      { entries: ['/s/01FXNOTHERE'], signIn: true, fixtures: { mode: 'accounts' } },
    )
    await settle(() => text() === t.editor.spaceMissing, 'the note')
    const other = foreignSpace(m.fx).info.id
    await act(async () => void nav(`/s/${other}`))
    await settle(() => text() === 'in 别人的', 'the space')
    m.fx.fail('GET', '/api/spaces', 500, { code: 'internal', message: 'it broke' })
    said = []
    await act(async () => void (await m!.qc.invalidateQueries()))
    await later()
    expect(text()).toBe('in 别人的')
    expect(said).not.toContain('failed')
  })

  it("does not show an administrator's way while the read of the list is still on its way", async () => {
    let failing = false
    let id = ''
    m = await mount(
      <SidebarProvider>
        <Routes>
          <Route path="/s/:space" element={<SpaceGate bare />} />
          <Route path="*" element={<Probe />} />
        </Routes>
      </SidebarProvider>,
      {
        entries: (fx) => {
          id = foreignSpace(fx).info.id
          return ['/']
        },
        signIn: true,
        fixtures: { mode: 'accounts' },
        delay: (_method, url) => (failing && url === '/api/spaces' ? 150 : 0),
      },
    )
    await later()
    failing = true
    m.fx.fail('GET', '/api/spaces', 500, { code: 'internal', message: 'it broke' })
    let shown = false
    const gate = () => !!document.querySelector('[data-slot="admin-view-gate"]')
    const watch = new MutationObserver(() => void (shown ||= gate()))
    watch.observe(document.body, { childList: true, subtree: true })
    await act(async () => void nav(`/s/${id}`))
    await settle(() => !!document.querySelector('[data-slot="error-state"]'), 'the failure')
    watch.disconnect()
    expect(shown).toBe(false)
  })
})
