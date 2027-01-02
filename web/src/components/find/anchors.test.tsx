// @vitest-environment jsdom
// Every section and tab has something to be found by, and every anchor of the search leads to an element of its page.
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { compact } from '@/components/find/match'
import { setSite } from '@/testing/adminScene'
import { boot, closeApp, member } from '@/testing/appScene'
import { click, installDomShims, settle } from '@/testing/harness'
import { findEn } from '@/i18n/find/en-US.ts'
import { findZhCN } from '@/i18n/find/zh-CN.ts'
import { tc } from '@/i18n/console'

beforeEach(installDomShims)
afterEach(closeApp)

const go = (to: string) =>
  act(async () => {
    window.history.pushState({}, '', to)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })

describe('what a section or a tab is found by', () => {
  it('has words in both languages for every one', async () => {
    const { SECTIONS } = await import('@/components/settings/sections')
    const { NAV } = await import('@/components/admin/adminNav')
    const keys = [...SECTIONS.map((s) => s.id), ...NAV.flatMap((s) => s.tabs.map((t) => `${s.key}/${t.key}`))]
    for (const words of [findEn.words, findZhCN.words] as Record<string, string>[])
      expect(keys.filter((k) => !words[k]?.trim())).toEqual([])
  })

  // A page of one language finds by the other's names through these lists alone.
  it('lists the name of every section of the settings in each language', async () => {
    const { SECTIONS } = await import('@/components/settings/sections')
    const { en } = await import('@/i18n/en-US')
    const { zhCN } = await import('@/i18n/zh-CN')
    for (const [words, texts] of [
      [findEn.words, en],
      [findZhCN.words, zhCN],
    ] as const)
      expect(
        SECTIONS.filter(
          (s) => !compact((words as Record<string, string>)[s.id]!).includes(compact(texts.settingsUi.sections[s.id])),
        ).map((s) => s.id),
      ).toEqual([])
  })

  it('names no anchor of a tab that is not there', async () => {
    const { ADMIN_ANCHORS } = await import('@/components/admin/findAnchors')
    const { NAV } = await import('@/components/admin/adminNav')
    const keys = new Set(NAV.flatMap((s) => s.tabs.map((t) => `${s.key}/${t.key}`)))
    expect(Object.keys(ADMIN_ANCHORS).filter((k) => !keys.has(k))).toEqual([])
  })
})

// As a person gets to a page of the administration: the section in the side list, then its tab.
async function open(to: string) {
  const [path, query] = to.split('?')
  const parts = path!.split('/')
  const section = parts.slice(0, -1).join('/')
  const link = (href: string) =>
    [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].find((a) => a.getAttribute('href')!.endsWith(href))
  // A setting's address names its line: its page is got to first, then the address is followed as it is. (A page not
  // loaded yet is not followed to by the history alone here.)
  if (query) {
    if (!window.location.pathname.endsWith(path!)) await open(path!)
    await settle(
      () => !!document.querySelector('[data-slot="setting-row"], [data-edits], [data-slot="fold"]'),
      path!,
      750,
    )
    return void (await go(to))
  }
  // (Where a section's bare address is a former one, the side list links to its first tab.)
  const listed = () => link(section) ?? document.querySelector<HTMLAnchorElement>(`a[href*="${section}/"]`)
  await settle(() => !!listed(), section)
  await click(listed()!)
  if (window.location.pathname.endsWith(path!)) return
  // A section with one page for this person has no tabs: the section is that page.
  const alone = () =>
    window.location.pathname.endsWith(section) &&
    !!document.querySelector('[data-slot="admin-page-content"]') &&
    !document.querySelector(`nav[aria-label="${tc.tabsLabel}"]`)
  await settle(() => !!link(to) || alone(), to)
  if (!link(to)) return
  await click(link(to))
}

// Opens each page that anchors lead to, once, and looks for all of them there.
async function lost(
  entries: { id: string; to: string; spot?: { text?: string; selector?: string } }[],
  visit: (to: string) => Promise<unknown> = go,
) {
  const { locate } = await import('@/components/find/spot')
  const pages = new Map<string, typeof entries>()
  for (const e of entries) if (e.spot) pages.set(e.to, [...(pages.get(e.to) ?? []), e])
  const missing: string[] = []
  for (const [to, wanted] of pages) {
    try {
      await visit(to)
    } catch (e) {
      missing.push(`no way to ${to}: ${String(e)}`)
    }
    const left = () => wanted.filter((e) => locate(e.spot!) === null)
    await settle(() => left().length === 0, to).catch(() =>
      missing.push(
        `at ${window.location.pathname}: ${document.querySelector('[data-slot="admin-page-content"], [data-slot="settings-page"]')?.textContent?.slice(0, 150)}`,
        ...left().map((e) => `${e.id} ${e.spot!.text ?? ''}`),
      ),
    )
  }
  return missing
}

