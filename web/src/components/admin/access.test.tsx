// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { byLabel, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addGrant, addPerson, addTenant, addToken, asOrgAdmin, ownRule, setSite } from '@/testing/adminScene'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { ThirdPartyAppsDoc, SettingLower } from '@/api/types'
import { ttp } from '@/i18n/thirdParty'
import { tc } from '@/i18n/console'
import { t } from '@/i18n'
import { tk } from '@/i18n/tokens'
import { relativeTime, shortDate } from '@/lib/time'
import { AdminGate } from './AdminGate'
import { hostOf } from './thirdParty/Policy'
import { tt } from '@/i18n/tenants'
import { savePage } from '@/testing/settingsPage'

// The administration's "Third-party apps and tokens" (docs/api.md, "Third-party apps and tokens"), against the fixture server.

beforeAll(installDomShims)
const ts = tt.settings
beforeAll(async () => void (await import('./AccessPanel')), 30_000)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)
const open = (data?: (d: FixtureData) => void) =>
  mount(routes, { entries: ['/admin/security/access'], signIn: true, fixtures: { mode: 'accounts', data } })

const text = () => document.body.textContent ?? ''
const all = (selector: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(selector)]
const slot = (name: string, root: ParentNode = document) => all(`[data-slot="${name}"]`, root)
const part = (name: string) => slot(name)[0]
const radio = (label: string, value: string) =>
  document.querySelector<HTMLButtonElement>(`[role="radiogroup"][aria-label="${label}"] [data-value="${value}"]`)!
const button = (label: string, root: ParentNode = document) =>
  all('button', root).find((b) => b.textContent?.trim() === label)
const dialog = () => all('[role="dialog"]').at(-1)!
const question = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const answer = async (label: string) => {
  await settle(() => question() !== null, 'the question')
  await click(button(label, question()!))
}
const menu = async (of: string, item: string, root: ParentNode = document) => {
  await click(root.querySelector(`[aria-label="${ttp.actionsFor(of)}"]`))
  await settle(() => all('[role="menuitem"]').some((i) => i.textContent === item), `the menu entry ${item}`)
  await click(all('[role="menuitem"]').find((i) => i.textContent === item))
}
const writes = (method: string, start: string) =>
  m!.requests
    .filter((r) => r.method === method && r.url.startsWith(start))
    .map((r) => [r.url, r.body ? JSON.parse(r.body) : null] as const)
const ready = () => settle(() => part('third-party-apps') !== undefined, 'the page')

// How far apps and tokens may go, and for how long, are lines of "Sign-in and security"'s settings.
const line = (key: string) => document.querySelector<HTMLElement>(`[data-slot="setting-row"][data-key="${key}"]`)
const openLines = async (data?: (d: FixtureData) => void, scope = '') => {
  const out = await mount(routes, {
    entries: [`/admin${scope}/security/settings`],
    signIn: true,
    fixtures: { mode: 'accounts', data },
  })
  m = out
  // A line that is always there, whatever is shut above.
  await settle(() => line('sessions.maxDays') !== null || fold('sessions.maxDays') !== null, 'the lines')
  await openAll()
  return out
}
const fold = (key: string) => document.querySelector(`[data-slot="fold"][data-keys~="${key}"]`)
const openAll = async () => {
  for (const b of all('[data-slot="fold"] > button[aria-expanded="false"]')) await click(b)
}
// One line is open at a time.
const show = async (key: string) => {
  const b = line(key)!.querySelector('[data-slot="open-row"][aria-expanded="false"]')
  if (b) await click(b)
}
const follow = (key: string) =>
  line(key)!.querySelector<HTMLElement>(`[role="switch"][aria-label="${ts.names[key]}: ${ts.follow}"]`)!
const held = (key: string) => line(key)!.querySelector('[data-slot="above-rule"]')

// `n` people connected to `client`, each once.
const connect = (d: FixtureData, client: string, names: string[], extra = {}) => {
  for (const name of names) {
    const who = d.auth.users.find((u) => u.username === name) ?? addPerson(d, name)
    addGrant(d, who, client, extra)
  }
}
const apps = (d: FixtureData) => {
  connect(d, 'Helper', ['carol', 'dave', 'erin'])
  connect(d, 'Cursor', ['carol'])
}

