// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { apiErrorText } from '@/i18n/apiErrors'
import { tgd } from '@/i18n/guide'
import { tsg } from '@/i18n/setup'
import { click, installDomShims, settle, type } from '@/testing/harness'
import { expectCompactHit } from '@/testing/touch'

// Settings, Sync, of the engine that keeps several local spaces: connect a space to a repository of the person's own,
// sync it by hand, see what a sync with conflicts kept, and disconnect. The fixture server plays the engine; its
// addresses with "conflict", "unrelated", "denied" or "offline" in them play those cases.

beforeAll(installDomShims)

let host: HTMLElement | undefined
let root: Root | undefined
const realFetch = globalThis.fetch
let realMatchMedia: typeof window.matchMedia

beforeEach(() => {
  localStorage.clear()
  realMatchMedia = window.matchMedia
})
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  host?.remove()
  document.body.innerHTML = ''
  globalThis.fetch = realFetch
  window.matchMedia = realMatchMedia
  vi.unstubAllGlobals()
  markSignedIn()
  root = host = undefined
  vi.resetModules()
})

function setWidth(width: number, coarse = false) {
  vi.stubGlobal('innerWidth', width)
  window.matchMedia = ((query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query)
    const min = /min-width:\s*(\d+)px/.exec(query)
    const matches = (max ? width <= Number(max[1]) : true) && (min ? width >= Number(min[1]) : true)
    return {
      matches: !/pointer|hover/.test(query) ? matches : coarse && /coarse/.test(query),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      onchange: null,
    }
  }) as typeof window.matchMedia
}

async function boot(options: { local?: boolean } = {}): Promise<FixtureServer> {
  const fx = createFixtureServer({ now: () => Date.now(), mode: 'single', local: options.local ?? true })
  globalThis.fetch = fixtureFetch(fx)
  window.history.pushState({}, '', '/settings/sync')
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  return fx
}

