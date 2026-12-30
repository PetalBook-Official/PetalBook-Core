// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addSiteLink } from '@/api/fixtures/siteLinks'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { to } from '@/i18n/onboard'
import { tsl } from '@/i18n/siteLinks'
import { linkName } from '@/lib/siteLinks'
import {
  byText,
  click,
  installDomShims,
  menuOf,
  mount,
  pickFromMenu,
  press,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import { AdminGate } from '../AdminGate'

beforeAll(async () => {
  installDomShims()
  // Read before the clock of a test runs: the page loads on demand.
  await import('./LinksPanel')
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  toast.dismiss()
})

async function open(scene: (d: FixtureData) => void = () => undefined) {
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>
    </SidebarProvider>,
    { signIn: true, fixtures: { mode: 'accounts', data: scene }, entries: () => ['/admin/links/links'] },
  )
  await settle(() => rows().length > 0, 'the list')
}
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="site-link"]')]
const row = (i: number) => rows()[i]
const form = () => document.querySelector<HTMLElement>('[data-slot="link-form"]')
const dialog = () => form()!.closest<HTMLElement>('[role="dialog"]')!
const fields = () => [...form()!.querySelectorAll<HTMLInputElement>('input:not([type="checkbox"])')]
const save = () => click(dialog().querySelector('button[type="submit"]'))
const add = () => byText('button', tsl.add) as HTMLButtonElement
const stored = () => m!.fx.data.admin.links
const ids = () => stored().links.map((l) => l.id)