describe('the page of third-party apps and tokens', () => {
  it('has its name, its parts in order, and no field standing open', async () => {
    m = await open(apps)
    await ready()
    await settle(() => slot('third-party-app').length === 2, 'the apps')
    // The levels and durations are on the settings lines, with a way there.
    expect(part('third-party-rules').getAttribute('href')).toBe('/admin/security/settings?setting=thirdParty.access')
    expect(radio(ttp.admin.level, 'read')).toBeNull()
    expect(document.querySelector(`select[aria-label="${ttp.admin.duration}"]`)).toBeNull()
    expect(['Third-party apps and tokens', '第三方应用与令牌']).toContain(tc.tabs.security.access)
    const headings = all('h2, h3').map((h) => h.textContent)
    const order = [ttp.admin.appsTitle, ttp.admin.connected, ttp.tokens.title]
    expect(headings.filter((h) => order.includes(h!))).toEqual(order)
    expect(text()).toContain(ttp.admin.allowed)
    expect(
      all('input[type="text"], input[type="search"], textarea, input:not([type])', part('third-party-access')),
    ).toEqual([])
    expect(text()).not.toMatch(/MCP|OAuth|grant/i)
  })

  it('sets what third-party apps may do on its line, with the page', async () => {
    await openLines()
    await show('thirdParty.access')
    expect(radio(ttp.admin.level, 'write').getAttribute('aria-checked')).toBe('true')
    await click(radio(ttp.admin.level, 'read'))
    await settle(() => radio(ttp.admin.level, 'read').getAttribute('aria-checked') === 'true', 'read only')
    await savePage()
    expect(writes('PUT', '/api/admin/settings/')).toEqual([
      ['/api/admin/settings/thirdParty.access', { value: 'read' }],
    ])
  })

  it('sets how long a connection and a token last', async () => {
    await openLines()
    await show('thirdParty.maxDays')
    await type(document.querySelector<HTMLSelectElement>(`select[aria-label="${ttp.admin.duration}"]`)!, '90')
    await show('tokens.maxDays')
    await type(document.querySelector<HTMLSelectElement>(`select[aria-label="${ttp.tokens.age}"]`)!, '30')
    await savePage()
    expect(writes('PUT', '/api/admin/settings/')).toEqual([
      ['/api/admin/settings/thirdParty.maxDays', { value: 90 }],
      ['/api/admin/settings/tokens.maxDays', { value: 30 }],
    ])
  })

  it('adds an app that is not allowed from a dialog, taking the host out of a pasted address', async () => {
    m = await open()
    await ready()
    await click(button(ttp.admin.add, part('third-party-block')))
    await settle(() => dialog() !== undefined, 'the dialog')
    const input = dialog().querySelector<HTMLInputElement>('input[type="text"], input:not([type])')!
    await type(input, 'https://Assistant.example.com/chat?x=1')
    await click(button(ttp.admin.add, dialog()))
    await settle(() => slot('third-party-entry', part('third-party-block')).length === 1, 'listed')
    expect(writes('PUT', '/api/admin/settings/thirdParty.apps')[0][1]).toEqual({
      value: { mode: 'any', allow: [], block: ['assistant.example.com'] },
      base: { mode: 'any', allow: [], block: [] },
    })
    expect(part('third-party-block').textContent).toContain('assistant.example.com')
  })

  it('allows only listed apps, apps on people’s own devices among them', async () => {
    m = await open()
    await ready()
    expect(part('third-party-allow')).toBeUndefined()
    await click(radio(ttp.admin.allowed, 'listed'))
    await settle(() => part('third-party-allow') !== undefined, 'the list')
    expect(text()).toContain(ttp.admin.noneAllowed)
    await click(button(ttp.admin.add, part('third-party-allow')))
    await settle(() => dialog() !== undefined, 'the dialog')
    await click(dialog().querySelector('[role="checkbox"], input[type="checkbox"]'))
    await click(button(ttp.admin.add, dialog()))
    await settle(() => slot('third-party-entry', part('third-party-allow')).length === 1, 'listed')
    expect(part('third-party-allow').textContent).toContain(ttp.localApps)
    expect((writes('PUT', '/api/admin/settings/thirdParty.apps')[1][1] as { value: ThirdPartyAppsDoc }).value).toEqual({
      mode: 'listed',
      allow: ['@local'],
      block: [],
    })
    // Removing it again is one press.
    await click(byLabel(ttp.admin.remove(ttp.localApps)))
    await settle(() => slot('third-party-entry', part('third-party-allow')).length === 0, 'removed')
  })

  it('shows three of a long list of apps with no search, and all of them in a window that has one', async () => {
    m = await open((d) => {
      const block = Array.from({ length: 120 }, (_, i) => `bad${String(i).padStart(3, '0')}.example`)
      setSite(d, 'thirdParty.apps', { mode: 'any', allow: [], block })
    })
    await ready()
    await settle(() => slot('third-party-entry', part('third-party-block')).length === 3, 'three')
    expect(all('input', part('third-party-block'))).toEqual([])
    await click(button(ttp.viewAll(120)))
    await settle(() => slot('third-party-entry', dialog() ?? document).length === 120, 'all of them')
    await type(dialog().querySelector<HTMLInputElement>('input[type="search"]')!, 'bad11')
    await settle(() => slot('third-party-entry', dialog()).length === 10, 'what the search finds')
    await click(byLabel(ttp.admin.remove('bad110.example')))
    await settle(() => slot('third-party-entry', dialog()).length === 9, 'removed in the window')
    expect(
      (writes('PUT', '/api/admin/settings/thirdParty.apps')[0][1] as { value: ThirdPartyAppsDoc }).value.block,
    ).toHaveLength(119)
  })

  it('keeps every piece of the small text whole, a long name cut with the whole of it in its title', async () => {
    const long = 'A research assistant with a very long name that has to be cut'
    m = await open((d) => connect(d, long, ['carol']))
    await settle(() => slot('third-party-app').length === 1, 'the app')
    const pieces = slot('piece', slot('third-party-app')[0])
    expect(pieces.map((p) => p.textContent)).toEqual([long, ttp.people(1), ttp.neverUsed])
    for (const p of pieces) expect(p.querySelector('.truncate')!.getAttribute('title')).toBe(p.textContent)
  })

  it('has a row for each app, and disconnects everybody of one after asking with their number', async () => {
    m = await open(apps)
    await settle(() => slot('third-party-app').length === 2, 'the apps')
    const row = slot('third-party-app')[0]
    expect(row.textContent).toContain('helper.example')
    expect(row.textContent).toContain('Helper')
    expect(row.textContent).toContain(ttp.people(3))
    await menu('helper.example', ttp.admin.disconnectEveryone)
    await settle(() => question() !== null, 'the question')
    expect(question()!.textContent).toContain(ttp.admin.confirmAppText(3))
    await answer(ttp.admin.disconnect)
    await settle(() => slot('third-party-app').length === 1, 'gone')
    expect(writes('POST', '/api/admin/third-party/disconnect')).toEqual([
      ['/api/admin/third-party/disconnect', { app: 'helper.example' }],
    ])
  })

  it('does not allow an app: it is disconnected and blocked at once', async () => {
    m = await open(apps)
    await settle(() => slot('third-party-app').length === 2, 'the apps')
    await menu('helper.example', ttp.admin.block)
    await answer(ttp.admin.disconnectAndBlock)
    await settle(() => slot('third-party-app').length === 1, 'gone')
    expect(writes('POST', '/api/admin/third-party/disconnect')[0][1]).toEqual({ app: 'helper.example', block: true })
    await settle(() => part('third-party-block').textContent!.includes('helper.example'), 'in the list')
  })

  it('opens the people behind a row, and disconnects one of the app or all of their apps', async () => {
    m = await open(apps)
    await settle(() => slot('third-party-app').length === 2, 'the apps')
    await click(slot('third-party-app')[0].querySelector('[data-slot="third-party-open"]'))
    await settle(() => slot('third-party-grant', dialog() ?? document).length === 3, 'the people')
    await menu('名 carol', ttp.admin.disconnect, dialog())
    await answer(ttp.admin.disconnect)
    await settle(() => slot('third-party-grant', dialog()).length === 2, 'one gone')
    await menu('名 dave', ttp.admin.disconnectPerson, dialog())
    await answer(ttp.admin.disconnect)
    await settle(() => slot('third-party-grant', dialog()).length === 1, 'two gone')
    const sent = writes('POST', '/api/admin/third-party/disconnect').map(([, body]) => body)
    expect(sent[0]).toMatchObject({ app: 'helper.example' })
    expect(Object.keys(sent[0]!)).toEqual(['app', 'user'])
    expect(Object.keys(sent[1]!)).toEqual(['user'])
  })

  it('disconnects everything after asking', async () => {
    m = await open(apps)
    await settle(() => slot('third-party-app').length === 2, 'the apps')
    await menu(ttp.admin.connected, ttp.admin.disconnectEverything)
    await settle(() => question() !== null, 'the question')
    expect(question()!.textContent).toContain(ttp.admin.confirmAppText(3))
    await answer(ttp.admin.disconnectAll)
    await settle(() => text().includes(ttp.admin.noneConnected), 'none left')
    expect(writes('POST', '/api/admin/third-party/disconnect')[0][1]).toEqual({ all: true })
  })

  it('shows a few of many apps, and the rest in a window with search and pages', async () => {
    m = await open((d) => {
      const who = addPerson(d, 'carol')
      for (let i = 0; i < 120; i++) addGrant(d, who, `app${String(i).padStart(3, '0')}`)
    })
    await settle(() => slot('third-party-app').length === 5, 'a few')
    await click(button(ttp.viewAll(120)))
    await settle(() => slot('third-party-app', dialog() ?? document).length === 50, 'the first page')
    await click(button(ttp.showMore, dialog()))
    await settle(() => slot('third-party-app', dialog()).length === 100, 'the second page')
    await type(dialog().querySelector<HTMLInputElement>('input[type="search"]')!, 'app11')
    await settle(() => slot('third-party-app', dialog()).length === 10, 'what the search finds')
  })
})

