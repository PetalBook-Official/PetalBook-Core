// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { approveApp, withAuthorizationServer } from '@/api/fixtures/data/area'
import type { FixtureData } from '@/api/fixtures/data/model'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import type { Grant } from '@/api/types'
import { addSpace } from '@/testing/adminScene'
import { tai } from '@/i18n/aiApps'
import { tk } from '@/i18n/tokens'
import SettingsRoute from './SettingsRoute'

// "Apps and tokens" in the account settings, against the fixture server.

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
const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')!
const text = () => dialog()?.textContent ?? ''
const items = () => [...document.querySelectorAll<HTMLElement>('[data-slot="grant-item"]')]

// `seed` approves apps; the server has an authorization server only when `oauth`.
const open = async (oauth: boolean, seed?: (d: FixtureData) => void) => {
  m = await mount(routes, {
    entries: ['/settings/tokens'],
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        if (oauth) withAuthorizationServer(d)
        seed?.(d)
      },
    },
  })
  await settle(() => dialog() !== null && text().includes(tk.create), 'the tokens page')
}

const all = (selector: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(selector)]
const question = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const button = (label: string, root: ParentNode) => all('button', root).find((b) => b.textContent?.trim() === label)
const menu = async (of: string, item: string) => {
  await click(document.querySelector(`[aria-label="${tai.actionsFor(of)}"]`))
  await settle(() => all('[role="menuitem"]').some((i) => i.textContent === item), `the menu entry ${item}`)
  await click(all('[role="menuitem"]').find((i) => i.textContent === item))
}
const writes = (method: string) =>
  m!.requests
    .filter((r) => r.method === method && r.url.startsWith('/api/account/grants'))
    .map((r) => [r.url, r.body ? JSON.parse(r.body) : null])

// An app on two spaces, with what `extra` says of it.
const app =
  (name: string, extra: Partial<Grant> = {}) =>
  (d: FixtureData) => {
    if (d.spaces.length < 2) addSpace(d, 'Plans')
    approveApp(d, name)
    const g = d.area.account.grants!.at(-1)!
    g.app = `${name.toLowerCase()}.example`
    g.spaces = d.spaces.slice(0, 2).map((s) => ({ id: s.info.id, name: s.info.name, effective: 'write' }))
    Object.assign(g, extra)
  }
const both =
  (...seeds: ((d: FixtureData) => void)[]) =>
  (d: FixtureData) =>
    seeds.forEach((s) => s(d))