describe('the links of the site', () => {
  it('adds one by the dialog, says what is wrong first, and takes an e-mail address as typed', async () => {
    await open()
    await click(add())
    await settle(() => form() !== null, 'the dialog')
    await save()
    expect(form()!.textContent).toContain(tsl.problems.name)
    expect(form()!.textContent).toContain(tsl.problems.noAddress)
    const [zh, , address] = fields()
    await type(zh, '服务台')
    await type(address, 'http://example.test/')
    expect(form()!.textContent).toContain(tsl.problems.address)
    await type(address, 'it@example.test')
    await save()
    await settle(() => rows().length === 4, 'the new row')
    expect(stored().links[3]).toMatchObject({ kind: 'own', url: 'mailto:it@example.test', on: true })
    expect(stored().links[3].places).toEqual({ menu: 'label' })
    expect(row(3).textContent).toContain('服务台')
  })

  it('offers no way to switch off or delete the built-in three', async () => {
    await open((d) => void addSiteLink(d.admin.links, { id: 'A' }))
    for (const i of [0, 1, 2]) expect(await menuOf(row(i))).toEqual([tsl.menu.edit, t.sort.up, t.sort.down])
    expect(await menuOf(row(3))).toContain(tsl.menu.remove)
  })

  it('has the link to download the apps without an address at first, and takes an https page for it', async () => {
    await open()
    expect(row(2).textContent).toContain(to.help.apps)
    expect(row(2).textContent).toContain(tsl.row.noAddress)
    await pickFromMenu(row(2), tsl.menu.edit)
    await settle(() => form() !== null, 'the dialog')
    expect(dialog().textContent).toContain(tsl.form.appsText)
    const [, , address] = fields()
    await type(address, 'it@example.test')
    await save()
    expect(form()!.textContent).toContain(tsl.problems.page)
    await type(address, 'https://get.example.test/download/')
    await save()
    await settle(() => stored().rev === 2, 'saved')
    expect(stored().links[2]).toMatchObject({ kind: 'apps', url: 'https://get.example.test/download/', on: true })
    expect(stored().links[2].places).toEqual({ menu: 'label', signIn: 'icon' })
    await settle(() => row(2).textContent!.includes('get.example.test'), 'the row')
  })

  it('takes a name for a built-in one, and no mail address for the rules', async () => {
    await open()
    await pickFromMenu(row(1), tsl.menu.edit)
    await settle(() => form() !== null, 'the dialog')
    const [zh, en, address] = fields()
    await type(zh, '社区准则')
    await type(en, 'Community rules')
    await type(address, 'it@example.test')
    await save()
    expect(form()!.textContent).toContain(tsl.problems.page)
    await type(address, 'https://rules.example.test/')
    await save()
    await settle(() => stored().rev === 2, 'saved')
    await settle(() => row(1).textContent!.includes(linkName(stored().links[1])), 'the row')
    expect(stored().links[1]).toMatchObject({ kind: 'rules', url: 'https://rules.example.test/' })
  })

  it('lists a link of a kind it does not know by its id, without an editor, and keeps it as it is', async () => {
    await open((d) => {
      const names = { 'zh-CN': '', 'en-US': '' }
      addSiteLink(d.admin.links, { id: 'changelog', kind: 'changelog' as 'own', names, url: '', places: {} })
    })
    const newer = () => stored().links.find((l) => l.id === 'changelog')
    const before = structuredClone(newer())
    expect(row(3).textContent).toContain('changelog')
    expect(row(3).querySelector(`[aria-label="${tsl.row.edit('changelog')}"]`)).toBeNull()
    expect(await menuOf(row(3))).toEqual([t.sort.up, t.sort.down])
    await pickFromMenu(row(3), t.sort.up)
    await settle(() => ids().join() === 'help,rules,changelog,apps', 'moved')
    expect(newer()).toEqual(before)
  })

  it('moves one by the arrow keys on its handle, and by the menu', async () => {
    await open((d) => void addSiteLink(d.admin.links, { id: 'A' }))
    await press(row(3).querySelector('button')!, 'ArrowUp')
    await settle(() => ids().join() === 'help,rules,A,apps', 'moved')
    await settle(() => m!.qc.isMutating() === 0, 'done')
    await pickFromMenu(row(2), t.sort.up)
    await settle(() => ids().join() === 'help,A,rules,apps', 'moved again')
  })

  it('switches one off and deletes it after a question', async () => {
    await open((d) => void addSiteLink(d.admin.links, { id: 'A' }))
    await pickFromMenu(row(3), tsl.menu.off)
    await settle(() => row(3).textContent!.includes(tsl.row.off), 'off')
    await pickFromMenu(row(3), tsl.menu.remove)
    await settle(() => byText('button', tsl.remove.confirm) !== null, 'the question')
    expect(ids()).toContain('A')
    await click(byText('button', tsl.remove.confirm))
    await settle(() => ids().join() === 'help,rules,apps', 'deleted')
  })

  it('takes no more than twenty, and says so', async () => {
    await open((d) => {
      for (let i = 0; i < 20; i++) addSiteLink(d.admin.links, { id: `L${i}` })
    })
    expect(rows()).toHaveLength(23)
    expect(add().getAttribute('aria-disabled')).toBe('true')
    expect(document.body.textContent).toContain(tsl.full(20))
  })

  it('keeps what was typed when somebody else changed the list, and saves it to the new one', async () => {
    await open()
    await click(add())
    await settle(() => form() !== null, 'the dialog')
    const [zh, , address] = fields()
    await type(zh, '状态')
    await type(address, 'https://status.example.test/')
    addSiteLink(stored(), { id: 'THEIRS' })
    stored().rev++
    await save()
    await settle(() => form()?.textContent?.includes(tsl.problems.conflict) === true, 'what happened')
    expect(fields()[0].value).toBe('状态')
    expect(ids()).toEqual(['help', 'rules', 'apps', 'THEIRS'])
    await save()
    await settle(() => stored().links.length === 5, 'saved')
    expect(ids().slice(0, 4)).toEqual(['help', 'rules', 'apps', 'THEIRS'])
  })

  const turnPlace = (name: string) => click(form()!.querySelector(`[aria-label="${name}"]`))
  const looks = () => [...form()!.querySelectorAll<HTMLElement>('[role="radiogroup"]')]
  const chosen = (i: number) => looks()[i].querySelector('[aria-checked="true"]')?.getAttribute('data-value')

  it('offers a look under a place that has both, with the name first, and says what an icon alone lacks', async () => {
    await open()
    await click(add())
    await settle(() => form() !== null, 'the dialog')
    expect(looks()).toHaveLength(0)
    expect(form()!.textContent).not.toContain(tsl.form.iconNote)
    await turnPlace(tsl.form.place.signIn)
    await settle(() => looks().length === 1, 'the look')
    expect(chosen(0)).toBe('label')
    expect(form()!.textContent).toContain(tsl.form.iconNote)
    await click(looks()[0].querySelector('[data-value="icon"]'))
    const [zh, , address] = fields()
    await type(zh, '状态')
    await type(address, 'https://status.example.test/')
    await save()
    await settle(() => stored().links.length === 4, 'saved')
    expect(stored().links[3].places).toEqual({ menu: 'label', signIn: 'icon' })
    await settle(() => row(3)?.textContent?.includes(tsl.row.places.signIn) === true, 'where it is')
  })

  it('lets a built-in one have no place', async () => {
    await open()
    await pickFromMenu(row(1), tsl.menu.edit)
    await settle(() => form() !== null, 'the dialog')
    await turnPlace(tsl.form.place.menu)
    await turnPlace(tsl.form.place.about)
    await save()
    await settle(() => stored().rev === 2, 'saved')
    expect(stored().links[1].places).toEqual({})
    await settle(() => row(1).textContent!.includes(tsl.row.signUpOnly), 'where it is')
  })

  it('offers the foot of the sidebar as an icon alone, with no look to choose, and says where it is', async () => {
    await open()
    await click(add())
    await settle(() => form() !== null, 'the dialog')
    expect(form()!.textContent).toContain(tsl.form.placeHelp.sidebar)
    await turnPlace(tsl.form.place.sidebar)
    expect(looks()).toHaveLength(0)
    const [zh, , address] = fields()
    await type(zh, '状态')
    await type(address, 'https://status.example.test/')
    await save()
    await settle(() => stored().links.length === 4, 'saved')
    expect(stored().links[3].places).toEqual({ menu: 'label', sidebar: 'icon' })
  })
})
