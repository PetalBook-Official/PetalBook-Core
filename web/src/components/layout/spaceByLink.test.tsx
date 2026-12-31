// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://book.example/"}
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { emptySpace, type FixtureData } from '@/api/fixtures/data/model'
import { bodyEl, editorOf, installPageShims } from '@/components/editor/editorPageKit'
import type { Page } from '@/api/types'
import { tps } from '@/i18n/pageSharing'
import { tsh } from '@/i18n/sharing'
import { at, boot, closeApp, member, signInAs, text, wait } from '@/testing/appScene'
import { click, settle } from '@/testing/harness'

// The whole app and a space the person has by its link: where the tab stands when it is opened, and the way there for
// who is not signed in.

beforeAll(installPageShims)
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(closeApp)

const LINK = { id: '01FSPLINK1', key: 'k3yk3yk3yk3yk3yk3yk3y_' }
const SPACE = '01FBYLINK1'

// Somebody else's space, open to read by its link; `opened`: the signed-in person has opened it.
function byLink(d: FixtureData, opened: boolean) {
  const s = emptySpace({ id: SPACE, name: '手册', role: '', directRole: '', permissions: [] })
  s.access = 'linkRead'
  const user = d.auth.users[0].id
  s.sharing = {
    link: { ...LINK, ends: null },
    openers: opened ? [{ user, at: Date.now(), link: LINK.id, blocked: false }] : [],
  }
  d.spaces.push(s)
}

const notice = () => document.querySelector('[data-slot="open-space-notice"]')
const switcher = () => document.querySelector('[data-slot="switcher"]')?.textContent ?? ''
const go = (path: string) =>
  act(async () => {
    window.history.pushState({}, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })

describe('a space by its link, opened while in an organization', () => {
  it('takes the tab to the personal home, and what was typed where it was is kept', async () => {
    let acme = ''
    let own = ''
    let page = ''
    const fx = await boot(
      (d) => {
        acme = member(d, 'acme', 'Acme', 'Acme space').id
        const s = d.spaces.find((x) => x.info.name === 'Acme space')!
        own = s.info.id
        page = '01FACMEP01'
        s.pages.push({
          id: page,
          folder: '',
          file: 'Here.md',
          meta: { id: page, title: 'Here' },
          body: 'words',
          updated: Date.now() - 3_600_000,
        })
        byLink(d, true)
      },
      '/o/acme/s/none',
      (d) => (d.auth.currentTenant = acme),
    )
    await go(`/o/acme/s/${own}/p/${page}`)
    await settle(() => document.querySelector('.pb-prose')?.textContent === 'words', 'the page of Acme')
    await act(async () => void editorOf().commands.insertContentAt(1, 'typed '))
    expect(bodyEl().textContent).toContain('typed')
    // By the app's own links, as a person goes: "Shared with me", and the space there.
    const link = (to: string) => () => document.querySelector<HTMLElement>(`a[href$="${to}"]`)
    await click(link('/shared')())
    await settle(() => link(`/s/${SPACE}/`)() !== null, 'the list')
    await click(link(`/s/${SPACE}/`)())
    await settle(() => notice() !== null && !switcher().includes('Acme'), 'the space, in the personal home')
    expect(at()).toBe(`/s/${SPACE}/`)
    await wait(600)
    const kept = fx.on(own)('GET', `/pages/${page}`).body as Page
    expect(`${kept.body} ${kept.draft?.body ?? ''}`).toContain('typed')
    expect(notice()!.textContent).toContain(tsh.byLinkRead)
  })
})

describe('the link of a space, for who is not signed in', () => {
  it('asks to sign in, and then leads into the space', async () => {
    await boot(
      (d) => {
        byLink(d, false)
      },
      `/l/${LINK.id}#${LINK.key}`,
      (d) => (d.auth.signedIn = null),
    )
    await settle(() => text().includes(tps.reader.signInTitle), 'the notice')
    const signIn = () => [...document.querySelectorAll('button')].find((b) => b.textContent === tps.reader.signIn)
    await click(signIn())
    await signInAs(MOCK_ADMIN.username, MOCK_ADMIN.password!)
    await settle(() => at() === `/s/${SPACE}/` && notice() !== null, 'the space')
    expect(text()).toContain('手册')
  })
})
