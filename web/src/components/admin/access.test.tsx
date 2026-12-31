// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { byLabel, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addGrant, addPerson, addTenant, addToken, asOrgAdmin, ownRule, setSite } from '@/testing/adminScene'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { AIAppsDoc, SettingLower } from '@/api/types'
import { tai } from '@/i18n/aiApps'
import { tc } from '@/i18n/console'
import { tk } from '@/i18n/tokens'
import { relativeTime, shortDate } from '@/lib/time'
import { AdminGate } from './AdminGate'
import { hostOf } from './ai/Policy'

// The administration's "AI and connected apps" (docs/api.md, "AI apps and tokens"), against the fixture server.

beforeAll(installDomShims)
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
  await click(root.querySelector(`[aria-label="${tai.actionsFor(of)}"]`))
  await settle(() => all('[role="menuitem"]').some((i) => i.textContent === item), `the menu entry ${item}`)
  await click(all('[role="menuitem"]').find((i) => i.textContent === item))
}
const writes = (method: string, start: string) =>
  m!.requests
    .filter((r) => r.method === method && r.url.startsWith(start))
    .map((r) => [r.url, r.body ? JSON.parse(r.body) : null] as const)
const ready = () => settle(() => part('ai-level') !== undefined && part('ai-apps') !== undefined, 'the page')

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

