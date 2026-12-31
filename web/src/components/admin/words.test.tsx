// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tfl } from '@/i18n/filter'
import { click, installDomShims, mount, pickFromMenu, settle, type, type FxMounted } from '@/testing/harness'
import { addTenant } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'
import { linesOf } from './WordsPanel'

// The word filter's lists in the console (docs/api.md, "The filter"). The words are invented.

beforeAll(() => {
  installDomShims()
  // The toast's Undo is pressed: jsdom has no pointer capture.
  Element.prototype.setPointerCapture ??= () => undefined
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  toast.dismiss()
  await m?.unmount()
  m = undefined
})

const w = tfl.words
let tenant = ''
async function open(where: 'site' | 'org', scene?: (d: FixtureData) => void) {
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>
    </SidebarProvider>,
    {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        empty: true,
        data: (d) => {
          d.features['features.tenancy'] = true
          tenant = addTenant(d, 'acme', 'Acme').id
          d.admin.scopeTenants.push(tenant)
          scene?.(d)
        },
      },
      entries: () => [where === 'site' ? '/admin/reports/words' : `/admin/t/${tenant}/reports/words`],
    },
  )
  await settle(() => document.querySelector('#words-list-help') !== null, 'the lists')
}

const panel = () => document.querySelector<HTMLElement>('[data-slot="words-panel"]')!
const buttons = () => [...document.querySelectorAll('button')]
const button = (label: string) => buttons().find((b) => b.textContent?.trim() === label)
const field = () => document.querySelector<HTMLTextAreaElement>('#words-add-text')!
const submit = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"] button[type="submit"]')
const patches = () => m!.requests.filter((r) => r.method === 'PATCH' && r.url.includes('/moderation/words'))
const row = (word: string) => [...panel().querySelectorAll('li')].find((li) => li.textContent?.includes(word))

describe('the words of the filter', () => {
  it('adds through one dialog, and keeps in the field what was not added', async () => {
    await open('site')
    // No field on the page: one button.
    expect(panel().querySelector('input, textarea')).toBeNull()
    expect(panel().textContent).toContain(w.empty)
    await click(button(w.add))
    await settle(() => field() !== null, 'the dialog')
    await type(field(), 'zzone\n  zz   two \nx\n')
    await click(submit())
    await settle(() => document.querySelector('[data-slot="words-skipped"]') !== null, 'what was skipped')
    expect(JSON.parse(patches()[0].body!)).toEqual({ list: 'refuse', add: ['zzone', 'zz two', 'x'] })
    expect(field().value).toBe('x')
    expect(document.body.textContent).toContain(w.reason.short)
    await settle(() => row('zzone') !== undefined, 'the word in the list')
  })

  it('moves a word to another list, removes it, and puts it back with Undo', async () => {
    await open('site', (d) => void (d.admin.filter.site.refuse = ['zzone', 'zztwo']))
    await pickFromMenu(row('zzone'), w.moveTo(w.list.flag))
    await settle(() => m!.fx.data.admin.filter.site.flag.includes('zzone'), 'moved')
    expect(m!.fx.data.admin.filter.site.refuse).toEqual(['zztwo'])
    await settle(() => row('zzone') === undefined, 'gone from the list')
    await pickFromMenu(row('zztwo'), w.remove)
    await settle(() => button(w.undo) !== undefined, 'the way back')
    expect(m!.fx.data.admin.filter.site.refuse).toEqual([])
    await click(button(w.undo))
    await settle(() => row('zztwo') !== undefined, 'back')
  })

  it('shows a few of a thousand, with a search and the rest on request', async () => {
    await open('site', (d) => void (d.admin.filter.site.refuse = Array.from({ length: 1000 }, (_, i) => `zz${i}`)))
    expect(panel().querySelectorAll('li').length).toBeLessThan(20)
    expect(button(w.viewAll(1000))).toBeDefined()
    await type(panel().querySelector<HTMLInputElement>('input')!, 'zz999')
    await settle(() => panel().querySelectorAll('li').length === 1, 'the one found')
    // A full list takes no more.
    await click(button(w.add))
    await settle(() => field() !== null, 'the dialog')
    await type(field(), 'zzmore')
    await click(submit())
    await settle(() => document.querySelector('[role="alert"]') !== null, 'the refusal')
    expect(m!.fx.data.admin.filter.site.refuse).toHaveLength(1000)
  })

  it('has no list of allowed words in an organization, and counts the site’s', async () => {
    await open('org', (d) => void (d.admin.filter.site.refuse = ['zzsite']))
    expect(panel().textContent).toContain(w.list.flag)
    expect(panel().textContent).not.toContain(w.list.allow)
    expect(panel().textContent).toContain(w.site(1))
    expect(panel().textContent).not.toContain('zzsite')
  })

  it('reads one word or phrase a line', () => {
    expect(linesOf(' a  b \n\n c\n')).toEqual(['a b', 'c'])
  })
})