describe('an app’s host as typed or pasted', () => {
  it('takes the names the server takes', () => {
    for (const [typed, host] of [
      ['App.Example.COM', 'app.example.com'],
      ['https://app.example.com:443/chat?x=1', 'app.example.com'],
      ['app.example.com:8443', 'app.example.com:8443'],
      ['app.example.com.', 'app.example.com'],
      ['my_app.example.com', 'my_app.example.com'],
      ['bücher.example', 'xn--bcher-kva.example'],
      ['intranet', 'intranet'],
      ['[2001:db8::1]:443', '[2001:db8::1]'],
      ['192.0.2.7', '192.0.2.7'],
      ['10.1:8443', '10.0.0.1:8443'],
      ['@local', '@local'],
      ['localhost:7777', '@local'],
      ['127.0.0.1', '@local'],
      ['[::1]:8080', '@local'],
    ])
      expect(hostOf(typed!), typed).toBe(host)
    for (const typed of [
      '',
      'a@b.example',
      '*.example.com',
      'a b.example',
      'app.example.com:0',
      'app.example.com:99999',
      '@Local2',
      '2001:db8::1',
      '-a.example',
      'a-.example',
      'a..example',
    ])
      expect(hostOf(typed), typed).toBeNull()
  })
})

describe('API tokens in the administration', () => {
  const tokens = (d: FixtureData) => {
    const carol = addPerson(d, 'carol')
    addToken(d, carol, 'carol one')
    addToken(d, carol, 'carol two')
    addToken(d, addPerson(d, 'dave'), 'dave one')
  }
  const active = () => slot('third-party-token').filter((r) => r.dataset.state === 'active')

  it('revokes one, and all of a person', async () => {
    m = await open(tokens)
    await settle(() => slot('third-party-token').length === 3, 'the tokens')
    await menu('dave one', ttp.tokens.revoke)
    await answer(ttp.tokens.revoke)
    await settle(() => active().length === 2, 'one revoked')
    expect(writes('DELETE', '/api/admin/tokens/')).toHaveLength(1)
    await menu('carol one', ttp.tokens.revokePerson)
    await answer(ttp.tokens.revoke)
    await settle(() => active().length === 0, 'all of carol')
    expect(Object.keys(writes('POST', '/api/admin/tokens/revoke')[0][1]!)).toEqual(['user'])
  })

  it('has dates without a time of day, and says when a token was last used as the apps do', async () => {
    m = await open((d) => {
      tokens(d)
      const token = d.admin.tokens.at(-1)!
      token.expires = '2031-03-04T15:06:07Z'
      token.lastUsed = new Date(Date.now() - 3 * 86_400_000).toISOString()
    })
    await settle(() => slot('third-party-token').length === 3, 'the tokens')
    const row = slot('third-party-token').find((r) => r.textContent!.includes('dave one'))!
    expect(row.textContent).toContain(tk.expiresOn(shortDate(new Date('2031-03-04T15:06:07Z'))))
    expect(row.textContent).toContain(ttp.lastUsed(relativeTime(new Date(Date.now() - 3 * 86_400_000).toISOString())))
    expect(row.textContent).not.toMatch(/\d:\d\d/)
  })

  it('revokes all after asking with the number of people', async () => {
    m = await open(tokens)
    await settle(() => slot('third-party-token').length === 3, 'the tokens')
    await menu(ttp.tokens.list, ttp.tokens.revokeAll)
    await settle(() => question() !== null, 'the question')
    expect(question()!.textContent).toContain(ttp.tokens.confirmAllText(2))
    await answer(ttp.tokens.revokeAll)
    await settle(() => active().length === 0, 'revoked')
    expect(writes('POST', '/api/admin/tokens/revoke')[0][1]).toEqual({ all: true })
  })
})