const panel = () => document.querySelector<HTMLElement>('[data-slot="local-sync"]')
const text = () => panel()?.textContent ?? ''
const button = (label: string) =>
  [...(panel()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => b.textContent === label)
const field = (label: string) => {
  const l = [...(panel()?.querySelectorAll<HTMLLabelElement>('label') ?? [])].find((x) =>
    x.textContent?.startsWith(label),
  )
  return (l ? document.getElementById(l.htmlFor) : undefined) as HTMLInputElement
}
const radio = (label: string) =>
  [...(panel()?.querySelectorAll<HTMLLabelElement>('label') ?? [])]
    .find((l) => l.textContent === label)
    ?.querySelector<HTMLInputElement>('input[type="radio"]')
const calls = (fx: FixtureServer, method: string) =>
  fx.requests.filter((r) => r.method === method && /\/remote/.test(r.url))
// A space with no remote starts with the guide: most of these tests use the plain form under "Advanced".
const ready = async () => {
  await settle(() => panel() !== null && button(tgd.advanced) !== undefined, 'the sync panel')
  await click(button(tgd.advanced))
  await settle(() => button(t.localSync.connect) !== undefined, 'the plain form')
}

async function connectWithToken(url: string) {
  await type(field(t.localSync.url), url)
  await settle(() => field(t.localSync.tokenField) !== undefined, 'the token field')
  await type(field(t.localSync.tokenField), 'secret-token-value')
  await click(button(t.localSync.connect))
}

describe('the section', () => {
  it('is there in the engine of several spaces, and not in the engine of one', async () => {
    await boot()
    await ready()
    expect(document.querySelector('[data-slot="settings-dialog"] nav')!.textContent).toContain(
      t.settingsUi.sections.sync,
    )
  })

  it('is not there in `--space` mode: its settings are as they were', async () => {
    await boot({ local: false })
    await settle(() => document.querySelector('[data-slot="settings-dialog"]') !== null, 'settings')
    expect(document.querySelector('[data-slot="settings-dialog"] nav')!.textContent).not.toContain(
      t.settingsUi.sections.sync,
    )
    expect(panel()).toBeNull()
  })
})

describe('connecting', () => {
  it('connects with a token, shows what the first sync did, and updates the space list', async () => {
    const fx = await boot()
    await ready()
    expect(text()).toContain(t.localSync.intro)
    await connectWithToken('https://example.com/me/notes.git')
    await settle(() => text().includes(t.localSync.syncNow), 'connected')
    const put = JSON.parse(calls(fx, 'PUT').at(-1)!.body!)
    expect(put).toEqual({
      url: 'https://example.com/me/notes.git',
      credential: { type: 'token', token: 'secret-token-value' },
    })
    expect(text()).toContain('https://example.com/me/notes.git')
    expect(text()).toContain(t.localSync.result(1, 0))
    expect(text()).not.toContain('secret-token-value')
    expect(fx.data.spaces[0].info.sync).toBe('ok')
    // The token is not kept in the page once it is sent.
    expect(document.body.innerHTML).not.toContain('secret-token-value')
  })

  it('makes a key for an SSH address, shows it to copy, and connects with it', async () => {
    const fx = await boot()
    await ready()
    await type(field(t.localSync.url), 'git@example.com:me/notes.git')
    await settle(() => button(t.localSync.makeKey) !== undefined, 'the key button')
    await click(button(t.localSync.makeKey))
    await settle(() => panel()!.querySelector('textarea') !== null, 'the key')
    const area = panel()!.querySelector('textarea')!
    expect(area.value).toMatch(/^ssh-ed25519 /)
    expect(area.className).toContain('break-all')
    expect(button(t.localSync.copyKey)).toBeDefined()
    await click(button(t.localSync.connect))
    await settle(() => text().includes(t.localSync.syncNow), 'connected')
    expect(JSON.parse(calls(fx, 'PUT').at(-1)!.body!)).toEqual({
      url: 'git@example.com:me/notes.git',
      credential: { type: 'ssh' },
    })
    // The key stays shown for the person to add to the repository.
    expect(panel()!.querySelector('textarea')!.value).toMatch(/^ssh-ed25519 /)
  })

  it('refuses an address that does not fit the way to connect, without asking the engine', async () => {
    const fx = await boot()
    await ready()
    await type(field(t.localSync.url), 'https://example.com/me/notes.git')
    await settle(() => radio(t.localSync.token)?.checked === true, 'the token way chosen by the address')
    await click(radio(t.localSync.ssh))
    await click(button(t.localSync.connect))
    await settle(() => text().includes(t.localSync.mismatchSsh), 'the refusal')
    expect(text()).toContain(t.localSync.keyNeeded)
    expect(calls(fx, 'PUT')).toHaveLength(0)
  })

  it('asks for the token, and for an address', async () => {
    const fx = await boot()
    await ready()
    await click(button(t.localSync.connect))
    await settle(() => text().includes(t.localSync.urlRequired), 'the refusal')
    await type(field(t.localSync.url), 'https://example.com/me/notes.git')
    await click(button(t.localSync.connect))
    await settle(() => text().includes(t.localSync.tokenRequired), 'the token refusal')
    expect(calls(fx, 'PUT')).toHaveLength(0)
  })

  it.each([
    ['https://example.com/unrelated.git', 'sync_unrelated'],
    ['https://example.com/denied.git', 'sync_auth'],
  ])('says why %s was not connected, in the words of the app, and stays unconnected', async (url, code) => {
    const fx = await boot()
    await ready()
    await connectWithToken(url)
    await settle(() => panel()!.querySelector('[role="alert"]') !== null, 'the answer')
    const alert = panel()!.querySelector('[role="alert"]')!.textContent!
    expect(alert).toContain(t.localSync.failed)
    expect(alert).toContain(apiErrorText(code, {})!)
    expect(alert).toContain(t.localSync.nothingChanged)
    expect(fx.data.spaces[0].info.sync).toBe('local')
    expect(button(t.localSync.syncNow)).toBeUndefined()
  })

  it('says the repository could not be reached', async () => {
    await boot()
    await ready()
    await connectWithToken('https://example.com/offline.git')
    await settle(() => panel()!.querySelector('[role="alert"]') !== null, 'the answer')
    expect(panel()!.querySelector('[role="alert"]')!.textContent).toContain(t.localSync.nothingChanged)
  })
})

describe('connected', () => {
  async function connected(url: string) {
    const fx = await boot()
    await ready()
    await connectWithToken(url)
    await settle(() => button(t.localSync.syncNow) !== undefined, 'connected')
    return fx
  }

  it('syncs by hand, and says both versions were kept with links to them when a page changed on both sides', async () => {
    const fx = await connected('https://example.com/conflict.git')
    expect(text()).not.toContain(t.localSync.conflictsNotice(1))
    await click(button(t.localSync.syncNow))
    await settle(() => text().includes(t.localSync.conflictsNotice(1)), 'the notice')
    expect(calls(fx, 'POST').at(-1)!.url).toMatch(/\/remote\/sync$/)
    expect(t.localSync.conflictsNotice(1)).toMatch(
      /1 page changed on both sides; both versions kept|1 个页面在两边都有改动/,
    )
    const links = [...panel()!.querySelectorAll<HTMLAnchorElement>('[data-slot="conflicts"] a')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      expect.stringMatching(/\/p\/01FSPAGEONE$/),
      expect.stringMatching(/\/p\/01FSCOPYONE$/),
    ])
    expect(links[1].textContent).toContain('Tang poems (conflict copy).md')
    for (const a of links) {
      expect(a.className).toContain('break-all')
      expectCompactHit(a)
    }
  })

  it('shows an unreachable repository as such, and that nothing is lost', async () => {
    const fx = await connected('https://example.com/ok.git')
    // The repository goes away.
    fx.data.area.remotes[fx.data.spaces[0].info.id].remote!.url = 'https://example.com/offline.git'
    await click(button(t.localSync.syncNow))
    await settle(() => text().includes(t.localSync.offlineTitle), 'the offline notice')
    expect(text()).toContain(t.localSync.offlineBody)
    expect(fx.data.spaces[0].info.sync).toBe('offline')
  })

  it('disconnects after asking, and goes back to the form', async () => {
    const fx = await connected('https://example.com/ok.git')
    await click(button(t.localSync.disconnect))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(t.localSync.disconnectDescription)
    await click(
      [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find(
        (b) => b.textContent === t.localSync.disconnectConfirm,
      ),
    )
    await settle(() => button(tgd.advanced) !== undefined, 'the guide again')
    expect(calls(fx, 'DELETE')).toHaveLength(1)
    expect(fx.data.spaces[0].info.sync).toBe('local')
  })

  it('keeps the token when the connection is edited and none is typed', async () => {
    const fx = await connected('https://example.com/ok.git')
    await click(button(t.localSync.editConnection))
    await settle(() => button(t.localSync.saveChanges) !== undefined, 'the form')
    expect(text()).toContain(t.localSync.tokenKeep)
    await click(button(t.localSync.saveChanges))
    await settle(() => calls(fx, 'PUT').length === 2, 'saved')
    expect(JSON.parse(calls(fx, 'PUT').at(-1)!.body!).credential).toEqual({ type: 'token' })
  })
})

describe.each([375, 768])('at %i px', (width) => {
  it('keeps the connect form and the key inside the window, with tall buttons for a finger', async () => {
    setWidth(width, true)
    await boot()
    await ready()
    expect(panel()!.className).toContain('min-w-0')
    expect(panel()!.querySelector('form')!.className).toContain('min-w-0')
    await type(field(t.localSync.url), 'git@example.com:' + 'a-very-long-owner-name/'.repeat(8) + 'notes.git')
    await settle(() => button(t.localSync.makeKey) !== undefined, 'the key button')
    for (const b of panel()!.querySelectorAll('button')) expectCompactHit(b, b.textContent!)
    for (const l of panel()!.querySelectorAll('fieldset label'))
      expect(l.className).toContain('pointer-coarse:min-h-11')
    await click(button(t.localSync.makeKey))
    await settle(() => panel()!.querySelector('textarea') !== null, 'the key')
    // The key wraps inside its box and does not push the page sideways.
    expect(panel()!.querySelector('textarea')!.className).toContain('break-all')
    const group = panel()!.querySelector('[role="group"]')!
    expect(group.className).toContain('grid')
    for (const b of panel()!.querySelectorAll('button')) expectCompactHit(b, b.textContent!)
  })

  it('shows the address, the host key and the conflict links so that they break, not overflow', async () => {
    setWidth(width, true)
    const fx = await boot()
    await ready()
    await connectWithToken('https://example.com/conflict-' + 'x'.repeat(120) + '.git')
    await settle(() => button(t.localSync.syncNow) !== undefined, 'connected')
    fx.data.area.remotes[fx.data.spaces[0].info.id].remote!.hostKey = 'SHA256:' + 'ab'.repeat(40)
    await click(button(t.localSync.syncNow))
    await settle(() => text().includes(t.localSync.conflictsNotice(1)), 'the notice')
    const dd = [...panel()!.querySelectorAll('dd')].find((d) => d.textContent!.includes('https://example.com'))!
    expect(dd.className).toContain('break-all')
    expect(panel()!.querySelector('dl')!.className).toContain('minmax(0,1fr)')
    expect(panel()!.querySelector('[data-slot="conflicts"]')!.className).toContain('min-w-0')
    for (const b of panel()!.querySelectorAll('button')) expectCompactHit(b, b.textContent!)
  })
})

describe('the guide of a first remote', () => {
  it('walks to a token connection and connects on the last step', async () => {
    const fx = await boot()
    await settle(() => panel() !== null && button(tgd.advanced) !== undefined, 'the guide')
    const step = () => panel()!.querySelector('li[aria-current="step"]')!
    expect(step().textContent).toContain(tsg.remote.repo.title)
    expect(button(t.localSync.connect)).toBeUndefined()
    await click(button(tgd.next))
    expect(step().textContent).toContain(tsg.remote.way.title)
    await click(radio(t.localSync.token)!)
    await click(button(tgd.next))
    expect(step().textContent).toContain(tsg.remote.token.title)
    // Where the token is kept is said once, beside its field: on this computer.
    expect(step().textContent).toContain(t.localSync.tokenHelp)
    expect(step().textContent).not.toContain('服务器')
    // The next step waits for the token.
    expect(button(tgd.next)!.disabled).toBe(true)
    await type(field(t.localSync.tokenField), 'ghp_secret')
    await click(button(tgd.next))
    expect(step().textContent).toContain(tsg.remote.address.title)
    expect(button(tgd.next)!.disabled).toBe(true)
    await type(field(t.localSync.url), 'https://example.com/ok.git')
    await click(button(tgd.next))
    await click(button(tsg.remote.connect.action))
    await settle(() => calls(fx, 'PUT').length === 1, 'the connection')
    expect(JSON.parse(calls(fx, 'PUT')[0].body!)).toEqual({
      url: 'https://example.com/ok.git',
      credential: { type: 'token', token: 'ghp_secret' },
    })
  })

  it('keeps the way that was accepted: an address of the other kind does not change it behind the guide’s back', async () => {
    await boot()
    await settle(() => panel() !== null && button(tgd.advanced) !== undefined, 'the guide')
    const step = () => panel()!.querySelector('li[aria-current="step"]')!
    await click(button(tgd.next))
    // The default (SSH) is accepted without touching the choice.
    await click(button(tgd.next))
    expect(step().textContent).toContain(tsg.remote.key.title)
    await click(button(t.localSync.makeKey))
    await settle(() => step().textContent!.includes('ssh-ed25519'), 'the key')
    await click(button(tgd.next))
    expect(step().textContent).toContain(tsg.remote.address.title)
    await type(field(t.localSync.url), 'https://example.com/ok.git')
    // Still the SSH way: an https address is not accepted, and the step says why instead of moving on.
    expect(button(tgd.next)!.disabled).toBe(true)
    expect(step().textContent).toContain(tsg.remote.address.needed)
  })
})
