// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { ta } from '@/i18n/admin'
import { adminEn } from '@/i18n/admin/en-US'
import { adminZhCN } from '@/i18n/admin/zh-CN'
import { chooseChip, click, installDomShims, mount, press, settle, type, type FxMounted } from '@/testing/harness'
import { pressSave, saveBar } from '@/testing/settingsPage'
import { tt } from '@/i18n/tenants'
import { AdminGate } from './AdminGate'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const d = ta.daily
const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div data-testid="elsewhere" />} />
    </Routes>
  </SidebarProvider>
)
// The scene is made through the fixture's own routes, before the page opens: what a person would have saved.
type Admin = (method: string, path: string, body?: unknown) => unknown
const SETTINGS = '/admin/daily/settings'
const SOURCES = '/admin/daily/sources'
const open = async (scene?: (admin: Admin) => void, at = SETTINGS) => {
  m = await mount(routes, {
    entries: (fx) => {
      scene?.((method, path, body) => fx.call(method, path, body))
      return [at]
    },
    signIn: true,
    fixtures: { mode: 'accounts' },
  })
  await settle(
    () =>
      document.querySelector(at === SOURCES ? '[data-slot="daily-sources"]' : '[data-slot="daily-settings-form"]') !==
      null,
    'the page',
  )
}
const onSources = (scene?: (admin: Admin) => void) => open(scene, SOURCES)
// Saves the settings page and waits until the requests are done.
const saveSettings = async () => {
  await pressSave()
  await settle(() => saveBar() === null, 'the settings saved')
}
// The menu items of an open menu; the last one with the text is the one on top.
const menuItem = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].findLast((e) => e.textContent?.trim() === label) ??
  null
const pickMenu = async (trigger: Element | null, label: string) => {
  await click(trigger)
  await settle(() => menuItem(label) !== null, `the menu item ${label}`)
  await click(menuItem(label))
}
// The page's "Add source" menu (the site's list), or the one button of an organization's.
const addApi = () => pickMenu(byText('button', d.list.add), d.list.addApi)
const addLines = () => pickMenu(byText('button', d.list.add), d.list.addLines)
const rowMenu = (id: string, name: string) =>
  document.querySelector<HTMLElement>(`[data-api="${id}"] [aria-label="${d.list.menuFor(name)}"]`)
// What the page wrote. The default, the languages and what spaces may do are the settings daily.default, daily.languages,
// daily.own and daily.api (PUT /api/admin/settings/{key}); each is listed here as one write to /api/admin/daily with the
// field it is, so the tests say what was written and not how many requests it took.
const SETTING = '/api/admin/settings/daily.'
const FIELD: Record<string, (v: unknown) => Record<string, unknown>> = {
  default: (v) => ({ default: v }),
  languages: (v) => ({ languages: v }),
  own: (v) => ({ allow: { own: v } }),
  api: (v) => ({ allow: { api: v } }),
}
const calls = () =>
  m!.requests
    .filter((r) => r.method !== 'GET' && (r.url.startsWith('/api/admin/daily') || r.url.startsWith(SETTING)))
    .map((r) =>
      r.url.startsWith(SETTING)
        ? {
            method: r.method,
            url: '/api/admin/daily',
            body: FIELD[r.url.slice(SETTING.length)](JSON.parse(r.body!).value),
          }
        : { method: r.method, url: r.url, body: r.body ? JSON.parse(r.body) : undefined },
    )
const byText = (selector: string, text: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].find((e) => e.textContent?.trim() === text) ?? null
// The save button of the interface form when one is open (the sections above have their own).
const formSave = () => document.querySelector<HTMLElement>('[data-slot="api-form"] button[type="submit"]')
const api = (id: string) => document.querySelector<HTMLElement>(`[data-api="${id}"]`)
const input = (id: string) => document.getElementById(id) as HTMLInputElement
// The per-language sources of the default: a summary row for each language, and a panel that edits one of them.
const rowOf = (l: string) => document.querySelector<HTMLElement>(`[data-slot="daily-source-row"][data-lang="${l}"]`)
const rowLangs = () =>
  [...document.querySelectorAll('[data-slot="daily-source-row"]')].map((e) => e.getAttribute('data-lang'))
const chipsOf = (l: string) =>
  [...(rowOf(l)?.querySelectorAll('[data-slot="source-chip"]') ?? [])].map((e) => e.textContent?.trim())
const panel = () => document.querySelector<HTMLElement>('[data-slot="daily-source-panel"]')
const editRow = async (l: string) => {
  await click(rowOf(l)!.querySelector('[data-action="edit"]'))
  await settle(() => panel() !== null, 'the panel')
}
const closePanel = async () => {
  if (panel() === null) return
  await click(panel()!.querySelector('[data-slot="sheet-close"]'))
  await settle(() => panel() === null, 'the panel closed')
}
const sourceKind = async () => click([...document.querySelectorAll<HTMLInputElement>('input[name="daily-default"]')][3])
const panelItems = () =>
  [...(panel()?.querySelectorAll('[data-source-kind]') ?? [])].map(
    (e) => e.getAttribute('data-api-item') ?? e.getAttribute('data-source-kind'),
  )
const panelSelect = (l: string) => document.getElementById(`daily-default-api-${l}`) as unknown as HTMLSelectElement
const GOOD = {
  id: 'quotes',
  name: '语录',
  lang: 'zh-CN',
  url: 'https://example.org/q?l={lang}',
  text: 'hitokoto',
  source: 'from',
  author: 'from_who',
  link: '',
  refresh: 'daily',
  refreshMinutes: 0,
  skipNew: true,
  rps: 2,
  enabled: true,
}