describe('the page of AI and connected apps', () => {
  it('has its name, its parts in order, and no field standing open', async () => {
    m = await open(apps)
    await ready()
    await settle(() => slot('ai-app').length === 2, 'the apps')
    expect(['AI and connected apps', 'AI 与应用连接']).toContain(tc.tabs.security.access)
    const headings = all('h2, h3').map((h) => h.textContent)
    const order = [tai.admin.appsTitle, tai.admin.connected, tai.tokens.title]
    expect(headings.filter((h) => order.includes(h!))).toEqual(order)
    const at = [tai.admin.level, tai.admin.allowed, tai.admin.duration].map((s) => text().indexOf(s))
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(all('input[type="text"], input[type="search"], textarea, input:not([type])', part('ai-access'))).toEqual([])
    expect(text()).not.toMatch(/MCP|OAuth|grant/i)
  })

  it('sets what AI apps may do at once', async () => {
    m = await open()
    await ready()
    expect(radio(tai.admin.level, 'write').getAttribute('aria-checked')).toBe('true')
    await click(radio(tai.admin.level, 'read'))
    await settle(() => radio(tai.admin.level, 'read').getAttribute('aria-checked') === 'true', 'read only')
    await settle(() => writes('PUT', '/api/admin/settings/').length === 1, 'sent')
    expect(writes('PUT', '/api/admin/settings/')).toEqual([['/api/admin/settings/ai.access', { value: 'read' }]])
  })

  it('sets how long a connection and a token last', async () => {
    m = await open()
    await ready()
    await type(document.querySelector<HTMLSelectElement>(`select[aria-label="${tai.admin.duration}"]`)!, '90')
    await type(document.querySelector<HTMLSelectElement>(`select[aria-label="${tai.tokens.age}"]`)!, '30')
    await settle(() => writes('PUT', '/api/admin/settings/').length === 2, 'sent')
    expect(writes('PUT', '/api/admin/settings/')).toEqual([
      ['/api/admin/settings/ai.maxDays', { value: 90 }],
      ['/api/admin/settings/tokens.maxDays', { value: 30 }],
    ])
  })

  it('adds an app that is not allowed from a dialog, taking the host out of a pasted address', async () => {
    m = await open()
    await ready()
    await click(button(tai.admin.add, part('ai-block')))
    await settle(() => dialog() !== undefined, 'the dialog')
    const input = dialog().querySelector<HTMLInputElement>('input[type="text"], input:not([type])')!
    await type(input, 'https://Assistant.example.com/chat?x=1')
    await click(button(tai.admin.add, dialog()))
    await settle(() => slot('ai-entry', part('ai-block')).length === 1, 'listed')
    expect(writes('PUT', '/api/admin/settings/ai.apps')[0][1]).toEqual({
      value: { mode: 'any', allow: [], block: ['assistant.example.com'] },
      base: { mode: 'any', allow: [], block: [] },
    })
    expect(part('ai-block').textContent).toContain('assistant.example.com')
  })

  it('allows only listed apps, apps on people’s own devices among them', async () => {
    m = await open()
    await ready()
    expect(part('ai-allow')).toBeUndefined()
    await click(radio(tai.admin.allowed, 'listed'))
    await settle(() => part('ai-allow') !== undefined, 'the list')
    expect(text()).toContain(tai.admin.noneAllowed)
    await click(button(tai.admin.add, part('ai-allow')))
    await settle(() => dialog() !== undefined, 'the dialog')
    await click(dialog().querySelector('[role="checkbox"], input[type="checkbox"]'))
    await click(button(tai.admin.add, dialog()))
    await settle(() => slot('ai-entry', part('ai-allow')).length === 1, 'listed')
    expect(part('ai-allow').textContent).toContain(tai.localApps)
    expect((writes('PUT', '/api/admin/settings/ai.apps')[1][1] as { value: AIAppsDoc }).value).toEqual({
      mode: 'listed',
      allow: ['@local'],
      block: [],
    })
    // Removing it again is one press.
    await click(byLabel(tai.admin.remove(tai.localApps)))
    await settle(() => slot('ai-entry', part('ai-allow')).length === 0, 'removed')
  })

  it('shows three of a long list of apps with no search, and all of them in a window that has one', async () => {
    m = await open((d) => {
      const block = Array.from({ length: 120 }, (_, i) => `bad${String(i).padStart(3, '0')}.example`)
      setSite(d, 'ai.apps', { mode: 'any', allow: [], block })
    })
    await ready()
    await settle(() => slot('ai-entry', part('ai-block')).length === 3, 'three')
    expect(all('input', part('ai-block'))).toEqual([])
    await click(button(tai.viewAll(120)))
    await settle(() => slot('ai-entry', dialog() ?? document).length === 120, 'all of them')
    await type(dialog().querySelector<HTMLInputElement>('input[type="search"]')!, 'bad11')
    await settle(() => slot('ai-entry', dialog()).length === 10, 'what the search finds')
    await click(byLabel(tai.admin.remove('bad110.example')))
    await settle(() => slot('ai-entry', dialog()).length === 9, 'removed in the window')
    expect((writes('PUT', '/api/admin/settings/ai.apps')[0][1] as { value: AIAppsDoc }).value.block).toHaveLength(119)
  })

  it('keeps every piece of the small text whole, a long name cut with the whole of it in its title', async () => {
    const long = 'A research assistant with a very long name that has to be cut'
    m = await open((d) => connect(d, long, ['carol']))
    await settle(() => slot('ai-app').length === 1, 'the app')
    const pieces = slot('piece', slot('ai-app')[0])
    expect(pieces.map((p) => p.textContent)).toEqual([long, tai.people(1), tai.neverUsed])
    for (const p of pieces) expect(p.querySelector('.truncate')!.getAttribute('title')).toBe(p.textContent)
  })

  it('has a row for each app, and disconnects everybody of one after asking with their number', async () => {
    m = await open(apps)
    await settle(() => slot('ai-app').length === 2, 'the apps')
    const row = slot('ai-app')[0]
    expect(row.textContent).toContain('helper.example')
    expect(row.textContent).toContain('Helper')
    expect(row.textContent).toContain(tai.people(3))
    await menu('helper.example', tai.admin.disconnectEveryone)
    await settle(() => question() !== null, 'the question')
    expect(question()!.textContent).toContain(tai.admin.confirmAppText(3))
    await answer(tai.admin.disconnect)
    await settle(() => slot('ai-app').length === 1, 'gone')
    expect(writes('POST', '/api/admin/ai/disconnect')).toEqual([
      ['/api/admin/ai/disconnect', { app: 'helper.example' }],
    ])
  })

  it('does not allow an app: it is disconnected and blocked at once', async () => {
    m = await open(apps)
    await settle(() => slot('ai-app').length === 2, 'the apps')
    await menu('helper.example', tai.admin.block)
    await answer(tai.admin.disconnectAndBlock)
    await settle(() => slot('ai-app').length === 1, 'gone')
    expect(writes('POST', '/api/admin/ai/disconnect')[0][1]).toEqual({ app: 'helper.example', block: true })
    await settle(() => part('ai-block').textContent!.includes('helper.example'), 'in the list')
  })

  it('opens the people behind a row, and disconnects one of the app or all of their apps', async () => {
    m = await open(apps)
    await settle(() => slot('ai-app').length === 2, 'the apps')
    await click(slot('ai-app')[0].querySelector('[data-slot="ai-open"]'))
    await settle(() => slot('ai-grant', dialog() ?? document).length === 3, 'the people')
    await menu('名 carol', tai.admin.disconnect, dialog())
    await answer(tai.admin.disconnect)
    await settle(() => slot('ai-grant', dialog()).length === 2, 'one gone')
    await menu('名 dave', tai.admin.disconnectPerson, dialog())
    await answer(tai.admin.disconnect)
    await settle(() => slot('ai-grant', dialog()).length === 1, 'two gone')
    const sent = writes('POST', '/api/admin/ai/disconnect').map(([, body]) => body)
    expect(sent[0]).toMatchObject({ app: 'helper.example' })
    expect(Object.keys(sent[0]!)).toEqual(['app', 'user'])
    expect(Object.keys(sent[1]!)).toEqual(['user'])
  })

  it('disconnects everything after asking', async () => {
    m = await open(apps)
    await settle(() => slot('ai-app').length === 2, 'the apps')
    await menu(tai.admin.connected, tai.admin.disconnectEverything)
    await settle(() => question() !== null, 'the question')
    expect(question()!.textContent).toContain(tai.admin.confirmAppText(3))
    await answer(tai.admin.disconnectAll)
    await settle(() => text().includes(tai.admin.noneConnected), 'none left')
    expect(writes('POST', '/api/admin/ai/disconnect')[0][1]).toEqual({ all: true })
  })

  it('shows a few of many apps, and the rest in a window with search and pages', async () => {
    m = await open((d) => {
      const who = addPerson(d, 'carol')
      for (let i = 0; i < 120; i++) addGrant(d, who, `app${String(i).padStart(3, '0')}`)
    })
    await settle(() => slot('ai-app').length === 5, 'a few')
    await click(button(tai.viewAll(120)))
    await settle(() => slot('ai-app', dialog() ?? document).length === 50, 'the first page')
    await click(button(tai.showMore, dialog()))
    await settle(() => slot('ai-app', dialog()).length === 100, 'the second page')
    await type(dialog().querySelector<HTMLInputElement>('input[type="search"]')!, 'app11')
    await settle(() => slot('ai-app', dialog()).length === 10, 'what the search finds')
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
  const active = () => slot('ai-token').filter((r) => r.dataset.state === 'active')

  it('revokes one, and all of a person', async () => {
    m = await open(tokens)
    await settle(() => slot('ai-token').length === 3, 'the tokens')
    await menu('dave one', tai.tokens.revoke)
    await answer(tai.tokens.revoke)
    await settle(() => active().length === 2, 'one revoked')
    expect(writes('DELETE', '/api/admin/tokens/')).toHaveLength(1)
    await menu('carol one', tai.tokens.revokePerson)
    await answer(tai.tokens.revoke)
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
    await settle(() => slot('ai-token').length === 3, 'the tokens')
    const row = slot('ai-token').find((r) => r.textContent!.includes('dave one'))!
    expect(row.textContent).toContain(tk.expiresOn(shortDate(new Date('2031-03-04T15:06:07Z'))))
    expect(row.textContent).toContain(tai.lastUsed(relativeTime(new Date(Date.now() - 3 * 86_400_000).toISOString())))
    expect(row.textContent).not.toMatch(/\d:\d\d/)
  })

  it('revokes all after asking with the number of people', async () => {
    m = await open(tokens)
    await settle(() => slot('ai-token').length === 3, 'the tokens')
    await menu(tai.tokens.list, tai.tokens.revokeAll)
    await settle(() => question() !== null, 'the question')
    expect(question()!.textContent).toContain(tai.tokens.confirmAllText(2))
    await answer(tai.tokens.revokeAll)
    await settle(() => active().length === 0, 'revoked')
    expect(writes('POST', '/api/admin/tokens/revoke')[0][1]).toEqual({ all: true })
  })
})

describe('an organization’s console', () => {
  let acme = ''
  const org = (site: unknown, lower?: SettingLower) => (d: FixtureData) => {
    const t = addTenant(d, 'acme', 'Acme')
    acme = t.id
    setSite(d, 'ai.access', site, lower ?? { mode: 'tighten' })
    asOrgAdmin(d, t)
  }

  it('has the page, where what the site shuts cannot be chosen', async () => {
    m = await open(org('read'))
    await ready()
    expect(radio(tai.admin.level, 'write').disabled).toBe(true)
    expect(radio(tai.admin.level, 'read').getAttribute('aria-checked')).toBe('true')
    expect(text()).toContain(tai.admin.limitedBySite)
    await click(radio(tai.admin.level, 'off'))
    await settle(() => writes('PUT', `/api/admin/tenants/${acme}/settings/`).length === 1, 'sent')
    expect(writes('PUT', `/api/admin/tenants/${acme}/settings/`)[0][1]).toEqual({ value: 'off' })
    // Its own value can be given up again.
    await settle(() => button(tai.admin.followSite) !== undefined, 'the way back')
    await click(button(tai.admin.followSite))
    await settle(() => writes('PUT', `/api/admin/tenants/${acme}/settings/`).length === 2, 'sent')
    expect(writes('PUT', `/api/admin/tenants/${acme}/settings/`)[1][1]).toEqual({ value: null })
  })

  it('has the listed apps chosen, and no way to allow all, while the site allows only its list', async () => {
    m = await open((d) => {
      org('write')(d)
      setSite(d, 'ai.apps', { mode: 'listed', allow: ['good.example'], block: [] })
    })
    await ready()
    expect(radio(tai.admin.allowed, 'listed').getAttribute('aria-checked')).toBe('true')
    expect(radio(tai.admin.allowed, 'any').disabled).toBe(true)
    expect(part('ai-apps').textContent).toContain(tai.admin.limitedBySite)
    await click(radio(tai.admin.allowed, 'listed'))
    await new Promise((r) => setTimeout(r, 50))
    expect(writes('PUT', `/api/admin/tenants/${acme}/settings/`)).toEqual([])
  })

  const listedSite = (own?: AIAppsDoc) => (d: FixtureData) => {
    org('write')(d)
    setSite(d, 'ai.apps', { mode: 'listed', allow: ['good.example', 'other.example'], block: [] })
    if (own) ownRule(d, acme, 'ai.apps', { value: own })
  }
  const rowOf = (app: string) => slot('ai-entry', part('ai-allow')).find((r) => r.textContent!.includes(app))!

  it('shows the real result for a site’s app that the organization’s list leaves out', async () => {
    m = await open(listedSite({ mode: 'listed', allow: ['good.example'], block: [] }))
    await ready()
    expect(slot('ai-entry', part('ai-allow'))).toHaveLength(2)
    expect(rowOf('good.example').textContent).not.toContain(tai.admin.notAllowed)
    expect(rowOf('other.example').textContent).toContain(tai.admin.notAllowed)
    expect(rowOf('other.example').textContent).toContain(tai.admin.setBySite)
    expect(part('ai-allow').textContent).not.toContain(tai.admin.noneAllowed)
  })

  it('says before the first entry that it shuts the rest, and keeps the choice when the last one goes', async () => {
    m = await open(listedSite())
    await ready()
    const sent = () => writes('PUT', `/api/admin/tenants/${acme}/settings/ai.apps`)
    expect(rowOf('other.example').textContent).not.toContain(tai.admin.notAllowed)
    await click(button(tai.admin.add, part('ai-allow')))
    await settle(() => dialog() !== undefined, 'the dialog')
    expect(dialog().textContent).toContain(tai.admin.narrows)
    await type(dialog().querySelector<HTMLInputElement>('input[type="text"], input:not([type])')!, 'good.example')
    await click(button(tai.admin.add, dialog()))
    await settle(() => sent().length === 1, 'sent')
    expect((sent()[0][1] as { value: AIAppsDoc }).value).toEqual({
      mode: 'listed',
      allow: ['good.example'],
      block: [],
    })
    await settle(() => byLabel(tai.admin.remove('good.example')) !== null, 'its own entry')
    await click(byLabel(tai.admin.remove('good.example')))
    await settle(() => sent().length === 2, 'sent')
    expect((sent()[1][1] as { value: AIAppsDoc }).value).toEqual({ mode: 'listed', allow: [], block: [] })
    await settle(() => part('ai-allow').textContent!.includes(tai.admin.noneAllowed), 'none')
    expect(rowOf('good.example').textContent).toContain(tai.admin.notAllowed)
    // The way back to the site's list is the organization's to take.
    expect(button(tai.admin.followSite)).toBeDefined()
  })

  const ruled = (site: AIAppsDoc['mode'], rule: AIAppsDoc['mode']) => (d: FixtureData) => {
    org('write')(d)
    const doc = (mode: AIAppsDoc['mode']) => ({
      mode,
      allow: mode === 'listed' ? [`${site}-${rule}.example`] : [],
      block: [],
    })
    setSite(d, 'ai.apps', doc(site))
    ownRule(d, acme, 'ai.apps', {
      rules: [{ source: 'manual', value: doc(rule), lower: { mode: 'allow' }, inEffect: true }],
    })
  }

  it('can choose all where the site’s rule for it allows all, whatever the site’s own list says', async () => {
    m = await open(ruled('listed', 'any'))
    await ready()
    expect(radio(tai.admin.allowed, 'any').disabled).toBe(false)
    expect(radio(tai.admin.allowed, 'any').getAttribute('aria-checked')).toBe('true')
    expect(part('ai-allow')).toBeUndefined()
  })

  it('cannot choose all where the site’s rule for it allows only a list, whatever the site says', async () => {
    m = await open(ruled('any', 'listed'))
    await ready()
    expect(radio(tai.admin.allowed, 'any').disabled).toBe(true)
    expect(radio(tai.admin.allowed, 'listed').getAttribute('aria-checked')).toBe('true')
    expect(part('ai-allow').textContent).toContain('any-listed.example')
  })

  it('shows what the site lists and blocks, with no way to remove it', async () => {
    m = await open((d) => {
      org('write')(d)
      setSite(d, 'ai.apps', { mode: 'any', allow: [], block: ['bad.example'] })
    })
    await ready()
    expect(part('ai-block').textContent).toContain('bad.example')
    expect(part('ai-block').textContent).toContain(tai.admin.setBySite)
    expect(byLabel(tai.admin.remove('bad.example'))).toBeNull()
  })
})