const ACME = '01TNACMEXX'
const inScope = (data: (d: FixtureData) => void) =>
  mount(routes, {
    entries: [`/admin/t/${ACME}/security/access`],
    signIn: true,
    fixtures: { mode: 'accounts', data },
  })

describe('a site administrator in an organization’s scope', () => {
  let acme = ''
  const org = (site: unknown, lower?: SettingLower) => (d: FixtureData) => {
    const t = addTenant(d, 'acme', 'Acme')
    acme = t.id
    setSite(d, 'thirdParty.access', site, lower ?? { mode: 'tighten' })
  }

  const inLines = (data: (d: FixtureData) => void) => openLines(data, `/t/${ACME}`)

  it('has the line, where what the site shuts cannot be chosen', async () => {
    await inLines(org('read'))
    await show('thirdParty.access')
    await click(follow('thirdParty.access'))
    expect(radio(ttp.admin.level, 'write').disabled).toBe(true)
    expect(radio(ttp.admin.level, 'read').getAttribute('aria-checked')).toBe('true')
    expect(held('thirdParty.access')).not.toBeNull()
    await click(radio(ttp.admin.level, 'off'))
    await savePage()
    expect(writes('PUT', `/api/admin/tenants/${acme}/settings/`)[0][1]).toEqual({ value: 'off' })
    // Its own value can be given up again.
    await show('thirdParty.access')
    expect(follow('thirdParty.access').getAttribute('aria-checked')).toBe('false')
    await click(follow('thirdParty.access'))
    await savePage()
    expect(writes('PUT', `/api/admin/tenants/${acme}/settings/`)[1][1]).toEqual({ value: null })
  })

  it('has the listed apps chosen, and no way to allow all, while the site allows only its list', async () => {
    m = await inScope((d) => {
      org('write')(d)
      setSite(d, 'thirdParty.apps', { mode: 'listed', allow: ['good.example'], block: [] })
    })
    await ready()
    expect(radio(ttp.admin.allowed, 'listed').getAttribute('aria-checked')).toBe('true')
    expect(radio(ttp.admin.allowed, 'any').disabled).toBe(true)
    expect(part('third-party-apps').textContent).toContain(ttp.admin.limitedBySite)
    await click(radio(ttp.admin.allowed, 'listed'))
    await new Promise((r) => setTimeout(r, 50))
    expect(writes('PUT', `/api/admin/tenants/${acme}/settings/`)).toEqual([])
  })

  const listedSite = (own?: ThirdPartyAppsDoc) => (d: FixtureData) => {
    org('write')(d)
    setSite(d, 'thirdParty.apps', { mode: 'listed', allow: ['good.example', 'other.example'], block: [] })
    if (own) ownRule(d, acme, 'thirdParty.apps', { value: own })
  }
  const rowOf = (app: string) =>
    slot('third-party-entry', part('third-party-allow')).find((r) => r.textContent!.includes(app))!

  it('shows the real result for a site’s app that the organization’s list leaves out', async () => {
    m = await inScope(listedSite({ mode: 'listed', allow: ['good.example'], block: [] }))
    await ready()
    expect(slot('third-party-entry', part('third-party-allow'))).toHaveLength(2)
    expect(rowOf('good.example').textContent).not.toContain(ttp.admin.notAllowed)
    expect(rowOf('other.example').textContent).toContain(ttp.admin.notAllowed)
    expect(rowOf('other.example').textContent).toContain(ttp.admin.setBySite)
    expect(part('third-party-allow').textContent).not.toContain(ttp.admin.noneAllowed)
  })

  it('says before the first entry that it shuts the rest, and keeps the choice when the last one goes', async () => {
    m = await inScope(listedSite())
    await ready()
    const sent = () => writes('PUT', `/api/admin/tenants/${acme}/settings/thirdParty.apps`)
    expect(rowOf('other.example').textContent).not.toContain(ttp.admin.notAllowed)
    await click(button(ttp.admin.narrow, part('third-party-allow')))
    await settle(() => dialog() !== undefined, 'the dialog')
    expect(dialog().textContent).toContain(ttp.admin.narrows)
    await type(dialog().querySelector<HTMLInputElement>('input[type="text"], input:not([type])')!, 'good.example')
    await click(button(ttp.admin.add, dialog()))
    await settle(() => sent().length === 1, 'sent')
    expect((sent()[0][1] as { value: ThirdPartyAppsDoc }).value).toEqual({
      mode: 'listed',
      allow: ['good.example'],
      block: [],
    })
    await settle(() => byLabel(ttp.admin.remove('good.example')) !== null, 'its own entry')
    await click(byLabel(ttp.admin.remove('good.example')))
    await settle(() => sent().length === 2, 'sent')
    expect((sent()[1][1] as { value: ThirdPartyAppsDoc }).value).toEqual({ mode: 'listed', allow: [], block: [] })
    await settle(() => part('third-party-allow').textContent!.includes(ttp.admin.noneAllowed), 'none')
    expect(rowOf('good.example').textContent).toContain(ttp.admin.notAllowed)
    // The way back to the site's list is the organization's to take.
    expect(button(ttp.admin.followSite)).toBeDefined()
  })

  const ruled = (site: ThirdPartyAppsDoc['mode'], rule: ThirdPartyAppsDoc['mode']) => (d: FixtureData) => {
    org('write')(d)
    const doc = (mode: ThirdPartyAppsDoc['mode']) => ({
      mode,
      allow: mode === 'listed' ? [`${site}-${rule}.example`] : [],
      block: [],
    })
    setSite(d, 'thirdParty.apps', doc(site))
    ownRule(d, acme, 'thirdParty.apps', {
      rules: [{ source: 'manual', value: doc(rule), lower: { mode: 'allow' }, inEffect: true }],
    })
  }

  it('says in the window that an app the site refuses cannot be allowed', async () => {
    await inScope(listedSite({ mode: 'listed', allow: [], block: [] })).then((x) => (m = x))
    await ready()
    await click(button(ttp.admin.add, part('third-party-allow')))
    await settle(() => dialog() !== undefined, 'the dialog')
    await type(dialog().querySelector<HTMLInputElement>('input[type="text"], input:not([type])')!, 'elsewhere.example')
    await click(button(ttp.admin.add, dialog()))
    await settle(() => dialog()?.textContent!.includes(ttp.admin.appRefused), 'the refusal')
  })

  it('can choose all where the site’s rule for it allows all, whatever the site’s own list says', async () => {
    m = await inScope(ruled('listed', 'any'))
    await ready()
    expect(radio(ttp.admin.allowed, 'any').disabled).toBe(false)
    expect(radio(ttp.admin.allowed, 'any').getAttribute('aria-checked')).toBe('true')
    expect(part('third-party-allow')).toBeUndefined()
  })

  it('cannot choose all where the site’s rule for it allows only a list, whatever the site says', async () => {
    m = await inScope(ruled('any', 'listed'))
    await ready()
    expect(radio(ttp.admin.allowed, 'any').disabled).toBe(true)
    expect(radio(ttp.admin.allowed, 'listed').getAttribute('aria-checked')).toBe('true')
    expect(part('third-party-allow').textContent).toContain('any-listed.example')
  })

  // Its mode is any, so its allow list is not in force: left from when it was "only listed".
  const leftover = { mode: 'any' as const, allow: ['good.example'], block: [] }
  const addAllowed = async (app: string) => {
    await click(button(ttp.admin.narrow, part('third-party-allow')))
    await settle(() => dialog() !== undefined, 'the dialog')
    await type(dialog().querySelector<HTMLInputElement>('input[type="text"], input:not([type])')!, app)
    await click(button(ttp.admin.add, dialog()))
    await settle(() => writes('PUT', `/api/admin/tenants/${acme}/settings/`).length === 1, 'sent')
    return writes('PUT', `/api/admin/tenants/${acme}/settings/`)[0][1]
  }

  it('saves an app of a list that is not in force, which then is', async () => {
    m = await inScope(listedSite(leftover))
    await ready()
    expect(rowOf('good.example').querySelector('button')).toBeNull()
    expect(await addAllowed('good.example')).toMatchObject({
      value: { mode: 'listed', allow: ['good.example'], block: [] },
    })
  })

  it('does not bring back the apps of a list that is not in force with the first one added', async () => {
    m = await inScope(listedSite(leftover))
    await ready()
    expect(await addAllowed('other.example')).toMatchObject({
      value: { mode: 'listed', allow: ['other.example'], block: [] },
    })
  })

  it('offers only the days a restriction of the site leaves, and no "no limit" but to follow it', async () => {
    await inLines((d) => {
      org('write')(d)
      setSite(d, 'thirdParty.maxDays', 60, { mode: 'restrict', max: 60 })
    })
    await show('thirdParty.maxDays')
    await click(follow('thirdParty.maxDays'))
    const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${ttp.admin.duration}"]`)!
    expect([...select.options].map((o) => [o.value, o.disabled])).toEqual([
      ['', true],
      ['30', false],
      ['60', false],
      ['90', true],
      ['180', true],
      ['365', true],
    ])
    expect(held('thirdParty.maxDays')).not.toBeNull()
  })

  it('has "no limit" shut where the site has a number of days', async () => {
    await inLines((d) => {
      org('write')(d)
      setSite(d, 'thirdParty.maxDays', 90, { mode: 'allow' })
    })
    await show('thirdParty.maxDays')
    await click(follow('thirdParty.maxDays'))
    const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${ttp.admin.duration}"]`)!
    expect([...select.options].filter((o) => o.disabled).map((o) => o.value)).toEqual([''])
  })

  it('shows what the site lists and blocks, with no way to remove it', async () => {
    m = await inScope((d) => {
      org('write')(d)
      setSite(d, 'thirdParty.apps', { mode: 'any', allow: [], block: ['bad.example'] })
    })
    await ready()
    expect(part('third-party-block').textContent).toContain('bad.example')
    expect(part('third-party-block').textContent).toContain(ttp.admin.setBySite)
    expect(byLabel(ttp.admin.remove('bad.example'))).toBeNull()
  })
})

