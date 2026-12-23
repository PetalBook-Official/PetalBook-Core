// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { boot, closeApp } from '@/testing/appScene'
import { installDomShims, settle } from '@/testing/harness'
import { t } from '@/i18n'
import { PAGE_ICONS } from '@/lib/pageIcons'

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  media = window.matchMedia
})
let media: typeof window.matchMedia
afterEach(async () => {
  await closeApp()
  window.matchMedia = media
})

const title = () => document.querySelector('header [data-slot="bar-title"]')
const shown = (name: string) => settle(() => title()?.textContent === name, `the bar with "${name}"`)
const open = async (at: string, phone = false) => {
  // Narrower than the sidebar needs beside the page (use-mobile).
  if (phone)
    window.matchMedia = ((query: string) => ({
      matches: /max-width: (639|767)px/.test(query),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
  await boot(() => undefined, at)
}

describe('the name of a page in the top bar', () => {
  it('says Home beside the sidebar, with its icon, and not the space again', async () => {
    await open('/s/default')
    await settle(() => document.querySelector('[data-slot="home"]') !== null, 'home')
    expect(title()!.querySelector('h1')!.textContent).toBe(t.nav.home)
    expect(title()!.textContent).toBe(t.nav.home)
    expect(title()!.querySelector('svg.lucide-house')).not.toBeNull()
  })

  it('says the space on a phone, where no sidebar does', async () => {
    await open('/s/default', true)
    await settle(() => document.querySelector('[data-slot="home"]') !== null, 'home')
    // In the capsule that shows once the greeting has scrolled away; the greeting is the page's heading.
    expect(title()!.querySelector('h1')).toBeNull()
    expect(title()!.querySelector('[data-slot="bar-page-title"]')!.textContent).not.toBe('')
    expect(title()!.querySelector('svg')).toBeNull()
  })

  it('has the same icon as the sidebar on the pages it leads to', async () => {
    await open('/s/default/recent')
    await shown(t.nav.recent)
    const side = document.querySelector('[data-slot="sidebar"] a[href$="/recent"] svg')
    expect(title()!.querySelector('svg')!.innerHTML).toBe(side!.innerHTML)
  })

  it('has an icon for every page', () => {
    expect(Object.values(PAGE_ICONS).every(Boolean)).toBe(true)
  })
})
