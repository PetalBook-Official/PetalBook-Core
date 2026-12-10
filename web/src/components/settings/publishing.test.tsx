// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { sharedSpace } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { AdminGate } from '@/components/admin/AdminGate'
import { describeNotification } from '@/components/notifications/notifyText'
import { t } from '@/i18n'
import { ta } from '@/i18n/admin'
import { tp } from '@/i18n/publish'
import { byLabel, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// Public pages (docs/api.md, "Public pages"): the space's publishing panel, the page menu's switch, the marker in lists,
// and an administrator's takedown. The mock keeps what the server keeps.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  toast.dismiss()
  await m?.unmount()
  m = undefined
})

const a = tp.panel
const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
  </Routes>
)
const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')!
const field = (id: string) => dialog().querySelector<HTMLInputElement>(`#${id}`)!
// The switches of the form, in order: the target, the folders and the search engines.
const switches = () => [...dialog().querySelectorAll<HTMLElement>('[role="switch"]')]
const button = (label: string) => [...dialog().querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.endsWith('/publishing'))
const body = (n: number) => JSON.parse(puts()[n].body!) as Record<string, unknown>

const page = (id: string, title: string, meta: Record<string, unknown> = {}) => ({
  id,
  folder: '',
  file: `${title}.md`,
  meta: { id, title, ...meta },
  body: `${title} text`,
  updated: Date.now(),
})

const open = async (data?: (d: any) => void) => {
  m = await mount(routes, {
    entries: ['/settings/publishing'],
    signIn: true,
    fixtures: { mode: 'accounts', ...(data ? { data } : {}) },
  })
  await settle(() => dialog()?.querySelector('#publishing-slug') !== null, 'the publishing panel')
}

describe('the publishing panel of a space', () => {
  it('is off to begin with; the settings are saved whole, with the slug checked in the page first', async () => {
    await open()
    expect(switches()[0].getAttribute('aria-checked')).toBe('false')
    expect(dialog().textContent).toContain(a.pagesEmpty)
    await click(switches()[0])
    // A space with no name cannot serve: said before any request.
    await click(button(a.save))
    expect(dialog().textContent).toContain(a.slugRequired)
    expect(puts()).toHaveLength(0)
    await type(field('publishing-slug'), 'Bad Name')
    await click(button(a.save))
    expect(dialog().textContent).toContain(a.slugInvalid)
    expect(puts()).toHaveLength(0)
    await type(field('publishing-slug'), 'handbook')
    await type(field('publishing-title-field'), 'Team handbook')
    await type(field('publishing-fields'), 'tags, author, tags')
    await click(switches()[1])
    await click(button(a.save))
    await settle(() => puts().length === 1, 'the save')
    expect(body(0)).toEqual({
      site: true,
      githubPages: null,
      slug: 'handbook',
      title: 'Team handbook',
      home: null,
      fields: ['tags', 'author'],
      showFolders: true,
      index: false,
      theme: 'default',
    })
    await settle(() => dialog().textContent!.includes('/p/handbook/'), 'the address')
  })

  it('lists the public pages, with the address of each, and unpublishes one', async () => {
    await open((d) => {
      const s = d.spaces[0]
      s.pages = [page('01PAGEAAAA', 'Welcome', { publish: true }), page('01PAGEBBBB', 'Second', { publish: true })]
      s.publishing.section = { ...s.publishing.section, site: true, slug: 'handbook' }
      s.publishing.order = ['01PAGEAAAA', '01PAGEBBBB']
    })
    await settle(() => dialog().textContent!.includes('Second'), 'the list')
    expect(dialog().textContent).toContain('/p/handbook/welcome')
    expect(dialog().textContent).toContain('/p/handbook/second')
    const unpublish = [...dialog().querySelectorAll('button')].filter((b) => b.textContent?.trim() === a.unpublish)
    expect(unpublish).toHaveLength(2)
    await click(unpublish[0])
    await settle(() => !dialog().textContent!.includes('/p/handbook/welcome'), 'one page less')
    expect(m!.fx.data.spaces[0].pages[0].meta.publish).toBeUndefined()
  })

  it('says a space is taken down, and why, and shows a space that is only read', async () => {
    await open((d) => {
      const s = d.spaces[0]
      s.publishing.section = { ...s.publishing.section, site: true, slug: 'handbook' }
      s.publishing.takenDown = { at: Date.now(), reason: 'a complaint' }
      s.info.role = 'viewer'
      s.info.permissions = ['read']
    })
    await settle(() => dialog().textContent!.includes('a complaint'), 'the takedown')
    expect(dialog().textContent).toContain(a.takenDown('a complaint'))
    expect(dialog().textContent).toContain(a.noManage)
    expect(field('publishing-slug').disabled).toBe(true)
    expect(button(a.save)).toBeUndefined()
  })

  it('says how many public pages could not be stored', async () => {
    await open((d) => void (d.spaces[0].publishing.notPublished = 2))
    await settle(() => dialog().textContent!.includes(a.notPublished(2)), 'the count')
  })

  it('cannot turn the target on where the administrators turned it off', async () => {
    await open((d) => void (d.spaces[0].publishing.targets.site = false))
    expect(dialog().textContent).toContain(a.targetOff)
    expect(switches()[0].getAttribute('aria-checked')).toBe('false')
    expect(
      field('publishing-site').hasAttribute('disabled') || field('publishing-site').dataset.disabled !== undefined,
    ).toBe(true)
  })

  it('shows what the server refuses in plain words (the name is taken)', async () => {
    await open((d) => {
      d.spaces[0].publishing.section.slug = ''
      d.admin.otherSpaces.push({
        ...structuredClone(d.spaces[0]),
        info: { ...d.spaces[0].info, id: 'OTHER', name: 'Other' },
      })
      d.admin.otherSpaces[0].publishing.section = { ...d.spaces[0].publishing.section, site: true, slug: 'handbook' }
    })
    await click(switches()[0])
    await type(field('publishing-slug'), 'handbook')
    await click(button(a.save))
    await settle(() => dialog().textContent!.includes(a.errors.slug_taken), 'the refusal')
  })
})