describe('an organization’s administrator, where the site holds a setting', () => {
  const org =
    (...seeds: ((d: FixtureData) => void)[]) =>
    (d: FixtureData) => {
      const t = addTenant(d, 'acme', 'Acme')
      seeds.forEach((s) => s(d))
      asOrgAdmin(d, t)
    }
  const site =
    (key: string, value: unknown, mode: SettingLower['mode'] = 'tighten') =>
    (d: FixtureData) =>
      setSite(d, key, value, { mode })
  const radios = (label: string) =>
    all(`[role="radiogroup"][aria-label="${label}"] [role="radio"]`).map((r) => r.dataset.value)
  const choices = (label: string) => {
    const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)
    return select && [...select.options].map((o) => [o.value, o.disabled] as const)
  }
  const settled = () => settle(() => part('third-party-access') !== undefined, 'the page')
  const headings = () => all('h2, h3').map((h) => h.textContent)
  // The page's tab among "Sign-in and security"'s.
  const navItem = () => all('a').find((a) => a.getAttribute('href') === '/admin/security/access')
  const strip = () => all('a').some((a) => a.getAttribute('href') === '/admin/security/sso')

  // Its own value of each line in place of the site's, to see what it may be.
  const own = async (...keys: string[]) => {
    for (const key of keys) {
      await show(key)
      await click(follow(key))
    }
  }

  it('is offered only what can still be chosen, with no word of the site', async () => {
    await openLines(org(site('thirdParty.access', 'read'), site('tokens.access', 'read')))
    await own('thirdParty.access')
    await settle(() => radios(ttp.admin.level).length > 0, 'the level')
    expect(radios(ttp.admin.level)).toEqual(['off', 'read'])
    expect(all('[role="radio"]').filter((r) => (r as HTMLButtonElement).disabled)).toEqual([])
    await own('tokens.access')
    expect(radios(ttp.tokens.level)).toEqual(['off', 'read'])
    expect(all('[role="radio"]').filter((r) => (r as HTMLButtonElement).disabled)).toEqual([])
    expect(text()).not.toContain(ttp.admin.limitedBySite)
    expect(text()).not.toContain(ttp.admin.setBySite)
    expect([held('thirdParty.access'), held('tokens.access')]).toEqual([null, null])
  })

  it('has no row for what the site locks', async () => {
    const locks = org(
      site('thirdParty.access', 'read', 'lock'),
      site('thirdParty.maxDays', 90, 'lock'),
      site('thirdParty.apps', { mode: 'any', allow: [], block: ['bad.example'] }, 'lock'),
      site('tokens.access', 'write', 'lock'),
    )
    await openLines(locks)
    expect(line('thirdParty.access')).toBeNull()
    expect(line('thirdParty.maxDays')).toBeNull()
    expect(line('tokens.access')).toBeNull()
    expect(line('tokens.maxDays')).not.toBeNull()
    await own('tokens.maxDays')
    expect(choices(ttp.admin.duration)).toBeNull()
    expect(choices(ttp.tokens.age)).not.toBeNull()
    await m!.unmount()
    m = await open(locks)
    await settled()
    expect(part('third-party-apps')).toBeUndefined()
    // Nothing is left under the first heading: it is not drawn. The connected apps are there.
    expect(headings()).not.toContain(ttp.admin.appsTitle)
    expect(headings()).toContain(ttp.admin.connected)
    expect(headings()).toContain(ttp.tokens.title)
  })

  it('lists the days up to the site’s, and no row where one is left', async () => {
    await openLines(org(site('thirdParty.maxDays', 90), site('tokens.maxDays', 30)))
    await own('thirdParty.maxDays')
    expect(line('tokens.maxDays')).toBeNull()
    expect(choices(ttp.admin.duration)).toEqual([
      ['30', false],
      ['90', false],
    ])
    expect(choices(ttp.tokens.age)).toBeNull()
  })

  it('has no "no limit" where following the site gives a number of days', async () => {
    await openLines(org(site('thirdParty.maxDays', 90, 'allow')))
    await own('thirdParty.maxDays')
    expect(choices(ttp.admin.duration)!.map(([v]) => v)).toEqual(['30', '90', '180', '365'])
    // The token's age has nothing above it.
    await own('tokens.maxDays')
    expect(choices(ttp.tokens.age)!.map(([v]) => v)).toContain('')
  })

  it('goes by the value of a rule for the organization that stands above', async () => {
    const rule = (key: string, value: number) => (d: FixtureData) =>
      ownRule(d, '01TNACMEXX', key, {
        rules: [{ source: 'manual', value, lower: null, inEffect: true }],
      })
    await openLines(org(site('thirdParty.maxDays', null, 'allow'), rule('thirdParty.maxDays', 45)))
    await own('thirdParty.maxDays')
    expect(choices(ttp.admin.duration)!.map(([v]) => v)).toEqual(['30', '45', '90', '180', '365'])
  })

  it('has neither the apps nor their connections while the site has third-party apps off', async () => {
    m = await open(org(apps, site('thirdParty.access', 'off')))
    await settled()
    expect(headings()).not.toContain(ttp.admin.appsTitle)
    expect(headings()).not.toContain(ttp.admin.connected)
    expect(headings()).toContain(ttp.tokens.title)
    expect(m.requests.some((r) => r.url.startsWith('/api/admin/third-party/apps'))).toBe(false)
  })

  it('has no tokens while the site has them off', async () => {
    m = await open(org(site('tokens.access', 'off')))
    await settled()
    expect(headings()).toContain(ttp.admin.appsTitle)
    expect(headings()).not.toContain(ttp.tokens.title)
    expect(m.requests.some((r) => r.url.startsWith('/api/admin/tokens'))).toBe(false)
  })

  const asked = () => m!.requests.some((r) => r.url.startsWith('/api/admin/third-party/policy'))
  // (Before the session is in, the gate draws the same page: the question comes first.)
  const nowhere = async () => {
    await settle(() => asked() && text().includes(t.notFound), 'the page of an address that leads nowhere')
    await new Promise((r) => setTimeout(r, 50))
    expect(text()).toContain(t.notFound)
  }
  const shut = org(site('thirdParty.access', 'off'), site('tokens.access', 'off', 'lock'))

  it('has no page, no menu entry and nothing to find while both are off', async () => {
    m = await open(shut)
    await nowhere()
    expect(part('third-party-access')).toBeUndefined()
    expect(navItem()).toBeUndefined()
  })

  it('has the menu entry and the page from the first frame by the last answer', async () => {
    m = await open(org())
    await settled()
    await m.unmount()
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => (release = r))
    m = await mount(routes, {
      entries: ['/admin/security/sso'],
      signIn: true,
      fixtures: { mode: 'accounts', data: org() },
      delay: (_m, url) => (url.startsWith('/api/admin/third-party') ? gate : 0),
    })
    await settle(strip, 'the tabs')
    expect(navItem()).toBeDefined()
    release()
  })

  it('lists no entry before it was ever known', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => (release = r))
    m = await mount(routes, {
      entries: ['/admin/security/sso'],
      signIn: true,
      fixtures: { mode: 'accounts', data: org() },
      delay: (_m, url) => (url.startsWith('/api/admin/third-party') ? gate : 0),
    })
    await settle(strip, 'the tabs')
    expect(navItem()).toBeUndefined()
    release()
    await settle(() => navItem() !== undefined, 'the entry')
  })

  it('does not list the apps the site does not allow, and refuses to add one', async () => {
    m = await open(
      org(
        site(
          'thirdParty.apps',
          { mode: 'listed', allow: ['good.example', 'bad.example'], block: ['bad.example'] },
          'allow',
        ),
      ),
    )
    await settled()
    await settle(() => part('third-party-allow') !== undefined, 'the list')
    // One mode is left: its row is not there, and the list is named for what it is.
    expect(radios(ttp.admin.allowed)).toEqual([])
    const listed = () => slot('third-party-entry').map((r) => r.textContent)
    expect(listed()).toEqual(['good.example'])
    expect(text()).not.toContain('bad.example')
    expect(text()).not.toContain(ttp.admin.setBySite)
    for (const [list, app] of [
      ['third-party-allow', 'other.example'],
      ['third-party-block', 'bad.example'],
    ] as const) {
      await click(button(list === 'third-party-allow' ? ttp.admin.narrow : ttp.admin.add, part(list)))
      await settle(() => dialog() !== undefined, 'the dialog')
      await type(dialog().querySelector<HTMLInputElement>('input[type="text"], input:not([type])')!, app)
      await click(button(ttp.admin.add, dialog()))
      await settle(() => dialog()?.textContent!.includes(ttp.admin.appRefused), 'the refusal')
      await click(button(ttp.cancel, dialog()))
      await settle(() => dialog() === undefined, 'closed')
    }
    expect(writes('PUT', '/api/admin/tenants/')).toEqual([])
  })

  // A second visit, with what the first one remembered. The answer about the page takes a moment.
  const again = async (first: (d: FixtureData) => void, then: (d: FixtureData) => void) => {
    m = await open(first)
    await settle(() => part('third-party-access') !== undefined || (asked() && text().includes(t.notFound)), 'first')
    await m.unmount()
    m = await mount(routes, {
      entries: ['/admin/security/access'],
      signIn: true,
      fixtures: { mode: 'accounts', data: then },
      delay: (_m, url) => (url.startsWith('/api/admin/third-party/policy') ? 100 : 0),
    })
  }

  it('still says page not found at the address by a remembered off', async () => {
    await again(shut, shut)
    await nowhere()
  })

  it('has the page at the address again once it is on, whatever is remembered', async () => {
    await again(shut, org())
    await settled()
  })

  it('does not say page not found while an old off is asked about again', async () => {
    let data: FixtureData
    let gate: Promise<void> | null = null
    let release: () => void = () => undefined
    m = await mount(routes, {
      entries: ['/admin/security/access'],
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => shut((data = d)) },
      delay: (_m, url) => (url.startsWith('/api/admin/third-party/policy') && gate) || 0,
    })
    await nowhere()
    setSite(data!, 'thirdParty.access', 'write', { mode: 'tighten' })
    setSite(data!, 'tokens.access', 'write', { mode: 'tighten' })
    gate = new Promise<void>((r) => (release = r))
    await act(async () => {
      void m!.qc.invalidateQueries({ queryKey: ['admin', 'thirdParty', 'policy'] })
      await new Promise((r) => setTimeout(r, 20))
    })
    expect(text()).not.toContain(t.notFound)
    await act(async () => release())
    await settled()
  })

  it('says that the answer was lost, with a way to ask again, on a first visit', async () => {
    let lost = true
    m = await mount(routes, {
      entries: ['/admin/security/access'],
      signIn: true,
      fixtures: { mode: 'accounts', data: org() },
      delay: (_m, url) => {
        if (lost && url.startsWith('/api/admin/third-party/policy')) throw new TypeError('no network')
        return 0
      },
    })
    await settle(() => text().includes(ttp.loadFailed) || button(t.list.retry) !== undefined, 'the error')
    lost = false
    await click(button(t.list.retry))
    await settled()
  })

  it('keeps the way back after the fewer days of a site’s most were picked', async () => {
    await openLines(
      org(
        (d) => setSite(d, 'tokens.maxDays', null, { mode: 'restrict', max: 60 }),
        (d) => ownRule(d, d.admin.tenants.find((x) => x.slug === 'acme')!.id, 'tokens.maxDays', { value: 30 }),
      ),
    )
    await show('tokens.maxDays')
    expect(choices(ttp.tokens.age)).toEqual([
      ['30', false],
      ['60', false],
    ])
  })

  it('offers to refuse an app only where the list can be written', async () => {
    const connected = (d: FixtureData) => {
      const t = d.admin.tenants.find((x) => x.slug === 'acme')!
      addGrant(d, addPerson(d, 'carol'), 'Helper', { tenant: t.id })
    }
    m = await open(org(connected, site('thirdParty.apps', { mode: 'any', allow: [], block: [] }, 'lock')))
    await settled()
    await settle(() => slot('third-party-app').length === 1, 'the app')
    await click(slot('third-party-app')[0]!.querySelector('[aria-haspopup="menu"]'))
    await settle(() => all('[role="menuitem"]').length > 0, 'the menu')
    const items = all('[role="menuitem"]').map((i) => i.textContent)
    expect(items).toContain(ttp.admin.disconnectEveryone)
    expect(items).not.toContain(ttp.admin.block)
  })

  it('says that adding narrows, where the site’s list is what the organization has', async () => {
    m = await open(org(site('thirdParty.apps', { mode: 'listed', allow: ['good.example'], block: [] }, 'allow')))
    await settled()
    await settle(() => part('third-party-allow') !== undefined, 'the list')
    expect(button(ttp.admin.add, part('third-party-allow'))).toBeUndefined()
    await click(button(ttp.admin.narrow, part('third-party-allow')))
    await settle(() => dialog() !== undefined, 'the dialog')
    expect(dialog().textContent).toContain(ttp.admin.narrows)
  })
})
