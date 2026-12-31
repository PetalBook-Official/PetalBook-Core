// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { sharedSpace } from '@/api/fixtures/data/model'
import type { SharingAccess } from '@/api/fixtures/data/sharing'
import type { FixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { tsh } from '@/i18n/sharing'
import { byLabel, click, settle } from '@/testing/harness'
import { closeEditorPage, editorOf, installPageShims, mountedPage, openEditorPage } from './editorPageKit'

// The page of a space the person has by its link (docs/api.md, "A whole space by its link"): what its bar and menu
// offer and how often what is typed is stored.

beforeAll(installPageShims)
beforeEach(() => localStorage.clear())
afterEach(closeEditorPage)

const LINK = '01FSPLINK1'

function linked(access: SharingAccess, change: (info: ReturnType<typeof sharedSpace>['info']) => void = () => {}) {
  return (s: ReturnType<typeof sharedSpace>, fx: FixtureServer) => {
    Object.assign(s.info, { role: '', directRole: '', permissions: [] })
    s.access = access
    const user = fx.data.auth.signedIn!
    s.sharing = {
      link: { id: LINK, key: 'k3yk3yk3yk3yk3yk3yk3y_', ends: null },
      openers: [{ user, at: Date.now(), link: LINK, blocked: false }],
    }
    change(s.info)
  }
}

const open = async (access: SharingAccess, change?: Parameters<typeof linked>[1]) => {
  await openEditorPage('words', 'owner', {}, undefined, undefined, linked(access, change))
  await settle(() => document.querySelector('[data-slot="open-space-notice"]') === null, 'the page')
}
const options = () => [...document.querySelectorAll('[data-slot="action-menu"] [role="option"]')]
const menu = async () => {
  await settle(() => !!byLabel(t.editor.more), 'the menu button')
  await click(byLabel(t.editor.more))
  await settle(() => options().length > 0, 'the page menu')
  return options().map((o) => o.textContent?.trim())
}
const stores = () => mountedPage().requests.filter((r) => r.method === 'PUT' && r.url.endsWith('/draft'))

describe('the bar and the menu of the page', () => {
  it('give a reader no history, and no share where no copy may be made', async () => {
    await open('linkRead', (info) => void (info.canExport = false))
    expect(byLabel(t.history.open)).toBeFalsy()
    expect(byLabel(tsh.share)).toBeFalsy()
    // Nothing is left to do: the page's facts alone, with no search over an empty list.
    await settle(() => !!byLabel(t.editor.more), 'the menu button')
    await click(byLabel(t.editor.more))
    await settle(() => document.querySelector('[data-slot="action-menu-footer"]') !== null, 'the facts')
    expect(options()).toHaveLength(0)
    expect(document.querySelector('[data-slot="action-menu-search"]')).toBeNull()
    expect(document.querySelector('[data-slot="action-menu-footer"] button')).toBeNull()
  })

  it('give a reader who may copy the share of a copy, and an editor the history', async () => {
    await open('linkRead')
    expect(await menu()).toContain(tsh.share)
    expect(byLabel(t.history.open)).toBeFalsy()
    await closeEditorPage()
    await open('linkEdit')
    await settle(() => !!byLabel(t.history.open), 'the history')
  })
})

describe('what is typed by the link', () => {
  it('is stored no sooner than the server asks', async () => {
    await open('linkEdit')
    const typed = Date.now()
    await act(async () => void editorOf().commands.insertContentAt(1, 'typed '))
    await act(async () => new Promise((r) => setTimeout(r, 4000)))
    expect(stores()).toHaveLength(0)
    await settle(() => stores().length > 0, 'the store', 8000)
    expect(Date.now() - typed).toBeGreaterThanOrEqual(5900)
  }, 20_000)
})
