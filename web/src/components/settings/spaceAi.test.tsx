// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addGrant, addPerson } from '@/testing/adminScene'
import { tai } from '@/i18n/aiApps'
import { t } from '@/i18n'
import SettingsRoute from './SettingsRoute'

// The row "AI apps" of a space's settings, and the apps that reach the space, against the fixture server.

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
const words = tai.space
const all = (selector: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(selector)]
const section = () => document.querySelector<HTMLElement>('[data-slot="space-ai"]')
const radio = (label: string) => all('[role="radio"]', section()!).find((b) => b.textContent === label)!
const rows = () => all('[data-slot="space-grant"]')
const window_ = () => document.querySelector<HTMLElement>('[data-slot="ai-window"]')
const question = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const button = (label: string, root: ParentNode) => all('button', root).find((b) => b.textContent?.trim() === label)
const menu = async (of: string, item: string) => {
  await click(document.querySelector(`[aria-label="${tai.actionsFor(of)}"]`))
  await settle(() => all('[role="menuitem"]').some((i) => i.textContent === item), `the menu entry ${item}`)
  await click(all('[role="menuitem"]').find((i) => i.textContent === item))
}
const writes = () =>
  m!.requests
    .filter((r) => r.method !== 'GET' && r.url.startsWith('/api/spaces/default/ai'))
    .map((r) => [r.method, r.url, r.body ? JSON.parse(r.body) : null])

// `n` people's connections of `app` that reach the space.
const reaching =
  (app: string, n = 1) =>
  (d: FixtureData) => {
    for (let i = 0; i < n; i++) {
      const who = addPerson(d, `p${i}${app}`.toLowerCase())
      addGrant(d, who, app, {
        spaces: [{ id: 'default', name: 'Notes', effective: 'write' }],
      })
    }
  }
const set = (key: string, value: unknown) => (d: FixtureData) => {
  d.admin.settings.find((s) => s.key === key)!.site.value = value as never
}

const open = async (...seeds: ((d: FixtureData) => void)[]) => {
  m = await mount(routes, {
    entries: ['/settings/general?space=default'],
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => seeds.forEach((s) => s(d)) },
  })
  await settle(() => section() !== null, 'the section')
}

describe('AI apps in the settings of a space', () => {
  it('offers Off, Read only and Read and write, and saves at once', async () => {
    await open()
    expect(radio(tai.levels.write).getAttribute('aria-checked')).toBe('true')
    expect(section()!.textContent).toContain(words.noApps)
    // With none there is nothing to open.
    expect(button(words.apps(0), section()!)).toBeUndefined()
    await click(radio(tai.levels.read))
    await settle(() => radio(tai.levels.read).getAttribute('aria-checked') === 'true', 'read only')
    expect(writes()).toEqual([['PUT', '/api/spaces/default/ai/access', { value: 'read' }]])
    // The most there is, chosen again, limits nothing of the space's own.
    await click(radio(tai.levels.write))
    await settle(() => writes().length === 2, 'sent')
    expect(writes()[1]![2]).toEqual({ value: null })
  })

  it('shows what the layers above do not leave as disabled, with the reason', async () => {
    await open(set('ai.access', 'read'))
    expect((radio(tai.levels.write) as HTMLButtonElement).disabled).toBe(true)
    expect((radio(tai.levels.off) as HTMLButtonElement).disabled).toBe(false)
    expect(section()!.textContent).toContain(words.read.site)
  })

  it('is not there for a person who does not manage the space', async () => {
    m = await mount(routes, {
      entries: ['/settings/general?space=default'],
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => void Object.assign(d.spaces[0]!.info, { role: 'editor', permissions: ['read', 'write'] }),
      },
    })
    await settle(() => document.body.textContent!.includes(t.general.checkTitle), 'the page')
    expect(section()).toBeNull()
    expect(m.requests.some((r) => r.url.startsWith('/api/spaces/default/ai'))).toBe(false)
  })

  it('lists the apps that reach the space and takes one connection out of it', async () => {
    await open(reaching('Helper'), reaching('Other'))
    await settle(() => !!button(words.apps(2), section()!), 'the way to the apps')
    // A button that looks like one, as the other ways on this page do.
    expect(button(words.apps(2), section()!)!.className).toContain('border-border')
    await click(button(words.apps(2), section()!))
    await settle(() => rows().length === 2, 'both')
    expect(rows()[0]!.textContent).toContain('名 p0helper')
    await menu('Helper · 名 p0helper', words.remove)
    await settle(() => question() !== null, 'the question')
    expect(question()!.textContent).toContain(words.confirmOne('Helper'))
    expect(writes()).toEqual([])
    await click(button(words.removeOne, question()!))
    await settle(() => rows().length === 1, 'one left')
    expect(writes()[0]![1]).toMatch(/^\/api\/spaces\/default\/ai\/grants\/01GR/)
  })

  it('takes one app, or all, out of the space, saying how many people', async () => {
    await open(reaching('Helper', 3), reaching('Other'))
    await settle(() => !!button(words.apps(4), section()!), 'the way to the apps')
    await click(button(words.apps(4), section()!))
    await settle(() => rows().length === 4, 'all four')
    await menu('Helper · 名 p0helper', words.removeApp)
    await settle(() => question() !== null, 'the question')
    expect(question()!.textContent).toContain(words.confirmAppText(3))
    await click(button(words.removeOne, question()!))
    await settle(() => rows().length === 1, 'one left')
    expect(writes()[0]![1]).toBe('/api/spaces/default/ai/grants?app=helper.example')
    await click(button(words.removeAll, window_()!))
    await settle(() => question() !== null, 'the question')
    await click(button(words.removeAll, question()!))
    await settle(() => rows().length === 0, 'none')
    expect(writes()[1]![1]).toBe('/api/spaces/default/ai/grants?all=true')
  })

  it('reads a long list a page at a time, and searches it', async () => {
    await open(reaching('Helper', 120))
    await settle(() => !!button(words.apps(120), section()!), 'the way to the apps')
    await click(button(words.apps(120), section()!))
    await settle(() => rows().length === 50, 'a page')
    await click(button(tai.showMore, window_()!))
    await settle(() => rows().length === 100, 'two pages')
    await type(window_()!.querySelector<HTMLInputElement>('input[type="search"]')!, 'p119helper')
    await settle(() => rows().length === 1, 'what the search finds')
  })
})