describe("the administrators' daily text page", () => {
  it('is a section of the administration with its own address, for administrators only', async () => {
    await open()
    expect(document.querySelector('nav[aria-label="' + tc.nav + '"] [aria-current="page"]')?.textContent).toBe(
      tc.sections.daily,
    )
    await m!.unmount()
    // A member never gets it, nor fetches it.
    m = await mount(routes, { entries: ['/admin/daily'], fixtures: { mode: 'accounts' } })
    expect(document.querySelector('[data-slot="daily-settings-form"]')).toBeNull()
  })

  it('has two pages, Settings and Sources, and the old address of the one page lands on the first', async () => {
    await open(undefined, '/admin/daily/daily')
    expect(document.querySelector('[data-slot="daily-settings-form"]')).not.toBeNull()
    const strip = document.querySelector('nav[aria-label="' + tc.tabsLabel + '"]')!
    const tabs = [...strip.querySelectorAll('a')]
    expect(tabs.map((a) => a.textContent?.trim())).toEqual([tc.tabs.daily.settings, tc.tabs.daily.sources])
    expect(strip.querySelector('[aria-current="page"]')?.textContent).toBe(tc.tabs.daily.settings)
    await click(tabs[1])
    await settle(() => document.querySelector('[data-slot="daily-sources"]') !== null, 'the sources')
  })

  it('shows the two switches spaces are limited by, on and usable once the server sends them', async () => {
    await open()
    const [own, apiSwitch] = [
      ...document.querySelectorAll<HTMLElement>('[data-slot="daily-settings-form"] [role="switch"]'),
    ]
    expect(own.getAttribute('aria-checked')).toBe('true')
    expect(own.hasAttribute('data-disabled')).toBe(false)
    expect(apiSwitch.hasAttribute('data-disabled')).toBe(false)
    expect(document.body.textContent).toContain(d.allowOwn)
    expect(document.body.textContent).toContain(d.allowApi)
  })

  it('what spaces may do is a change of the page: marked as changed, written with the bar, and put back by Discard', async () => {
    await open()
    const own = () => document.querySelector<HTMLElement>('[data-slot="daily-settings-form"] [role="switch"]')!
    await click(own())
    // Nothing is written until the bar's Save; the row says it is changed.
    expect(own().getAttribute('aria-checked')).toBe('false')
    expect(document.querySelector('[data-slot="settings-row"][data-changed]')).not.toBeNull()
    expect(saveBar()).not.toBeNull()
    expect(calls()).toEqual([])
    await click(saveBar()!.querySelector('[data-slot="save-bar-discard"]'))
    expect(own().getAttribute('aria-checked')).toBe('true')
    expect(saveBar()).toBeNull()
    await click(own())
    await saveSettings()
    expect(calls()).toEqual([{ method: 'PUT', url: '/api/admin/daily', body: { allow: { own: false } } }])
    await settle(() => own().getAttribute('aria-checked') === 'false', 'the saved value')
    expect(document.querySelector('[data-slot="settings-row"][data-changed]')).toBeNull()
  })

  it('the languages: pick one from the known ones, search them, type any valid tag, take one away; written with the page', async () => {
    await open()
    expect(
      [
        ...document.querySelectorAll(
          '[data-slot="daily-settings-form"] ul[aria-label="' + d.languagesTitle + '"]:not([role="listbox"]) li',
        ),
      ].map((l) => l.textContent?.trim()),
    ).toEqual([d.allLanguages, 'zh-CN', 'en-US'])
    // The known languages are offered by tag, native name and English name, searchable.
    const picker = () =>
      document.querySelector<HTMLElement>('[data-slot="daily-settings-form"] [data-slot="language-picker"]')!
    expect(picker().querySelector('[data-tag="pt-BR"]')).not.toBeNull()
    expect(picker().querySelector('[data-tag="en-US"]')).toBeNull() // already a tab
    await type(input('daily-lang'), 'portug')
    expect([...picker().querySelectorAll('[data-tag]')].map((b) => b.getAttribute('data-tag'))).toEqual([
      'pt-BR',
      'pt-PT',
    ])
    await type(input('daily-lang'), '繁體')
    expect([...picker().querySelectorAll('[data-tag]')].map((b) => b.getAttribute('data-tag'))).toEqual([
      'zh-TW',
      'zh-HK',
    ])
    await type(input('daily-lang'), 'pt-br')
    await click(picker().querySelector('[data-tag="pt-BR"]'))
    // The language is on the page's list at once and marked as changed; nothing is written before the bar's Save.
    expect(calls()).toEqual([])
    expect(document.querySelector('[data-slot="changed-mark"]')).not.toBeNull()
    await settle(
      () => document.querySelector('button[aria-label="' + d.removeLanguage('pt-BR') + '"]') !== null,
      'the new one',
    )
    // A valid tag that is not among the known ones may be typed, and is offered canonically.
    await type(input('daily-lang'), 'SV-fi')
    expect(picker().querySelector('[data-tag="sv-FI"]')!.textContent).toBe(d.languageTyped('sv-FI'))
    await click(picker().querySelector('[data-tag="sv-FI"]'))
    await settle(
      () => document.querySelector('button[aria-label="' + d.removeLanguage('sv-FI') + '"]') !== null,
      'the typed one',
    )
    // What is no tag is not offered.
    await type(input('daily-lang'), 'zz_q')
    expect(picker().querySelector('[data-slot="language-none"]')!.textContent).toBe(d.languageBad)
    await click(document.querySelector('button[aria-label="' + d.removeLanguage('en-US') + '"]'))
    await settle(
      () => document.querySelector('button[aria-label="' + d.removeLanguage('en-US') + '"]') === null,
      'gone',
    )
    expect(calls()).toEqual([])
    await saveSettings()
    expect(calls()).toEqual([
      { method: 'PUT', url: '/api/admin/daily', body: { languages: ['zh-CN', 'pt-BR', 'sv-FI'] } },
    ])
    expect(m!.requests.some((r) => r.method === 'PUT' && r.url === '/api/admin/settings/daily.languages')).toBe(true)
  })

  it('a language that is taken away and put back is no change; a typed tag that is taken is not offered again', async () => {
    await open()
    await click(document.querySelector('button[aria-label="' + d.removeLanguage('en-US') + '"]'))
    expect(saveBar()).not.toBeNull()
    await type(input('daily-lang'), 'en-US')
    await click(document.querySelector('[data-slot="language-picker"] [data-tag="en-US"]'))
    // Same languages, in another order, is a change; the same order is not.
    expect(document.querySelector('button[aria-label="' + d.removeLanguage('en-US') + '"]')).not.toBeNull()
    expect(saveBar()).toBeNull()
    // Enter takes the first match, and a tag already there is not added twice.
    await type(input('daily-lang'), 'zh-CN')
    expect(document.querySelector('[data-slot="language-picker"] [data-tag="zh-CN"]')).toBeNull()
    expect(calls()).toEqual([])
  })

  it('the pasted lines are saved for the language of the tab, listed as a source, and deleted after a second confirmation', async () => {
    await onSources()
    // No row while a language has no lines.
    expect(document.querySelector('[data-lines]')).toBeNull()
    await addLines()
    await settle(() => document.querySelector('[data-slot="lines-drawer"]') !== null, 'the drawer')
    const tabs = [...document.querySelectorAll('[role="tablist"][aria-label="' + d.linesTitle + '"] [data-lang]')]
    expect(tabs.map((x) => x.getAttribute('data-lang'))).toEqual(['', 'zh-CN', 'en-US'])
    const lines = [...document.querySelectorAll('textarea')].find((t) => t.getAttribute('aria-label') === d.linesText)!
    await click(document.querySelector('[role="tablist"][aria-label="' + d.linesTitle + '"] [data-lang="en-US"]'))
    await type(lines, 'Keep going\tSomeone\nAnother one')
    await click(byText('button', d.linesSave))
    await settle(() => calls().some((c) => c.url === '/api/admin/daily/lines'), 'saved')
    expect(calls().find((c) => c.url === '/api/admin/daily/lines')!.body).toEqual({
      lang: 'en-US',
      text: 'Keep going\tSomeone\nAnother one',
      format: 'lines',
    })
    await settle(() => document.body.textContent!.includes(d.linesOfLang(2)), 'two lines')
    // The language is a row of the list now, with its count.
    await settle(() => document.querySelector('[data-lines="en-US"]') !== null, 'the row')
    expect(document.querySelector('[data-lines="en-US"]')!.textContent).toContain(d.list.linesCount(2))
    // Deleting asks again first.
    await click(byText('button', d.linesDelete))
    expect(calls().some((c) => c.method === 'DELETE')).toBe(false)
    await click(byText('button', d.deleteConfirm))
    await settle(
      () => calls().some((c) => c.method === 'DELETE' && c.url === '/api/admin/daily/lines?lang=en-US'),
      'deleted',
    )
    await settle(() => document.querySelector('[data-lines="en-US"]') === null, 'the row gone')
  })

  it('the lines of a language are edited from their row, and deleted from its menu after the question', async () => {
    await onSources((admin) =>
      admin('PUT', '/api/admin/daily/lines', { lang: 'zh-CN', text: 'a\nb\nc', format: 'lines' }),
    )
    await settle(() => document.querySelector('[data-lines="zh-CN"]') !== null, 'the row')
    const row = () => document.querySelector<HTMLElement>('[data-lines="zh-CN"]')!
    expect(row().textContent).toContain(d.list.linesName('zh-CN'))
    expect(row().textContent).toContain(d.list.types.lines)
    expect(document.querySelector('[data-slot="lines-total"]')!.textContent).toBe(d.linesTotal(3, 5000))
    // Its pencil opens the drawer on that language.
    await click(row().querySelector('button[aria-label="' + d.list.editFor(d.list.linesName('zh-CN')) + '"]'))
    await settle(() => document.querySelector('[data-slot="lines-drawer"]') !== null, 'the drawer')
    expect(document.body.textContent).toContain(d.linesOfLang(3))
    await click(byText('button', d.cancel))
    await settle(() => document.querySelector('[data-slot="lines-drawer"]') === null, 'closed')
    // The menu has the delete, which asks.
    await pickMenu(
      row().querySelector('[aria-label="' + d.list.menuFor(d.list.linesName('zh-CN')) + '"]'),
      d.list.deleteLines,
    )
    await settle(() => document.querySelector('[data-slot="daily-delete"]') !== null, 'the question')
    expect(document.querySelector('[data-slot="daily-delete"]')!.textContent).toContain(d.list.deleteLinesHelp(3))
    expect(calls().some((c) => c.method === 'DELETE')).toBe(false)
    await click(byText('button', d.delete))
    await settle(
      () => calls().some((c) => c.method === 'DELETE' && c.url === '/api/admin/daily/lines?lang=zh-CN'),
      'deleted',
    )
    await settle(() => document.querySelector('[data-lines="zh-CN"]') === null, 'the row gone')
  })

  it('the default can be the lines, or a space, with the warning that everybody sees it', async () => {
    await open()
    const radios = () => [...document.querySelectorAll<HTMLInputElement>('input[name="daily-default"]')]
    await click(radios()[1])
    // The default is a change of the page like the rest: nothing is written before the bar's Save.
    expect(calls()).toEqual([])
    await saveSettings()
    expect(calls()).toEqual([{ method: 'PUT', url: '/api/admin/daily', body: { default: { kind: 'list' } } }])
    await click(radios()[2])
    expect(document.body.textContent).toContain(d.spaceWarning)
    // Without a space and a source it is not sent.
    await pressSave()
    await settle(() => document.body.textContent!.includes(d.defaultSpaceIncomplete), 'asked for more')
    // The question is under the default, and nothing more was written.
    expect(document.querySelector('[data-setting-id="daily:default"]')!.textContent).toContain(d.defaultSpaceIncomplete)
    expect(calls()).toHaveLength(1)
    expect(saveBar()).not.toBeNull()
  })

  it('a default that is not complete is not sent while the rest of the page is, and the question stays under the default', async () => {
    await open()
    await click(document.querySelector('#daily-allow-own, [data-slot="daily-settings-form"] [role="switch"]'))
    await click([...document.querySelectorAll<HTMLInputElement>('input[name="daily-default"]')][3])
    await pressSave()
    await settle(
      () =>
        document.querySelector('[data-setting-id="daily:default"]')?.textContent?.includes(d.defaultApiIncomplete) ===
        true,
      'the question',
    )
    // What was complete went through, and is no longer a change; the default stays one.
    expect(calls()).toEqual([{ method: 'PUT', url: '/api/admin/daily', body: { allow: { own: false } } }])
    await settle(() => saveBar()?.textContent?.includes(tt.settings.unsaved(1)) === true, 'one change left')
    expect(
      document.querySelector('[data-slot="daily-settings-form"] [role="switch"]')!.getAttribute('aria-checked'),
    ).toBe('false')
  })

  it("a refusal of the server is said under the part it is about, in the page's words, and keeps what was typed", async () => {
    await open()
    m!.fx.fail('PUT', '/api/admin/settings/daily.languages', 400, {
      code: 'invalid',
      error: 'bad_language',
      message: 'x',
    })
    await type(input('daily-lang'), 'portug')
    await click(document.querySelector('[data-slot="language-picker"] [data-tag="pt-BR"]'))
    await pressSave()
    await settle(
      () => document.querySelector('[data-setting-id="daily:languages"]')?.querySelector('[role="alert"]') != null,
      'the refusal',
    )
    expect(document.querySelector('button[aria-label="' + d.removeLanguage('pt-BR') + '"]')).not.toBeNull()
    expect(saveBar()).not.toBeNull()
  })

  it('Discard puts the default back to what the server has', async () => {
    await open()
    const radios = () => [...document.querySelectorAll<HTMLInputElement>('input[name="daily-default"]')]
    await click(radios()[1])
    expect(radios()[1].checked).toBe(true)
    await click(saveBar()!.querySelector('[data-slot="save-bar-discard"]'))
    expect(radios()[0].checked).toBe(true)
    expect(saveBar()).toBeNull()
    expect(calls()).toEqual([])
  })

  it('the default can be an interface for each language, with one for the rest', async () => {
    await open((admin) => {
      admin('PUT', '/api/admin/daily/apis/quotes', GOOD)
      admin('PUT', '/api/admin/daily/apis/english', { ...GOOD, id: 'english', name: 'English quotes', lang: 'en-US' })
    })
    await sourceKind()
    // Nothing chosen is not sent.
    await pressSave()
    await settle(() => document.body.textContent!.includes(d.defaultApiIncomplete), 'asked for more')
    expect(calls()).toEqual([])
    await editRow('zh-CN')
    await type(panelSelect('zh-CN'), 'quotes')
    await closePanel()
    await editRow('')
    await type(panelSelect('rest'), 'english')
    await closePanel()
    await pressSave()
    await settle(() => calls().some((c) => c.body?.default?.kind === 'api'), 'saved')
    expect(calls().find((c) => c.body?.default?.kind === 'api')!.body).toEqual({
      default: { kind: 'api', apis: { 'zh-CN': ['quotes'], '': ['english'] } },
    })
    await settle(() => rowOf('zh-CN') !== null, 'still there')
    expect(chipsOf('zh-CN')).toEqual(['语录'])
  })

  it('a language lists several interfaces in order, and a built-in one has its categories', async () => {
    await open((admin) => {
      admin('PUT', '/api/admin/daily/apis/quotes', GOOD)
      admin('PUT', '/api/admin/daily/providers/hitokoto', { enabled: true })
    })
    await sourceKind()
    await editRow('zh-CN')
    await type(panelSelect('zh-CN'), 'quotes')
    await type(panelSelect('zh-CN'), 'hitokoto')
    expect(panelItems()).toEqual(['quotes', 'hitokoto'])
    // Moved up, it goes first.
    await click(panel()!.querySelector('[data-api-item="hitokoto"] [data-action="up"]'))
    expect(panelItems()).toEqual(['hitokoto', 'quotes'])
    // Categories: one dropdown that says All until some are chosen; two are sent in the order they are declared.
    const trigger = () => panel()!.querySelector<HTMLElement>('[data-api-item="hitokoto"] [data-slot="option-multi"]')!
    expect(trigger().textContent).toContain(d.choice.all)
    await click(trigger())
    const item = (v: string) => document.querySelector<HTMLElement>(`[role="menuitemcheckbox"][data-value="${v}"]`)!
    await settle(() => item('i') !== null, 'the types menu')
    expect(item('').getAttribute('aria-checked')).toBe('true')
    await click(item('i'))
    await click(item('d'))
    expect(item('').getAttribute('aria-checked')).toBe('false')
    expect(item('d').getAttribute('aria-checked')).toBe('true')
    await press(document, 'Escape')
    await settle(() => document.querySelector('[role="menuitemcheckbox"]') === null, 'the menu closed')
    await closePanel()
    expect(chipsOf('zh-CN')[0]).toContain('一言')
    await pressSave()
    await settle(() => calls().some((c) => c.body?.default?.kind === 'api'), 'saved')
    expect(calls().find((c) => c.body?.default?.kind === 'api')!.body).toEqual({
      default: {
        kind: 'api',
        apis: { 'zh-CN': ['hitokoto', 'quotes'] },
        options: { hitokoto: { categories: ['d', 'i'] } },
      },
    })
  })

  it('the types dropdown takes the choice back to All', async () => {
    await open((admin) => admin('PUT', '/api/admin/daily/providers/hitokoto', { enabled: true }))
    await sourceKind()
    await editRow('zh-CN')
    await type(panelSelect('zh-CN'), 'hitokoto')
    const trigger = () => panel()!.querySelector<HTMLElement>('[data-slot="option-multi"]')!
    await click(trigger())
    const item = (v: string) => document.querySelector<HTMLElement>(`[role="menuitemcheckbox"][data-value="${v}"]`)!
    await settle(() => item('d') !== null, 'the types menu')
    await click(item('d'))
    expect(trigger().textContent).not.toContain(d.choice.all)
    await click(item(''))
    expect(item('d').getAttribute('aria-checked')).toBe('false')
    expect(item('').getAttribute('aria-checked')).toBe('true')
  })

  it('lines are split into text, author and source for a preview that can be corrected before it is kept', async () => {
    await onSources()
    await addLines()
    await settle(() => document.querySelector('[data-slot="lines-drawer"]') !== null, 'the drawer')
    const lines = [...document.querySelectorAll('textarea')].find((t) => t.getAttribute('aria-label') === d.linesText)!
    // The server splits a line into its text, its author and its source (a dash inside a sentence is not a split).
    m!.fx.reply('POST', '/api/admin/daily/lines/preview', {
      lines: [
        { text: '人到情多情转薄，而今真个不多情。', author: '纳兰性德', source: '山花子' },
        { text: 'I think — therefore I am', author: '' },
      ],
    })
    await type(lines, '人到情多情转薄，而今真个不多情。 —— 纳兰性德《山花子》\nI think — therefore I am')
    await click(byText('button', d.linesPreview))
    await settle(() => document.querySelectorAll('[data-slot="lines-row"]').length === 2, 'two rows')
    const field = (row: number, name: string) =>
      document
        .querySelectorAll('[data-slot="lines-row"]')
        [row].querySelector<HTMLInputElement>(`[data-field="${name}"]`)!
    expect(field(0, 'author').value).toBe('纳兰性德')
    expect(field(0, 'source').value).toBe('山花子')
    // A dash inside a sentence is not a split.
    expect(field(1, 'author').value).toBe('')
    await type(field(1, 'author'), 'Descartes')
    await click(byText('button', d.linesSave))
    await settle(() => calls().some((c) => c.url === '/api/admin/daily/lines' && c.method === 'PUT'), 'saved')
    expect(calls().find((c) => c.url === '/api/admin/daily/lines' && c.method === 'PUT')!.body).toEqual({
      lang: '',
      lines: [
        { text: '人到情多情转薄，而今真个不多情。', author: '纳兰性德', source: '山花子' },
        { text: 'I think — therefore I am', author: 'Descartes' },
      ],
    })
  })

  it('一言 is offered for Chinese and for all the other languages, never for English', async () => {
    await open((admin) => admin('PUT', '/api/admin/daily/providers/hitokoto', { enabled: true }))
    await settle(() => document.querySelectorAll('input[name="daily-default"]').length === 4, 'the default editor')
    await sourceKind()
    const offered = async (l: string) => {
      await editRow(l)
      const out = [...panelSelect(l === '' ? 'rest' : l).querySelectorAll('option')].map((o) => o.value)
      await closePanel()
      return out
    }
    expect(await offered('en-US')).not.toContain('hitokoto')
    expect(await offered('zh-CN')).toContain('hitokoto')
    expect(await offered('')).toContain('hitokoto')
  })

  it('the default can list sources of several kinds for a language, one text at a time', async () => {
    await open((admin) => admin('PUT', '/api/admin/daily/apis/quotes', GOOD))
    await sourceKind()
    await editRow('')
    const add = (l: string) => panelSelect(l)
    await type(add('rest'), 'quotes')
    await type(add('rest'), '@list')
    // The lines can be in the list once.
    expect([...add('rest').querySelectorAll('option')].some((o) => o.value === '@list')).toBe(false)
    expect(panelItems()).toEqual(['quotes', 'list'])
    await click(panel()!.querySelector('[data-source-kind="list"] [data-action="up"]'))
    expect(panelItems()).toEqual(['list', 'quotes'])
    expect(chipsOf('')).toEqual([d.sourceLines, '语录'])
    await closePanel()
    await pressSave()
    await settle(() => calls().some((c) => c.body?.default?.kind === 'sources'), 'saved')
    expect(calls().find((c) => c.body?.default?.kind === 'sources')!.body).toEqual({
      default: { kind: 'sources', sources: { '': [{ kind: 'list' }, { kind: 'api', id: 'quotes' }] } },
    })
  })

  describe('the sources of each language, as summary rows and an edit panel', () => {
    const seed = (admin: Admin) => {
      admin('PUT', '/api/admin/daily/apis/quotes', GOOD)
      admin('PUT', '/api/admin/daily/providers/hitokoto', { enabled: true })
      admin('PUT', '/api/admin/settings/daily.default', {
        value: { kind: 'sources', sources: { 'zh-CN': [{ kind: 'api', id: 'hitokoto' }, { kind: 'list' }] } },
      })
    }

    it('shows one row for each language with its sources as chips in order, and all other languages last', async () => {
      await open(seed)
      expect(rowLangs()).toEqual(['zh-CN', 'en-US', ''])
      expect(chipsOf('zh-CN')).toEqual([d.sourceChip('一言', d.choice.allTypes), d.sourceLines])
      expect(rowOf('zh-CN')!.textContent).toContain('zh-CN')
      // A language with no list of its own says whose it uses.
      expect(rowOf('en-US')!.textContent).toContain(d.sourceUnset)
      expect(chipsOf('en-US')).toEqual([])
      expect(rowOf('')!.textContent).toContain(d.defaultApiRest)
      // Nothing is held in a long wall of checkboxes any more.
      expect(document.querySelectorAll('[data-slot="default-apis"] input[type="checkbox"]')).toHaveLength(0)
      expect(panel()).toBeNull()
    })

    it('notes under a language whose list has only sources without that language, and never blocks', async () => {
      await open((admin) => {
        seed(admin)
        admin('PUT', '/api/admin/settings/daily.default', {
          value: {
            kind: 'sources',
            sources: {
              'zh-CN': [{ kind: 'api', id: 'hitokoto' }],
              'en-US': [{ kind: 'api', id: 'hitokoto' }],
              '': [{ kind: 'api', id: 'hitokoto' }],
            },
          },
        })
      })
      await editRow('en-US')
      expect(panel()!.querySelector('[data-slot="source-other-language"]')!.textContent).toBe(
        d.sourceOtherLanguage('一言', 1),
      )
      await closePanel()
      await editRow('')
      expect(panel()!.querySelector('[data-slot="source-other-language"]')!.textContent).toBe(
        d.sourceOtherLanguages('一言', 1),
      )
      await closePanel()
      await editRow('zh-CN')
      expect(panel()!.querySelector('[data-slot="source-other-language"]')).toBeNull()
    })

    it("opens the panel with Edit, and the panel changes the row and the page's unsaved bar", async () => {
      await open(seed)
      expect(saveBar()).toBeNull()
      await editRow('zh-CN')
      expect(panelItems()).toEqual(['hitokoto', 'list'])
      await click(panel()!.querySelector('[data-source-kind="list"] [data-action="up"]'))
      expect(chipsOf('zh-CN')).toEqual([d.sourceLines, d.sourceChip('一言', d.choice.allTypes)])
      await settle(() => saveBar()?.textContent?.includes(tt.settings.unsaved(1)) === true, 'one change')
      // Added, then removed again: back to what the server has, so no change is left.
      await type(panelSelect('zh-CN'), 'quotes')
      expect(chipsOf('zh-CN')).toHaveLength(3)
      await click(panel()!.querySelector('[data-api-item="quotes"] [data-action="remove"]'))
      expect(chipsOf('zh-CN')).toHaveLength(2)
      // Closing the panel keeps the edit pending in the page's bar.
      await closePanel()
      expect(saveBar()?.textContent).toContain(tt.settings.unsaved(1))
      expect(calls()).toEqual([])
      await pressSave()
      await settle(() => calls().length > 0, 'saved')
      expect(calls()[0]).toEqual({
        method: 'PUT',
        url: '/api/admin/daily',
        body: {
          default: { kind: 'sources', sources: { 'zh-CN': [{ kind: 'list' }, { kind: 'api', id: 'hitokoto' }] } },
        },
      })
    })

    it('the types are one multi-select that defaults to All and saves the same payload as before', async () => {
      await open(seed)
      await editRow('zh-CN')
      const trigger = panel()!.querySelector<HTMLElement>('[data-api-item="hitokoto"] [data-slot="option-multi"]')!
      expect(panel()!.querySelectorAll('input[type="checkbox"]')).toHaveLength(0)
      expect(trigger.textContent).toContain(d.choice.all)
      await click(trigger)
      const item = (v: string) => document.querySelector<HTMLElement>(`[role="menuitemcheckbox"][data-value="${v}"]`)!
      await settle(() => item('a') !== null, 'the menu')
      // All the values of the option are in the one menu.
      expect(document.querySelectorAll('[role="menuitemcheckbox"]').length).toBeGreaterThan(5)
      await click(item('d'))
      await click(item('a'))
      expect(chipsOf('zh-CN')[0]).not.toContain(d.choice.allTypes)
      await pressSave()
      await settle(() => calls().length > 0, 'saved')
      const sent = calls()[0].body as { default: { sources: Record<string, unknown[]> } }
      expect(sent).toEqual({
        default: {
          kind: 'sources',
          sources: {
            'zh-CN': [{ kind: 'api', id: 'hitokoto', options: { categories: ['a', 'd'] } }, { kind: 'list' }],
          },
        },
      })
    })

    it('ticking every type is the same as All: no categories are sent', async () => {
      await open(seed)
      await editRow('zh-CN')
      // A change to send along: the lines go first.
      await click(panel()!.querySelector('[data-source-kind="list"] [data-action="up"]'))
      const trigger = panel()!.querySelector<HTMLElement>('[data-api-item="hitokoto"] [data-slot="option-multi"]')!
      await click(trigger)
      await settle(() => document.querySelector('[role="menuitemcheckbox"][data-value="a"]') !== null, 'the menu')
      const values = [...document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')]
        .map((e) => e.getAttribute('data-value')!)
        .filter((v) => v !== '')
      for (const v of values) await click(document.querySelector(`[role="menuitemcheckbox"][data-value="${v}"]`))
      expect(document.querySelector('[role="menuitemcheckbox"][data-value=""]')!.getAttribute('aria-checked')).toBe(
        'true',
      )
      await press(document, 'Escape')
      await settle(() => document.querySelector('[role="menuitemcheckbox"]') === null, 'the menu closed')
      await closePanel()
      await pressSave()
      await settle(() => calls().length > 0, 'saved')
      expect(calls()[0].body).toEqual({
        default: { kind: 'sources', sources: { 'zh-CN': [{ kind: 'list' }, { kind: 'api', id: 'hitokoto' }] } },
      })
    })

    it('going back to All takes the interface out of the options instead of sending an empty entry', async () => {
      await open(seed)
      await editRow('zh-CN')
      // A change to send along: the lines go first.
      await click(panel()!.querySelector('[data-source-kind="list"] [data-action="up"]'))
      const trigger = panel()!.querySelector<HTMLElement>('[data-api-item="hitokoto"] [data-slot="option-multi"]')!
      await click(trigger)
      const item = (v: string) => document.querySelector<HTMLElement>(`[role="menuitemcheckbox"][data-value="${v}"]`)!
      await settle(() => item('d') !== null, 'the menu')
      await click(item('d'))
      await click(item(''))
      expect(item('').getAttribute('aria-checked')).toBe('true')
      await press(document, 'Escape')
      await settle(() => document.querySelector('[role="menuitemcheckbox"]') === null, 'the menu closed')
      await closePanel()
      await pressSave()
      await settle(() => calls().length > 0, 'saved')
      const body = calls()[0].body as { default: { sources: Record<string, unknown[]> } }
      expect(body).toEqual({
        default: { kind: 'sources', sources: { 'zh-CN': [{ kind: 'list' }, { kind: 'api', id: 'hitokoto' }] } },
      })
      expect(JSON.stringify(body)).not.toContain('options')
    })

    it('the chips are an ordered list', async () => {
      await open(seed)
      expect(rowOf('zh-CN')!.querySelector('ol[data-slot="source-chips"]')).not.toBeNull()
    })

    it('adds a language of its own through the picker, and removing its list puts it back to unset', async () => {
      await open(seed)
      await click(byText('button', d.sourceAddLanguage))
      await settle(() => document.querySelector('[data-slot="language-picker"] [data-tag="pt-BR"]') !== null, 'picker')
      await click(document.querySelector('[data-slot="source-add-language"] [data-tag="pt-BR"]'))
      // The new language is a row (before "all other languages") and its panel opens.
      await settle(() => panel() !== null, 'the panel')
      expect(rowLangs()).toEqual(['zh-CN', 'en-US', 'pt-BR', ''])
      await type(panelSelect('pt-BR'), 'quotes')
      expect(chipsOf('pt-BR')).toEqual(['语录'])
      await click(panel()!.querySelector('[data-action="clear-language"]'))
      expect(chipsOf('pt-BR')).toEqual([])
      expect(rowOf('pt-BR')!.textContent).toContain(d.sourceUnset)
      await closePanel()
      // An own list that was set before can be taken away as well.
      await editRow('zh-CN')
      await click(panel()!.querySelector('[data-action="clear-language"]'))
      await closePanel()
      expect(rowOf('zh-CN')!.textContent).toContain(d.sourceUnset)
      await settle(() => saveBar() !== null, 'the bar')
    })
  })

  it('the format select of the lines drawer is one control: its border, text and chevron share one box', async () => {
    await onSources()
    await addLines()
    await settle(() => document.querySelector('[data-slot="lines-drawer"]') !== null, 'the drawer')
    const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${d.linesFormat}"]`)!
    const box = select.parentElement!
    // The width is the box's, so the chevron sits inside the border; the select fills the box.
    expect(box.classList.contains('w-64')).toBe(true)
    expect(select.classList.contains('w-64')).toBe(false)
    expect(select.classList.contains('w-full')).toBe(true)
    expect(box.querySelector('svg')).not.toBeNull()
    // The long label is not cut by a fixed width that the border does not share.
    expect(box.classList.contains('shrink-0')).toBe(false)
  })

  describe('the words of the daily text pages', () => {
    it('keep the help and the failure of each page in its own block, and the zh-CN daily block is formal', () => {
      for (const a of [adminZhCN, adminEn]) {
        for (const text of [a.spaces.help, a.spaces.loadFailed, a.spaces.failed])
          expect(text).not.toMatch(/每日文案|daily text/i)
      }
      expect(adminZhCN.spaces.help).toBe('服务器上的每一个空间。管理员可以打开任何空间，但不算它的成员。')
      expect(adminEn.spaces.loadFailed).toBe('Could not load the spaces')
      const flat = (o: unknown): string[] =>
        typeof o === 'string'
          ? [o]
          : typeof o === 'function'
            ? [(o as (...a: unknown[]) => string)('x', 'y', 1, 2)].filter((x) => typeof x === 'string')
            : o && typeof o === 'object'
              ? Object.values(o).flatMap(flat)
              : []
      for (const text of flat(adminZhCN.daily)) expect(text).not.toMatch(/去掉|试一下|对方|你|吧/)
    })

    it("the all-spaces panel shows its own help and load error, never the daily text's", async () => {
      m = await mount(routes, { entries: ['/admin/spaces'], signIn: true, fixtures: { mode: 'accounts' } })
      await settle(() => document.querySelector('[aria-label="' + tc.help.label + '"]') !== null, 'the help button')
      await click(document.querySelector('[aria-label="' + tc.help.label + '"]'))
      await settle(() => document.body.textContent!.includes(ta.spaces.help), 'the help')
      expect(document.body.textContent).not.toContain(d.help)
      await m.unmount()
      m = await mount(routes, {
        entries: (fx) => {
          fx.fail('GET', '/api/admin/spaces', 500, { code: 'internal', message: 'x' })
          return ['/admin/spaces']
        },
        signIn: true,
        fixtures: { mode: 'accounts' },
      })
      await settle(() => document.body.textContent!.includes(ta.spaces.loadFailed), 'the load error')
      expect(document.body.textContent).not.toContain(d.loadFailed)
    })

    it('the daily page shows its own help', async () => {
      await open()
      await click(document.querySelector('[aria-label="' + tc.help.label + '"]'))
      await settle(() => document.body.textContent!.includes(d.help), 'the help')
      expect(d.help).toContain('每日文案')
    })
  })

  describe('the built-in interfaces', () => {
    it('are listed with switches, off until switched on, and nothing is edited in them', async () => {
      await onSources()
      const rows = [...document.querySelectorAll<HTMLElement>('[data-slot="daily-sources"] [data-provider]')]
      expect(rows.map((r) => r.getAttribute('data-provider'))).toEqual([
        'hitokoto',
        'zenquotes',
        'favqs',
        'animechan',
        'dummyjson',
        'jinrishici',
        'shanbay',
        'iciba',
      ])
      expect(rows[0].textContent).toContain('一言')
      expect(rows[0].textContent).toContain('zh-CN, zh-TW')
      expect(rows[0].textContent).toContain(d.list.types.builtin)
      expect(rows[0].textContent).toContain(d.enabledOff)
      expect(rows[0].querySelector('a')!.getAttribute('href')).toBe('https://hitokoto.cn')
      const sw = (id: string) => document.querySelector<HTMLElement>(`[data-provider="${id}"] [role="switch"]`)!
      expect(sw('hitokoto').getAttribute('aria-checked')).toBe('false')
      expect(document.querySelectorAll('[data-api]')).toHaveLength(0)
      expect(byText('button', d.list.add)).not.toBeNull()
      expect(document.body.textContent).not.toContain('usePreset')
      expect(calls()).toEqual([])
      await click(sw('hitokoto'))
      await settle(() => sw('hitokoto').getAttribute('aria-checked') === 'true', 'on')
      expect(calls()).toEqual([{ method: 'PUT', url: '/api/admin/daily/providers/hitokoto', body: { enabled: true } }])
      // A switch acts at once, and says so; the row says it is on.
      await settle(() => document.body.textContent!.includes(d.list.switchedOn('一言')), 'the toast')
      expect(document.querySelector('[data-provider="hitokoto"]')!.textContent).toContain(d.enabledOn)
      // It is an interface among the others for the default, and not one to edit.
      expect(document.querySelectorAll('[data-api]')).toHaveLength(0)
      expect(
        document.querySelector('[data-provider="hitokoto"] [aria-label="' + d.list.menuFor('一言') + '"]'),
      ).toBeNull()
      await click(sw('hitokoto'))
      await settle(() => sw('hitokoto').getAttribute('aria-checked') === 'false', 'off')
      expect(calls().at(-1)!.body).toEqual({ enabled: false })
    })

    it('a refusal of a switch stays above the list, and the switch is what the server has', async () => {
      await onSources()
      m!.fx.fail('PUT', '/api/admin/daily/providers/hitokoto', 500, { code: 'internal', message: 'no' })
      await click(document.querySelector('[data-provider="hitokoto"] [role="switch"]'))
      await settle(() => document.querySelector('[data-slot="daily-sources"] [role="alert"]') !== null, 'the refusal')
      expect(document.querySelector('[data-provider="hitokoto"] [role="switch"]')!.getAttribute('aria-checked')).toBe(
        'false',
      )
    })

    it('can be filtered by type and by status, and searched', async () => {
      await onSources((admin) => {
        admin('PUT', '/api/admin/daily/providers/hitokoto', { enabled: true })
        admin('PUT', '/api/admin/daily/apis/quotes', GOOD)
      })
      await settle(() => api('quotes') !== null, 'the interface')
      const shown = () =>
        [...document.querySelectorAll('[data-slot="daily-sources"] [data-row]')].map((r) => r.getAttribute('data-row'))
      expect(shown()).toHaveLength(9)
      await chooseChip('type', d.list.types.api)
      expect(shown()).toEqual(['quotes'])
      await chooseChip('type', d.list.typeAll)
      await chooseChip('state', d.list.statusOn)
      expect(shown()).toEqual(['hitokoto', 'quotes'])
      await chooseChip('state', d.list.statusOff)
      expect(shown()).toHaveLength(7)
      await chooseChip('state', d.list.statusAll)
      await type(document.querySelector<HTMLInputElement>('input[type="search"]')!, 'zenq')
      expect(shown()).toEqual(['zenquotes'])
      await type(document.querySelector<HTMLInputElement>('input[type="search"]')!, 'nothing like it')
      expect(document.querySelector('[data-slot="daily-sources"]')!.textContent).toContain(d.list.noMatch)
    })

    it('says in one line that spaces cannot choose the interfaces while that is off, with a way to the setting', async () => {
      await onSources((admin) => admin('PUT', '/api/admin/settings/daily.api', { value: false }))
      await settle(() => document.querySelector('[data-slot="daily-api-locked"]') !== null, 'the note')
      const note = document.querySelector('[data-slot="daily-api-locked"]')!
      expect(note.textContent).toContain(d.list.apiLocked)
      expect(note.querySelector('a')!.getAttribute('href')).toBe('/admin/daily/settings')
      // Nothing that is listed is hidden by it.
      expect(document.querySelectorAll('[data-provider]')).toHaveLength(8)
    })
  })

  describe('an interface', () => {
    it('makes any number of them, edits and deletes', async () => {
      await onSources((admin) => admin('PUT', '/api/admin/daily/apis/quotes', GOOD))
      await settle(() => api('quotes') !== null, 'the interface')
      await addApi()
      await type(input('api-id'), 'second')
      await type(input('api-name'), '第二个')
      await type(input('api-url'), 'https://example.net/x')
      await type(input('api-text'), '[0].q')
      await click(formSave())
      await settle(() => api('second') !== null, 'the second')
      expect(calls().at(-1)!.body).toMatchObject({
        id: 'second',
        name: '第二个',
        url: 'https://example.net/x',
        text: '[0].q',
        refresh: 'daily',
        enabled: true,
      })
      // There is no list of hosts to keep.
      expect(document.querySelector('textarea[aria-label]')?.getAttribute('aria-label')).not.toBe('hosts')
      // Edit one.
      await click(api('quotes')!.querySelector('button'))
      await settle(() => input('api-name') !== null && input('api-name').value === '语录', 'opened')
      await type(input('api-name'), '语录二')
      await click(formSave())
      await settle(() => api('quotes')?.textContent?.includes('语录二') === true, 'renamed')
      // And delete it, after the question.
      await click(api('quotes')!.querySelector('button'))
      await settle(() => byText('button', d.delete) !== null, 'delete')
      await click(byText('button', d.delete))
      await click(byText('button', d.deleteConfirm))
      await settle(() => api('quotes') === null, 'deleted')
      expect(calls().at(-1)).toMatchObject({ method: 'DELETE', url: '/api/admin/daily/apis/quotes' })
    })

    it('has a switch in its row that saves it as it is (a stored header keeps its value), and a menu to switch it and to delete it, which asks first', async () => {
      await onSources((admin) =>
        admin('PUT', '/api/admin/daily/apis/quotes', { ...GOOD, headers: [{ name: 'X-Api-Key', value: 'old' }] }),
      )
      await settle(() => api('quotes') !== null, 'the interface')
      const sw = () => api('quotes')!.querySelector<HTMLElement>('[role="switch"]')!
      expect(sw().getAttribute('aria-checked')).toBe('true')
      expect(api('quotes')!.textContent).toContain(d.enabledOn)
      await click(sw())
      await settle(() => sw().getAttribute('aria-checked') === 'false', 'off')
      const put = calls().find((c) => c.url === '/api/admin/daily/apis/quotes')!
      expect(put.body).toMatchObject({ id: 'quotes', enabled: false, headers: [{ name: 'X-Api-Key' }] })
      expect(JSON.stringify(put.body.headers)).not.toContain('old')
      expect(api('quotes')!.textContent).toContain(d.enabledOff)
      // The menu says what it does now.
      await pickMenu(rowMenu('quotes', '语录'), d.list.switchOn)
      await settle(() => sw().getAttribute('aria-checked') === 'true', 'on again')
      // Delete asks first, and only then removes.
      await pickMenu(rowMenu('quotes', '语录'), d.delete)
      await settle(() => document.querySelector('[data-slot="daily-delete"]') !== null, 'the question')
      expect(calls().some((c) => c.method === 'DELETE')).toBe(false)
      await click(byText('button', d.cancel))
      await settle(() => document.querySelector('[data-slot="daily-delete"]') === null, 'closed')
      expect(api('quotes')).not.toBeNull()
      await pickMenu(rowMenu('quotes', '语录'), d.delete)
      await settle(() => document.querySelector('[data-slot="daily-delete"]') !== null, 'the question again')
      await click(byText('button', d.delete))
      await settle(() => api('quotes') === null, 'deleted')
      expect(calls().at(-1)).toMatchObject({ method: 'DELETE', url: '/api/admin/daily/apis/quotes' })
    })

    it('shows a header\'s value never: "saved · change", and an untouched one keeps its value', async () => {
      await onSources((admin) =>
        admin('PUT', '/api/admin/daily/apis/quotes', {
          ...GOOD,
          headers: [{ name: 'X-Api-Key', value: 'secret-value-123' }],
        }),
      )
      await settle(() => api('quotes') !== null, 'the interface')
      await click(api('quotes')!.querySelector('button'))
      await settle(() => document.querySelector('[data-slot="api-header"]') !== null, 'the header')
      const row = document.querySelector<HTMLElement>('[data-slot="api-header"]')!
      expect(row.textContent).toContain(d.headerSet)
      expect(row.textContent).toContain(d.headerChange)
      expect(document.body.innerHTML).not.toContain('secret-value-123')
      expect(row.querySelector('input[type="password"]')).toBeNull()
      expect(row.querySelector<HTMLInputElement>('input')!.value).toBe('X-Api-Key')
      await click(formSave())
      await settle(() => calls().some((c) => c.url === '/api/admin/daily/apis/quotes'), 'saved')
      // Only the name travels: the server keeps what it has.
      expect(calls().find((c) => c.url === '/api/admin/daily/apis/quotes')!.body.headers).toEqual([
        { name: 'X-Api-Key' },
      ])
    })

    it('changing a header is typing a new value, which is sent; a new header has a value box', async () => {
      await onSources((admin) =>
        admin('PUT', '/api/admin/daily/apis/quotes', { ...GOOD, headers: [{ name: 'X-Api-Key', value: 'old' }] }),
      )
      await settle(() => api('quotes') !== null, 'the interface')
      await click(api('quotes')!.querySelector('button'))
      await settle(() => byText('button', d.headerChange) !== null, 'change')
      await click(byText('button', d.headerChange))
      const value = document.querySelector<HTMLInputElement>('input[aria-label="' + d.headerValue + '"]')!
      expect(value.type).toBe('password')
      await type(value, 'new-one')
      await click(byText('button', d.headerAdd))
      const boxes = document.querySelectorAll<HTMLInputElement>('[data-slot="api-header"]')
      expect(boxes).toHaveLength(2)
      await click(formSave())
      await settle(() => calls().some((c) => c.url === '/api/admin/daily/apis/quotes'), 'saved')
      // The second row has no name: it is left out.
      expect(calls().find((c) => c.url === '/api/admin/daily/apis/quotes')!.body.headers).toEqual([
        { name: 'X-Api-Key', value: 'new-one' },
      ])
    })

    it('pressing Change and saving without typing keeps the stored value: only the name is sent', async () => {
      await onSources((admin) =>
        admin('PUT', '/api/admin/daily/apis/quotes', { ...GOOD, headers: [{ name: 'X-Api-Key', value: 'old' }] }),
      )
      await settle(() => api('quotes') !== null, 'the interface')
      await click(api('quotes')!.querySelector('button'))
      await settle(() => byText('button', d.headerChange) !== null, 'change')
      await click(byText('button', d.headerChange))
      expect(document.querySelector<HTMLInputElement>('input[aria-label="' + d.headerValue + '"]')!.placeholder).toBe(
        d.headerKeep,
      )
      await click(formSave())
      await settle(() => calls().some((c) => c.url === '/api/admin/daily/apis/quotes'), 'saved')
      expect(calls().find((c) => c.url === '/api/admin/daily/apis/quotes')!.body.headers).toEqual([
        { name: 'X-Api-Key' },
      ])
    })

    it('another address than the saved one means the saved header values are not kept: they are typed again', async () => {
      await onSources((admin) =>
        admin('PUT', '/api/admin/daily/apis/quotes', { ...GOOD, headers: [{ name: 'X-Api-Key', value: 'old' }] }),
      )
      await settle(() => api('quotes') !== null, 'the interface')
      await click(api('quotes')!.querySelector('button'))
      await settle(() => byText('button', d.headerChange) !== null, 'change')
      // The same host, another path: still another address.
      await type(input('api-url'), 'https://example.org/other?l={lang}')
      const row = document.querySelector<HTMLElement>('[data-slot="api-header"]')!
      expect(row.textContent).not.toContain(d.headerSet)
      expect(byText('button', d.headerChange)).toBeNull()
      const value = row.querySelector<HTMLInputElement>('input[type="password"]')!
      expect(value.placeholder).toBe(d.headerValue)
      expect(document.querySelector('[data-slot="header-again"]')?.textContent).toBe(d.headerAgain)
      // Nothing is sent without a value.
      await click(formSave())
      expect(document.querySelector('[data-slot="api-form"]')!.textContent).toContain(d.headerNeedsValue('X-Api-Key'))
      expect(calls().filter((c) => c.url === '/api/admin/daily/apis/quotes')).toHaveLength(0)
      await type(value, 'fresh')
      await click(formSave())
      await settle(() => calls().filter((c) => c.url === '/api/admin/daily/apis/quotes').length === 1, 'saved')
      expect(calls().filter((c) => c.url === '/api/admin/daily/apis/quotes')[0].body.headers).toEqual([
        { name: 'X-Api-Key', value: 'fresh' },
      ])
    })

    it('an address put back as saved gets the saved value back', async () => {
      await onSources((admin) =>
        admin('PUT', '/api/admin/daily/apis/quotes', { ...GOOD, headers: [{ name: 'X-Api-Key', value: 'old' }] }),
      )
      await settle(() => api('quotes') !== null, 'the interface')
      await click(api('quotes')!.querySelector('button'))
      await settle(() => input('api-url') !== null, 'form')
      await type(input('api-url'), 'https://example.org/other')
      await type(input('api-url'), GOOD.url)
      expect(document.querySelector('[data-slot="api-header"]')!.textContent).toContain(d.headerSet)
      expect(document.querySelector('[data-slot="header-again"]')).toBeNull()
    })

    it("the link template says that request headers cannot be used in it, and a refusal by code is shown in the page's language", async () => {
      await onSources()
      // The server refuses a link that uses a header, by code.
      m!.fx.reply(
        'PUT',
        '/api/admin/daily/apis/quotes',
        { error: 'link_uses_header', message: 'x', field: 'link' },
        { status: 400 },
      )
      await addApi()
      await settle(() => input('api-link') !== null, 'form')
      expect(input('api-link').parentElement!.textContent).toContain(d.fieldLinkNoHeaders)
      await type(input('api-id'), 'quotes')
      await type(input('api-name'), 'Quotes')
      await type(input('api-url'), 'https://example.org/q')
      await type(input('api-text'), 'hitokoto')
      await type(input('api-link'), 'https://example.org/{header.X-Api-Key}')
      await click(formSave())
      await settle(() => document.body.textContent!.includes(d.linkUsesHeader), 'the refusal')
    })

    it("needs no list of hosts: a trial of another address is just made, and a refusal by code is said in the page's language", async () => {
      await onSources((admin) => admin('PUT', '/api/admin/daily/apis/quotes', GOOD))
      await settle(() => api('quotes') !== null, 'the interface')
      await click(api('quotes')!.querySelector('button'))
      await settle(() => input('api-url') !== null, 'form')
      m!.fx.reply('POST', '/api/admin/daily/try', { ok: true, status: 200, url: 'https://new.example.net/q' })
      await type(input('api-url'), 'https://new.example.net/q')
      expect(document.querySelector('[data-slot="try-host"]')).toBeNull()
      expect(document.body.textContent).not.toContain('允许列表')
      await click(byText('button', d.tryButton))
      await settle(() => document.querySelector('[data-slot="try-result"]') !== null, 'the result')
      expect(document.querySelector('[data-slot="try-result"]')!.textContent).toContain(d.tryOk(200))
      expect(calls().some((c) => c.url === '/api/admin/daily' && c.body?.hosts)).toBe(false)
    })

    it('the language is picked from the known ones (or typed), and a language mapping turns tags into codes', async () => {
      await onSources((admin) => admin('PUT', '/api/admin/daily/apis/quotes', { ...GOOD, langMap: { 'zh-CN': 'zh' } }))
      await settle(() => api('quotes') !== null, 'the interface')
      await click(api('quotes')!.querySelector('button'))
      await settle(() => input('api-url') !== null, 'form')
      const form = () => document.querySelector<HTMLElement>('[data-slot="api-form"]')!
      expect(form().querySelector('[data-slot="api-lang-value"]')!.textContent).toBe('zh-CN')
      await type(input('api-lang'), 'japan')
      await click(form().querySelector('[data-slot="language-picker"] [data-tag="ja-JP"]'))
      expect(form().querySelector('[data-slot="api-lang-value"]')!.textContent).toBe('ja-JP')
      // The mapping, as rows; one is there already, and a row with nothing in it is left out.
      const rows = () => [...form().querySelectorAll<HTMLElement>('[data-slot="api-langmap-row"]')]
      expect(rows()).toHaveLength(1)
      expect(rows()[0].querySelectorAll('input')[0].value).toBe('zh-CN')
      expect(rows()[0].querySelectorAll('input')[1].value).toBe('zh')
      await click(byText('button', d.langMapAdd))
      await type(rows()[1].querySelectorAll('input')[0], 'ZH-hant')
      await type(rows()[1].querySelectorAll('input')[1], 'zh_tw')
      await click(byText('button', d.langMapAdd))
      await click(formSave())
      await settle(() => calls().some((c) => c.url === '/api/admin/daily/apis/quotes'), 'saved')
      expect(calls().find((c) => c.url === '/api/admin/daily/apis/quotes')!.body).toMatchObject({
        lang: 'ja-JP',
        langMap: { 'zh-CN': 'zh', 'zh-TW': 'zh_tw' },
      })
      // A language that is not a tag is refused by code, in the page's words.
      m!.fx.reply(
        'PUT',
        '/api/admin/daily/apis/quotes',
        { error: 'bad_language', message: 'x', field: 'langMap' },
        { status: 400 },
      )
      await click(api('quotes')!.querySelector('button'))
      await settle(() => rows().length > 0, 'form again')
      await type(rows()[0].querySelectorAll('input')[0], 'chinese')
      await click(formSave())
      await settle(() => form().textContent!.includes(d.badLanguage), 'the refusal')
    })

    it('"Try it" shows the raw answer and the fields the paths found, for the form as it is', async () => {
      await onSources((admin) => admin('PUT', '/api/admin/daily/apis/quotes', GOOD))
      await click(
        await (async () => {
          await settle(() => api('quotes') !== null, 'the interface')
          return api('quotes')!.querySelector('button')
        })(),
      )
      await settle(() => byText('button', d.tryButton) !== null, 'try')
      // What the interface answered, and the fields the paths found in it.
      m!.fx.reply('POST', '/api/admin/daily/try', {
        ok: true,
        status: 200,
        url: GOOD.url,
        raw: '{"hitokoto":"山色空蒙雨亦奇","from":"饮湖上初晴后雨","from_who":"苏轼"}',
        quote: { text: '山色空蒙雨亦奇', source: '饮湖上初晴后雨', author: '苏轼' },
      })
      await click(byText('button', d.tryButton))
      await settle(() => document.querySelector('[data-slot="try-result"]') !== null, 'the result')
      const r = document.querySelector<HTMLElement>('[data-slot="try-result"]')!
      expect(r.textContent).toContain(d.tryOk(200))
      expect(r.querySelector('pre')!.textContent).toContain('山色空蒙雨亦奇')
      expect(r.textContent).toContain('饮湖上初晴后雨')
      expect(r.textContent).toContain('苏轼')
      const sent = calls().find((c) => c.url === '/api/admin/daily/try')!.body
      expect(sent).toMatchObject({ lang: 'zh-CN', api: { id: 'quotes', url: GOOD.url, text: 'hitokoto' } })
      expect(sent.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    })

    it('a text path that finds nothing is said; the others are still shown', async () => {
      await onSources((admin) => admin('PUT', '/api/admin/daily/apis/quotes', GOOD))
      await settle(() => api('quotes') !== null, 'the interface')
      await click(api('quotes')!.querySelector('button'))
      await settle(() => input('api-text') !== null, 'form')
      await type(input('api-text'), 'missing')
      // The path finds nothing in the answer: the server says which one, and shows the others.
      m!.fx.reply('POST', '/api/admin/daily/try', {
        ok: false,
        status: 200,
        url: GOOD.url,
        raw: '{"hitokoto":"x"}',
        quote: { source: '饮湖上初晴后雨', author: '苏轼' },
        pathErrors: [{ field: 'text', code: 'path_error', message: 'no value' }],
      })
      await click(byText('button', d.tryButton))
      await settle(() => document.querySelector('[data-slot="try-result"]') !== null, 'the result')
      const r = document.querySelector<HTMLElement>('[data-slot="try-result"]')!
      expect(r.textContent).toContain(d.pathError(d.fieldText))
      expect(r.textContent).not.toContain(d.tryOk(200))
    })

    it('a source or author with no value (a null) is no error: the text and the rest are shown', async () => {
      await onSources((admin) => admin('PUT', '/api/admin/daily/apis/quotes', GOOD))
      await settle(() => api('quotes') !== null, 'the interface')
      await click(api('quotes')!.querySelector('button'))
      await settle(() => input('api-author') !== null, 'form')
      await type(input('api-author'), 'null')
      m!.fx.reply('POST', '/api/admin/daily/try', {
        ok: true,
        status: 200,
        url: GOOD.url,
        raw: '{"hitokoto":"山色空蒙雨亦奇","from":null}',
        quote: { text: '山色空蒙雨亦奇' },
      })
      await click(byText('button', d.tryButton))
      await settle(() => document.querySelector('[data-slot="try-result"]') !== null, 'the result')
      const r = document.querySelector<HTMLElement>('[data-slot="try-result"]')!
      expect(r.textContent).toContain(d.tryOk(200))
      expect(r.textContent).toContain('山色空蒙雨亦奇')
      expect(r.textContent).not.toContain(d.pathError(d.fieldAuthor))
      expect(r.querySelector('.text-destructive')).toBeNull()
    })

    it('marks what is required with a star and aria-required, and what is optional in words', async () => {
      await onSources((admin) => admin('PUT', '/api/admin/daily/apis/quotes', GOOD))
      await settle(() => api('quotes') !== null, 'the interface')
      await click(api('quotes')!.querySelector('button'))
      await settle(() => input('api-text') !== null, 'form')
      const label = (id: string) => document.querySelector<HTMLElement>(`label[for="${id}"]`)!
      for (const id of ['api-id', 'api-name', 'api-url', 'api-text']) {
        expect(label(id).querySelector('[data-slot="required-mark"]')?.textContent).toBe('*')
        expect(label(id).querySelector('[data-slot="optional-mark"]')).toBeNull()
        expect(input(id).getAttribute('aria-required')).toBe('true')
      }
      for (const id of ['api-source', 'api-author', 'api-link']) {
        expect(label(id).querySelector('[data-slot="optional-mark"]')?.textContent).toBe(t.common.optionalMark)
        expect(label(id).querySelector('[data-slot="required-mark"]')).toBeNull()
        expect(input(id).getAttribute('aria-required')).toBeNull()
      }
      expect(document.querySelector('[data-slot="api-form"] legend [data-slot="optional-mark"]')).not.toBeNull()
    })

    it('nothing on the page can be wider than a phone: long text wraps and the raw answer scrolls inside itself', async () => {
      const long = 'https://example.org/' + 'a'.repeat(300)
      await onSources((admin) => admin('PUT', '/api/admin/daily/apis/quotes', { ...GOOD, url: long }))
      await settle(() => api('quotes') !== null, 'the interface')
      await click(api('quotes')!.querySelector('button'))
      await settle(() => byText('button', d.tryButton) !== null, 'try')
      m!.fx.reply('POST', '/api/admin/daily/try', {
        ok: true,
        status: 200,
        url: long,
        raw: '{"hitokoto":"山色空蒙雨亦奇"}',
        quote: { text: '山色空蒙雨亦奇' },
      })
      await click(byText('button', d.tryButton))
      await settle(() => document.querySelector('[data-slot="try-result"]') !== null, 'the result')
      const page = document.querySelector<HTMLElement>('[data-slot="admin-daily-sources"]')!
      expect(page.className).toContain('min-w-0')
      const has = (el: Element | null, ...c: string[]) => c.every((x) => el?.classList.contains(x))
      // The address the trial used, and the raw answer.
      expect(has(document.querySelector('[data-slot="try-result"] p.font-mono'), 'break-all')).toBe(true)
      expect(
        has(document.querySelector('[data-slot="try-result"] pre'), 'max-w-full', 'overflow-auto', 'whitespace-pre'),
      ).toBe(true)
      // The inputs fill their column and may shrink; the editor's grids have a column that may shrink.
      for (const id of ['api-id', 'api-name', 'api-url', 'api-text', 'api-source', 'api-author', 'api-link'])
        expect(has(input(id), 'w-full', 'min-w-0')).toBe(true)
      expect(has(document.querySelector('[data-slot="api-form"]'), 'min-w-0')).toBe(true)
      expect(has(document.querySelector('[data-slot="api-form-body"]'), 'grid-cols-1', 'min-w-0')).toBe(true)
      expect(has(document.querySelector('[data-slot="api-try"]'), 'grid-cols-1', 'min-w-0')).toBe(true)
      // Help texts wrap.
      const helps = [
        ...document.querySelectorAll('[data-slot="api-form"] p.text-xs.text-muted-foreground:not(.font-mono)'),
      ]
      expect(helps.length).toBeGreaterThan(2)
      for (const h of helps) expect(h.classList.contains('break-words')).toBe(true)
      // The language picker of the form wraps and shrinks too.
      for (const l of document.querySelectorAll('[data-slot="api-form"] [data-slot="language-picker"] ul'))
        expect(has(l, 'min-w-0', 'max-w-sm')).toBe(true)
    })

    it('nothing on the settings page can be wider than a phone either: sections, pickers and the default wrap and shrink', async () => {
      await open()
      const page = document.querySelector<HTMLElement>('[data-slot="admin-daily-settings"]')!
      const has = (el: Element | null, ...c: string[]) => c.every((x) => el?.classList.contains(x))
      expect(has(page, 'min-w-0')).toBe(true)
      expect(has(document.querySelector('[data-slot="daily-settings-form"]'), 'min-w-0')).toBe(true)
      for (const s of page.querySelectorAll('section')) expect(s.classList.contains('grid-cols-1')).toBe(true)
      for (const l of page.querySelectorAll('[data-slot="language-picker"] ul'))
        expect(has(l, 'min-w-0', 'max-w-sm')).toBe(true)
      // The language tag is a required field.
      expect(input('daily-lang').getAttribute('aria-required')).toBe('true')
      expect(
        document.querySelector('label[for="daily-lang"]')!.querySelector('[data-slot="required-mark"]'),
      ).not.toBeNull()
      // The default's per-language lists.
      await sourceKind()
      for (const row of page.querySelectorAll('[data-slot="daily-source-row"]')) expect(has(row, 'min-w-0')).toBe(true)
    })

    it('an interface that did not answer says why', async () => {
      await onSources((admin) =>
        admin('PUT', '/api/admin/daily/apis/quotes', { ...GOOD, url: 'https://example.org/down' }),
      )
      await settle(() => api('quotes') !== null, 'the interface')
      await click(api('quotes')!.querySelector('button'))
      await settle(() => byText('button', d.tryButton) !== null, 'try')
      m!.fx.reply('POST', '/api/admin/daily/try', {
        ok: false,
        status: 503,
        url: 'https://example.org/down',
        message: 'status 503',
      })
      await click(byText('button', d.tryButton))
      await settle(() => document.querySelector('[data-slot="try-result"]') !== null, 'the result')
      expect(document.querySelector('[data-slot="try-result"]')!.textContent).toContain('status 503')
    })

    it("a refused interface (an address on the network inside) shows the server's reason and creates nothing", async () => {
      await onSources()
      // The server refuses an address on the network inside, and says why.
      m!.fx.fail('PUT', '/api/admin/daily/apis/bad', 400, {
        code: 'invalid',
        message: '这个地址在内网，不能用作每日文案的来源',
      })
      await addApi()
      await type(input('api-id'), 'bad')
      await type(input('api-name'), 'x')
      await type(input('api-url'), 'https://localhost/x')
      await type(input('api-text'), 't')
      await click(formSave())
      await settle(() => document.querySelector('[role="alert"]') !== null, 'the reason')
      expect(document.querySelector('[role="alert"]')!.textContent).toContain('内网')
      expect(document.querySelectorAll('[data-api]')).toHaveLength(0)
    })

    it('every minute counts: the minutes box shows for "every N minutes" and is sent', async () => {
      await onSources()
      await addApi()
      await type(input('api-id'), 'm1')
      await type(input('api-name'), 'm')
      await type(input('api-url'), 'https://example.org/m')
      await type(input('api-text'), 't')
      await act(async () => void 0)
      const sel = input('api-refresh') as unknown as HTMLSelectElement
      await type(sel, 'minutes')
      await type(input('api-minutes'), '15')
      await click(formSave())
      await settle(() => calls().some((c) => c.url === '/api/admin/daily/apis/m1'), 'saved')
      expect(calls().find((c) => c.url === '/api/admin/daily/apis/m1')!.body).toMatchObject({
        refresh: 'minutes',
        refreshMinutes: 15,
      })
    })
  })
})

describe('the hint on a server where nothing is switched on', () => {
  const hint = () => document.querySelector('[data-slot="daily-off-hint"]')

  it('says the daily text is off by default, until a built-in interface is switched on', async () => {
    await onSources()
    expect(hint()?.textContent).toBe('每日文案默认关闭。启用内置接口或添加本站文案后，首页将显示每日文案。')
    expect(hint()!.classList.contains('break-words')).toBe(true)
    const hitokoto = document.querySelector<HTMLElement>('[data-provider="hitokoto"] [role="switch"]')!
    await click(hitokoto)
    await settle(() => hint() === null, 'the hint to go')
  })
})

describe('what a built-in interface says about itself', () => {
  const asPhone = () => {
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width: 639px'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      onchange: null,
    })) as typeof window.matchMedia
  }
  let real: typeof window.matchMedia
  beforeEach(() => void (real = window.matchMedia))
  afterEach(() => void (window.matchMedia = real))
  const note = (id: string) =>
    (
      m!.fx.call('GET', '/api/admin/daily').body as { providers: { id: string; note: string; site: string }[] }
    ).providers.find((p) => p.id === id)!

  it('shows the note in full and the website link in the table row, nothing only on hover', async () => {
    await onSources()
    const p = note('hitokoto')
    const row = document.querySelector<HTMLElement>('[data-provider="hitokoto"]')!
    const text = [...row.querySelectorAll<HTMLElement>('div')].find((e) => e.textContent === p.note)!
    expect(text).toBeDefined()
    expect(text.hasAttribute('title')).toBe(false)
    expect(text.classList.contains('truncate')).toBe(false)
    expect(text.classList.contains('break-words')).toBe(true)
    const a = row.querySelector('a')!
    expect(a.getAttribute('href')).toBe(p.site)
    expect(a.classList.contains('break-all')).toBe(true)
  })

  it('shows them on a phone card too', async () => {
    asPhone()
    await onSources()
    await settle(
      () => document.querySelector('[data-slot="data-cards"] [data-provider="hitokoto"]') !== null,
      'the cards',
    )
    const p = note('hitokoto')
    const card = document.querySelector<HTMLElement>('[data-slot="data-cards"] [data-provider="hitokoto"]')!
    expect(card.textContent).toContain(p.note)
    const a = card.querySelector('a')!
    expect(a.getAttribute('href')).toBe(p.site)
    expect(a.classList.contains('break-all')).toBe(true)
    // Drawn as a line of text (a bare link is made 44 px high on a touch screen, an empty band in the card).
    expect(a.classList.contains('touch-hit-y')).toBe(true)
  })
})