describe('the notices of public pages', () => {
  it('the takedown leads to the space’s publishing settings and says why', () => {
    const d = describeNotification({
      id: 'N1',
      kind: 'publishing_taken_down',
      ref: 'SP1',
      payload: { space: 'Tang', reason: 'a complaint' },
      read: false,
      created: '2026-12-10T00:00:00Z',
    } as never)
    expect(d.title).toBe(tp.notify.takenDown.title('Tang'))
    expect(d.body).toBe(tp.notify.takenDown.body('a complaint'))
    expect(d.to).toBe('/s/SP1/settings/publishing')
  })
})

describe('the administration takes public pages down', () => {
  const adminRoutes = (
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>
    </SidebarProvider>
  )
  const rowOf = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('tbody tr[data-space]')].find((r) =>
      r.querySelector('th')?.textContent?.includes(name),
    )!
  const item = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].findLast((e) => e.textContent?.trim() === label)

  it('asks for the reason, shows the space as taken down, and lifts it', async () => {
    m = await mount(adminRoutes, {
      entries: ['/admin/spaces'],
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          const s = sharedSpace(d, 'owner', '团队空间')
          s.publishing.section = { ...s.publishing.section, site: true, slug: 'team' }
        },
      },
    })
    await settle(() => document.querySelector('tbody tr[data-space]') !== null, 'the list')
    const openMenu = async () => {
      await click(byLabel(ta.spaces.moreFor('团队空间')))
      await settle(() => item(tp.admin.action) !== undefined || item(tp.admin.lift) !== undefined, 'the menu')
    }
    await openMenu()
    expect(rowOf('团队空间')).toBeDefined()
    await click(item(tp.admin.action)!)
    await settle(() => document.querySelector('#takedown-reason') !== null, 'the dialog')
    const submit = () =>
      [...document.querySelectorAll('[role="dialog"] button')].find(
        (b) => b.textContent?.trim() === tp.admin.confirm,
      ) as HTMLButtonElement
    expect(submit().disabled).toBe(true)
    await type(document.querySelector('#takedown-reason') as HTMLInputElement, 'a complaint')
    await click(submit())
    await settle(
      () => m!.fx.data.spaces.find((s) => s.info.name === '团队空间')!.publishing.takenDown !== null,
      'the takedown',
    )
    expect(
      m!.requests.some(
        (r) => r.method === 'POST' && r.url.endsWith('/publishing/takedown') && r.body === '{"reason":"a complaint"}',
      ),
    ).toBe(true)
    await settle(() => rowOf('团队空间').textContent!.includes(tp.admin.badge), 'the badge')
    await openMenu()
    await click(item(tp.admin.lift)!)
    await settle(
      () => m!.fx.data.spaces.find((s) => s.info.name === '团队空间')!.publishing.takenDown === null,
      'lifted',
    )
    void t
  })
})
