// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { keys } from '@/api/hooks'
import { tsh } from '@/i18n/sharing'
import { toast } from 'sonner'
import type { PublishSection } from '@/api/types'
import { apiErrorText } from '@/i18n/apiErrors'
import { t } from '@/i18n'
import { tp } from '@/i18n/publish'
import { byLabel, click, settle } from '@/testing/harness'
import { closeEditorPage, installPageShims, mountedPage, openEditorPage } from './editorPageKit'

// The page menu and public pages (docs/api.md, "Public pages"). Without accounts it has the switch that makes a page
// public, and its address with a way to copy it, for those who manage the space; where there are accounts that switch is
// in the Share dialog of the page ("Sharing one page, and links"), and the menu has "Share" in their place.

beforeAll(installPageShims)
beforeEach(() => localStorage.clear())
afterEach(async () => {
  vi.restoreAllMocks()
  toast.dismiss()
  await closeEditorPage()
})

const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]
const options = () => all('[data-slot="action-menu"] [role="option"]')
const labels = () => options().map((o) => o.textContent?.trim())
const open = async () => {
  await click(byLabel(t.editor.more))
  await settle(() => options().length > 0, 'the page menu')
}
const choose = async (label: string) => {
  await click(options().find((o) => o.textContent?.trim() === label))
}
// The page as the engine without accounts shows it: the switch is the menu's.
const single = () =>
  act(async () => {
    mountedPage().qc.setQueryData(keys.session, (prev: object) => ({ ...prev, mode: 'single' }))
  })
const serving = (s: { publishing: { section: PublishSection } }) => {
  s.publishing.section = { ...s.publishing.section, site: true, slug: 'handbook' }
}

describe('the page menu and public pages', () => {
  it('has Share and no switch of its own where there are accounts', async () => {
    await openEditorPage('正文', 'owner', {}, undefined, serving)
    await open()
    expect(labels()).toContain(tsh.share)
    expect(labels()).not.toContain(tp.menu.publish)
    expect(labels()).not.toContain(tp.menu.copy)
  })

  it('offers the switch to those who manage the space, and not to an editor', async () => {
    await openEditorPage('正文', 'editor')
    await single()
    await open()
    expect(labels()).not.toContain(tp.menu.publish)
    await closeEditorPage()
    await openEditorPage('正文', 'owner')
    await single()
    await open()
    expect(labels()).toContain(tp.menu.publish)
    expect(labels()).not.toContain(tp.menu.copy)
  })

  it('says why a page cannot be made public while the space has no target on', async () => {
    await openEditorPage('正文', 'owner')
    await single()
    await open()
    await choose(tp.menu.publish)
    await settle(
      () => document.body.textContent!.includes(apiErrorText('publishing_off', {})!),
      'the refusal in plain words',
    )
  })

  it('makes the page public, shows its address and copies it, then takes it back', async () => {
    const written: string[] = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (s: string) => void written.push(s) },
    })
    await openEditorPage('正文', 'owner', {}, undefined, serving)
    await single()
    const theSpace = () => mountedPage().fx.data.spaces.find((x) => x.info.name === '团队')!
    await open()
    await choose(tp.menu.publish)
    await settle(() => theSpace().pages[0].meta.publish === true, 'the request')
    await settle(() => !document.querySelector('[data-slot="action-menu"]'), 'the menu closed')
    // The page and the lists are read again: the menu now offers to take it back, and copies the address.
    await open()
    await settle(() => labels().includes(tp.menu.unpublish), 'the page is public')
    expect(labels()).toContain(tp.menu.copy)
    const link = all('[data-slot="action-menu"] a').find((a) => a.textContent!.includes('/p/handbook/'))
    expect(link).toBeDefined()
    expect(link!.getAttribute('rel')).toContain('noopener')
    await choose(tp.menu.copy)
    await settle(() => written.length === 1, 'the copy')
    expect(written[0]).toMatch(/\/p\/handbook\/.+/)
    await settle(() => !document.querySelector('[data-slot="action-menu"]'), 'the menu closed')
    await open()
    await choose(tp.menu.unpublish)
    await settle(() => theSpace().pages[0].meta.publish === undefined, 'the request to take it back')
    await settle(() => !document.querySelector('[data-slot="action-menu"]'), 'the menu closed')
    await open()
    await settle(() => labels().includes(tp.menu.publish), 'the page is private again')
  })
})
