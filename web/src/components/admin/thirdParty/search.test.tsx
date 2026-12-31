// @vitest-environment jsdom
// The searches list what the pages have for the person, and nothing else.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ADMIN_ANCHORS } from '@/components/admin/findAnchors'
import { boot, closeApp } from '@/testing/appScene'
import { installDomShims, settle, type } from '@/testing/harness'
import { addToken } from '@/api/fixtures/data/area'
import { asTenantAdmin, setSite } from '@/testing/adminScene'
import { ttp } from '@/i18n/thirdParty'
import { tk } from '@/i18n/tokens'

beforeEach(installDomShims)
afterEach(closeApp)

const field = () => document.querySelector<HTMLInputElement>('[data-slot="find-field"] input')
const titles = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="find-hits"] [role="option"]')].map((h) => h.textContent ?? '')
async function search(words: string) {
  await settle(() => field() !== null, 'the field')
  await type(field()!, words)
}

describe('the searches', () => {
  it('lists nothing of an administration page before it is known to be there', () => {
    for (const a of ADMIN_ANCHORS['security/access']!) expect(a.when!({ thirdParty: {} })).toBe(false)
  })

  it('finds in the default organization’s page only what it has', async () => {
    await boot((d) => {
      setSite(d, 'thirdParty.access', 'write')
      setSite(d, 'tokens.access', 'write')
      asTenantAdmin(d)
    }, '/admin/security/access')
    await settle(() => document.querySelector('[data-slot="third-party-access"]') !== null, 'the page')
    await search(ttp.admin.connected)
    await settle(() => titles().some((x) => x.startsWith(ttp.admin.connected)), 'what the page has')
    await search(ttp.admin.level)
    await new Promise((r) => setTimeout(r, 50))
    expect(titles().filter((x) => x.startsWith(ttp.admin.level))).toEqual([])
  })

  it('finds the tokens in the settings for who still has some', async () => {
    await boot((d) => {
      setSite(d, 'tokens.access', 'off')
      d.features['tokens.access'] = false
      addToken(d, 'mine')
    }, '/settings/tokens')
    await settle(() => document.body.textContent!.includes(tk.yours), 'the page')
    await search(tk.yours)
    await settle(() => titles().some((x) => x.startsWith(tk.yours)), 'the hit')
  })
})
