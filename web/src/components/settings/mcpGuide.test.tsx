// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { withAuthorizationServer } from '@/api/fixtures/data/area'
import type { FixtureData } from '@/api/fixtures/data/model'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { ttp } from '@/i18n/thirdParty'
import { t } from '@/i18n'
import { tk } from '@/i18n/tokens'
import { expectCompactHit } from '@/testing/touch'
import SettingsRoute from './SettingsRoute'

// "Connect an MCP client" on the API tokens page: where to point the client, the two ways to connect, a configuration
// to copy, and what the client can do. Shown only where /mcp is served and MCP is on for the person.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.unstubAllGlobals()
})

const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
  </Routes>
)
const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')!
const text = () => dialog()?.textContent ?? ''
const guide = () => document.querySelector<HTMLElement>('[data-slot="mcp-guide"]')
const g = tk.mcp
// Folded away behind its name until pressed.
const unfold = async () => {
  await settle(() => guide() !== null, 'the guide')
  await click(guide()!.querySelector('button[aria-expanded="false"]'))
}
const copied: string[] = []

async function open(
  scene: (d: FixtureData) => void = () => undefined,
  opts: { delay?: (method: string, url: string) => number | Promise<unknown>; mode?: 'accounts' | 'single' } = {},
) {
  copied.length = 0
  vi.stubGlobal('navigator', {
    ...navigator,
    clipboard: { writeText: (s: string) => (copied.push(s), Promise.resolve()) },
  })
  m = await mount(routes, {
    entries: ['/settings/tokens'],
    signIn: true,
    fixtures: { mode: opts.mode ?? 'accounts', data: scene },
    delay: opts.delay,
  })
  await settle(() => dialog() !== null && text().includes(t.settingsUi.sections.tokens), 'the page')
}
const onMcp = (d: FixtureData) => void (d.features['thirdParty.access'] = true)
const offMcp = (d: FixtureData) => void (d.features['thirdParty.access'] = false)

describe('the MCP guide', () => {
  it('shows the configured public address with a copy button, and both ways to connect', async () => {
    await open((d) => void withAuthorizationServer(d))
    await unfold()
    const address = guide()!.querySelector<HTMLInputElement>('input[readonly]')!
    // The address of the discovery document, not a guess from this page.
    expect(address.value).toBe('https://notes.example.test/mcp')
    expect(text()).toContain(g.title)
    expect(text()).not.toContain(g.addressGuessed)
    expect(text()).toContain(g.oauthBody(ttp.mine.title))
    expect(text()).toContain(g.tokenBody)
    expect(text()).toContain(g.canRead)
    expect(text()).toContain(g.canWrite)
    expect(text()).toContain(g.limits)
    expect(text()).toContain(g.tagsNote)
    // Both ways are shown, so the help counts two.
    expect(text()).toContain(g.helpBoth)
    expect(text()).not.toContain(g.helpOne)
    await click(guide()!.querySelector(`button[aria-label="${g.copyAddress}"]`))
    expect(copied).toEqual(['https://notes.example.test/mcp'])
    // The result is said where a screen reader hears it: the button's own name stays the same.
    await settle(
      () => [...guide()!.querySelectorAll('[role="status"]')].some((e) => e.textContent === tk.copied),
      'the copied status',
    )
  })

  it('gives a configuration to copy, with a placeholder where the token goes', async () => {
    await open((d) => void withAuthorizationServer(d))
    await unfold()
    const block = guide()!.querySelector<HTMLElement>('[data-slot="mcp-snippet"]')!
    const config = JSON.parse(block.textContent!) as {
      mcpServers: Record<string, { url: string; headers: Record<string, string> }>
    }
    const server = Object.values(config.mcpServers)[0]
    expect(server.url).toBe('https://notes.example.test/mcp')
    expect(server.headers.Authorization).toBe('Bearer YOUR_API_TOKEN')
    expect(block.textContent).not.toMatch(/pbk_/)
    await click(guide()!.querySelector(`button[aria-label="${g.copySnippet}"]`))
    expect(copied).toEqual([block.textContent])
    // The code block scrolls inside itself, and the buttons are touch targets on a phone.
    expect(block.className).toContain('overflow-x-auto')
    expect(block.getAttribute('role')).toBe('region')
    expect(block.getAttribute('aria-label')).toBe(g.snippetLabel)
    for (const b of guide()!.querySelectorAll('button')) expectCompactHit(b)
  })

  it('without an authorization server there is no OAuth way, and the address is the page’s, said so', async () => {
    await open(onMcp)
    await unfold()
    expect(guide()!.querySelector<HTMLInputElement>('input[readonly]')!.value).toBe(`${window.location.origin}/mcp`)
    expect(text()).toContain(g.addressGuessed)
    expect(text()).not.toContain(g.oauthBody(ttp.mine.title))
    expect(text()).toContain(g.tokenBody)
    // One way only: the help does not say two.
    expect(text()).toContain(g.helpOne)
    expect(text()).not.toContain(g.helpBoth)
  })

  it('is not there when an administrator switched MCP off, and asks nothing of /mcp', async () => {
    await open(offMcp)
    await settle(() => text().includes(tk.yours), 'the page')
    expect(guide()).toBeNull()
    expect(text()).not.toContain(g.title)
    expect(m!.requests.some((r) => r.url.startsWith('/mcp') || r.url.startsWith('/.well-known'))).toBe(false)
  })

  it('is not there when the server does not serve /mcp', async () => {
    copied.length = 0
    m = await mount(routes, {
      // The refusal is set before anything is drawn, so the guide's probe can never be answered first.
      entries: (fx) => (fx.fail('GET', '/mcp', 404, { code: 'not_found' }, { times: 5 }), ['/settings/tokens']),
      signIn: true,
      fixtures: { mode: 'accounts', data: onMcp },
    })
    await settle(() => text().includes(t.settingsUi.sections.tokens), 'the page')
    await settle(() => m!.requests.some((r) => r.url === '/mcp'), '/mcp asked')
    await settle(() => document.querySelector('[data-slot="mcp-pending"]') === null, 'the wait to end')
    expect(guide()).toBeNull()
  })

  it('offers only the sign-in way while API tokens are off, and says so when there is no way', async () => {
    await open((d) => (withAuthorizationServer(d), void (d.features['tokens.access'] = false)))
    await unfold()
    expect(text()).toContain(g.oauthBody(ttp.mine.title))
    expect(text()).not.toContain(g.tokenBody)
    expect(text()).toContain(g.helpOne)
    expect(text()).not.toContain(g.helpBoth)
    expect(guide()!.querySelector('[data-slot="mcp-snippet"]')).toBeNull()
    await m!.unmount()
    await open((d) => (onMcp(d), void (d.features['tokens.access'] = false)))
    await unfold()
    expect(text()).toContain(g.noWay)
    expect(guide()!.querySelector('[data-slot="mcp-snippet"]')).toBeNull()
  })

  it('shows nothing of it while it is still being found out, nor after it is found off', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => (release = r))
    await open(offMcp, { delay: (_m, url) => (url.startsWith('/api/settings') ? gate : 0) })
    await settle(() => m!.requests.some((r) => r.url.startsWith('/api/settings')), 'the question')
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(document.querySelector('[data-slot="mcp-pending"]')).toBeNull()
    expect(guide()).toBeNull()
    release()
    await settle(() => text().includes(tk.yours), 'the page')
    expect(guide()).toBeNull()
    expect(document.querySelector('[data-slot="mcp-pending"]')).toBeNull()
  })
})