describe('closing a drawer with input in it', () => {
  afterEach(() => vi.restoreAllMocks())
  const esc = () =>
    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
  const linesBox = () =>
    [...document.querySelectorAll('textarea')].find((t) => t.getAttribute('aria-label') === d.linesText)!
  const openLines = async () => {
    await onSources()
    await addLines()
    await settle(() => document.querySelector('[data-slot="lines-drawer"]') !== null, 'the drawer')
  }
  const gone = (slot: string) => document.querySelector(`[data-slot="${slot}"]`) === null

  it('lines: Esc and Cancel ask first when something is typed, and keep the text on no', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await openLines()
    await type(linesBox(), 'half a line')
    esc()
    await click(byText('button', d.cancel))
    expect(ask).toHaveBeenCalledTimes(2)
    expect(ask).toHaveBeenCalledWith(d.discardInput)
    expect(gone('lines-drawer')).toBe(false)
    expect(linesBox().value).toBe('half a line')
    ask.mockReturnValue(true)
    await click(byText('button', d.cancel))
    await settle(() => gone('lines-drawer'), 'closed')
  })

  it('lines: closes without asking when nothing is typed', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await openLines()
    await click(byText('button', d.cancel))
    await settle(() => gone('lines-drawer'), 'closed')
    expect(ask).not.toHaveBeenCalled()
  })

  it('interface: Esc and Cancel ask first when the form was changed, and close freely when it was not', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await onSources()
    await addApi()
    await settle(() => input('api-name') !== null, 'form')
    await click(byText('button', d.cancel))
    await settle(() => gone('api-drawer'), 'closed')
    expect(ask).not.toHaveBeenCalled()
    await addApi()
    await settle(() => input('api-name') !== null, 'form')
    await type(input('api-name'), 'Quotes')
    esc()
    await click(byText('button', d.cancel))
    expect(ask).toHaveBeenCalledTimes(2)
    expect(ask).toHaveBeenCalledWith(d.discardInput)
    expect(gone('api-drawer')).toBe(false)
    expect(input('api-name').value).toBe('Quotes')
    ask.mockReturnValue(true)
    await click(byText('button', d.cancel))
    await settle(() => gone('api-drawer'), 'closed')
  })
})

describe('the settings tab', () => {
  it('has the page help behind a "?" like the sources tab', async () => {
    await open()
    const help = document.querySelector('[data-slot="daily-settings-form"] [data-slot="help-popover"]')
    expect(help).not.toBeNull()
    expect(help!.getAttribute('aria-label')).toBe(tc.help.label)
  })
})