describe('connected apps in the account settings', () => {
  it('come first on the page, before the tokens', async () => {
    await open(true)
    await settle(() => text().includes(tai.mine.none), 'the empty list')
    expect(text().indexOf(tai.mine.title)).toBeLessThan(text().indexOf(tk.yours))
  })

  it('are not there when the server has no authorization server', async () => {
    await open(false)
    await settle(() => m!.requests.some((r) => r.url === '/api/account/grants'), 'the question')
    await new Promise((r) => setTimeout(r, 50))
    expect(text()).not.toContain(tai.mine.title)
    expect(text()).toContain(tk.yours)
  })

  it('show the app, its address, what it can do now and its spaces', async () => {
    await open(true, app('Helper'))
    await settle(() => items().length === 1, 'the app')
    const li = items()[0]
    expect(li.textContent).toContain('Helper')
    expect(li.textContent).toContain('helper.example')
    expect(li.textContent).toContain(tai.levels.write)
    expect(li.textContent).not.toContain(tai.mine.reasons.ai_read)
  })

  it('say why an app can do less than was chosen, and when it ends', async () => {
    await open(true, (d) => {
      app('Helper')(d)
      d.admin.settings.find((s) => s.key === 'ai.access')!.site.value = 'read'
      d.admin.settings.find((s) => s.key === 'ai.maxDays')!.site.value = 3650
    })
    await settle(() => items().length === 1, 'the app')
    expect(items()[0].textContent).toContain(tai.levels.read)
    expect(items()[0].textContent).toContain(tai.mine.reasons.ai_read)
    expect(items()[0].textContent).toContain(tai.mine.ends('').trim())
  })

  it('mark an app that is refused by name, in one badge and no sentence', async () => {
    await open(true, (d) => {
      app('Helper')(d)
      d.admin.settings.find((s) => s.key === 'ai.apps')!.site.value = {
        mode: 'any',
        allow: [],
        block: ['helper.example'],
      }
    })
    await settle(() => items().length === 1, 'the app')
    expect(items()[0].querySelector('[data-slot="badge"]')!.textContent).toBe(tai.admin.notAllowed)
    expect(items()[0].textContent).not.toContain(tai.levels.off)
    expect(items()[0].textContent!.split(tai.admin.notAllowed)).toHaveLength(2)
  })

  it('join the names of its spaces as the language does', async () => {
    await open(true, app('Helper'))
    await settle(() => items().length === 1, 'the app')
    expect(items()[0].textContent).toContain(`${tai.mine.join}Plans`)
  })

  it('can be made smaller: fewer spaces, or reading only', async () => {
    await open(true, app('Helper'))
    await settle(() => items().length === 1, 'the app')
    await menu('Helper', tai.mine.change)
    await settle(() => document.querySelector('[data-slot="ai-change"]') !== null, 'the dialog')
    const form = document.querySelector<HTMLElement>('[data-slot="ai-change"]')!
    const boxes = all('input[type="checkbox"]', form)
    expect(boxes).toHaveLength(2)
    await type(form.querySelector('select')!, 'read')
    await click(boxes[1])
    const save = () => all('button').find((b) => b.getAttribute('type') === 'submit' && b.textContent === tai.mine.save)
    await click(save())
    await settle(() => writes('PATCH').length === 1, 'sent')
    expect(writes('PATCH')[0][1]).toMatchObject({ access: 'read' })
    expect((writes('PATCH')[0][1] as { spaces: string[] }).spaces).toHaveLength(1)
    await settle(() => items()[0].textContent!.includes(tai.levels.read), 'read again')
  })

  it('are disconnected one by one after asking', async () => {
    await open(true, both(app('Keep'), app('Drop')))
    await settle(() => items().length === 2, 'both apps')
    await menu('Drop', tai.mine.disconnect)
    await settle(() => question() !== null, 'the question')
    expect(question()!.textContent).toContain(tai.mine.confirmOne('Drop'))
    expect(writes('DELETE')).toEqual([])
    await click(button(tai.mine.disconnect, question()!))
    await settle(() => items().length === 1, 'one left')
    expect(items()[0].textContent).toContain('Keep')
    expect(writes('DELETE')).toHaveLength(1)
  })

  it('are all disconnected at once after asking', async () => {
    await open(true, both(app('One'), app('Two')))
    await settle(() => items().length === 2, 'both apps')
    await menu(tai.mine.title, tai.mine.disconnectAll)
    await settle(() => question() !== null, 'the question')
    await click(button(tai.mine.disconnectAll, question()!))
    await settle(() => text().includes(tai.mine.none), 'none')
    expect(writes('DELETE').map(([url]) => url)).toEqual(['/api/account/grants'])
  })

  it('say what a new token may be, when the server allows less', async () => {
    await open(true)
    m!.fx.fail('POST', '/api/account/tokens', 400, { code: 'invalid', max: 'read' })
    await click(button(tk.create, dialog()))
    await type(
      dialog().querySelector<HTMLInputElement>(`form[aria-label="${tk.createTitle}"] input:not([type="checkbox"])`)!,
      'script',
    )
    await click(button(tk.submit, dialog()))
    await settle(() => text().includes(tai.mine.readOnlyTokens), 'why')
    expect(dialog().querySelector('#token-access option[value="write"]')).toBeNull()
  })

  it('show a few, and all in a window with a search', async () => {
    await open(true, (d) => {
      for (let i = 0; i < 120; i++) app(`App${String(i).padStart(3, '0')}`)(d)
    })
    await settle(() => items().length === 5, 'a few')
    await click(button(tai.viewAll(120), dialog()))
    await settle(() => document.querySelector('[data-slot="ai-window"]') !== null, 'the window')
    const window = () => document.querySelector<HTMLElement>('[data-slot="ai-window"]')!
    await type(window().querySelector<HTMLInputElement>('input[type="search"]')!, 'app11')
    await settle(() => all('[data-slot="grant-item"]', window()).length === 10, 'what the search finds')
  })
})