describe('every anchor leads somewhere', () => {
  it('in the settings', async () => {
    await boot(() => {}, '/settings/profile')
    const { SECTIONS } = await import('@/components/settings/sections')
    const { build } = await import('@/components/settings/findIndex')
    await (await import('@/components/find/texts')).loadTexts()
    const space = (await (await fetch('/api/spaces')).json()).spaces[0]
    const entries = build({
      mode: 'accounts',
      signedIn: true,
      hasSpace: true,
      canRead: true,
      canWrite: true,
      canManage: true,
      canMembers: true,
      canExport: true,
      administersGroup: false,
      multipleEmails: true,
      listed: SECTIONS,
      space: space.id,
      spaceName: space.name,
    })
    expect(await lost(entries)).toEqual([])
  }, 120_000)

  it('in the administration of the site', async () => {
    // The lines of the storage rules that follow from another are there once that other asks for them.
    await boot((d) => {
      setSite(d, 'storage.remotes.scope', 'all')
      setSite(d, 'storage.remotes.require', true)
      setSite(d, 'storage.assets.separate', true)
      setSite(d, 'storage.assets.scope', 'all')
    }, '/admin')
    const { navFor } = await import('@/components/admin/adminNav')
    const { build } = await import('@/components/admin/findIndex')
    await (await import('@/components/find/texts')).loadTexts()
    const { adminPath } = await import('@/lib/urls')
    const { siteRows } = await import('@/components/admin/settings/rows')
    const settings = (await (await fetch('/api/admin/settings')).json()).settings
    const entries = build({
      sections: navFor(true, false),
      path: (s, t) => adminPath(s, t, null),
      keys: siteRows(settings as { key: string }[]).map((s) => s.key),
      site: true,
    })
    expect(await lost(entries, open)).toEqual([])
  }, 400_000)

  it('in the administration of an organization', async () => {
    // (The id `addTenant` gives it.)
    const org = '01TNACMEXX'
    await boot((d) => void member(d, 'acme', 'Acme', 'Acme space'), `/admin/t/${org}`)
    const { navFor } = await import('@/components/admin/adminNav')
    const { build } = await import('@/components/admin/findIndex')
    await (await import('@/components/find/texts')).loadTexts()
    const { adminPath } = await import('@/lib/urls')
    const { tenantRows } = await import('@/components/admin/settings/rows')
    const settings = (await (await fetch(`/api/admin/tenants/${org}/settings`)).json()).settings
    const entries = build({
      sections: navFor(false, true),
      path: (s, t) => adminPath(s, t, org),
      keys: tenantRows(settings as { key: string; layers: string[] }[]).map((s) => s.key),
      organization: { name: 'Acme' },
      site: false,
    })
    expect(await lost(entries, open)).toEqual([])
  }, 400_000)
})

describe('a hit that is a setting’s line', () => {
  const opened = () => [...document.querySelectorAll<HTMLElement>('[data-slot="setting-row"][data-open]')]
  const show = async (spot: { text?: string; selector?: string }, path: string) => {
    const { showSpot } = await import('./spot')
    await act(async () => showSpot(spot, path))
  }

  it('is opened, found by its name: on a page of one open line, the one before closes', async () => {
    await boot(() => {}, '/admin/security/settings')
    const { tt } = await import('@/i18n/tenants')
    const line = (key: string) => document.querySelector(`[data-slot="setting-row"][data-key="${key}"]`)
    await settle(() => !!line('signin.mode'), 'the lines', 750)
    for (const key of ['sessions.maxDays', 'sessions.idleDays']) {
      await show({ text: tt.settings.names[key] }, '/admin/security/settings')
      await settle(() => opened()[0]?.dataset.key === key, `the line of ${key}`)
    }
    expect(opened()).toHaveLength(1)
  }, 120_000)

  it('is opened, found by its key on a page of the settings', async () => {
    await boot(() => {}, '/admin/users/settings')
    const closed = () =>
      document.querySelector<HTMLElement>(
        '[data-slot="setting-row"]:has([data-slot="open-row"][aria-expanded="false"])',
      )
    await settle(() => !!closed(), 'a line', 750)
    const key = closed()!.dataset.key!
    await show({ selector: `[data-key="${key}"]` }, window.location.pathname)
    await settle(() => opened()[0]?.dataset.key === key, 'the line')
  }, 120_000)
})
