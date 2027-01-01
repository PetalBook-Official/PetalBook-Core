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
import { tfl } from '@/i18n/filter'
import { tgd } from '@/i18n/guide'
import { tp } from '@/i18n/publish'
import { byLabel, click, installDomShims, mount, pickFromMenu, settle, type, type FxMounted } from '@/testing/harness'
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
  await settle(() => dialog()?.querySelector('#publishing-site') !== null, 'the publishing panel')
}

describe('the publishing panel of a space', () => {
  it('is off to begin with; the settings are saved whole, with the slug checked in the page first', async () => {
    await open()
    expect(switches()[0].getAttribute('aria-checked')).toBe('false')
    // Off, the switches are all there is.
    expect(switches()).toHaveLength(2)
    expect(field('publishing-slug')).toBeNull()
    expect(button(a.save)).toBeUndefined()
    await click(switches()[0])
    expect(dialog().textContent).toContain(a.pagesEmpty)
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
    await click(field('publishing-folders'))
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
    // The address of the site stands above the list; a row shows what sets its own apart, and copies the whole.
    const row = (name: string) => [...dialog().querySelectorAll('li')].find((l) => l.textContent?.includes(name))
    expect(row('Second')!.querySelector('p')!.textContent).toBe('/second')
    expect(row('Second')!.querySelector('p')!.title).toMatch(/\/p\/handbook\/second$/)
    expect(row('Second')!.querySelector(`button[aria-label="${t.fmt.labeled(tp.menu.copy, 'Second')}"]`)).not.toBeNull()
    await pickFromMenu(row('Welcome'), a.unpublish)
    await settle(() => row('Welcome') === undefined, 'one page less')
    expect(m!.fx.data.spaces[0].pages[0].meta.publish).toBeUndefined()
  })

  it('says a space is taken down, and why, and shows a space that is only read', async () => {
    await open((d) => {
      const s = d.spaces[0]
      s.publishing.section = { ...s.publishing.section, site: true, slug: 'handbook' }
      s.publishing.takenDown = { at: Date.now(), reason: 'a complaint', by: 'site' }
      s.info.role = 'viewer'
      s.info.permissions = ['read']
    })
    await settle(() => dialog().textContent!.includes('a complaint'), 'the takedown')
    expect(dialog().textContent).toContain(a.takenDownBySite('a complaint'))
    expect(dialog().textContent).toContain(a.noManage)
    expect(field('publishing-slug').disabled).toBe(true)
    expect(button(a.save)).toBeUndefined()
  })

  const published = (manage: boolean, slug: string) => (d: any) => {
    const s = d.spaces[0]
    s.publishing.section = { ...s.publishing.section, site: slug !== '', slug }
    if (!manage) s.info.permissions = ['read']
  }
  const traffic = () => m!.requests.filter((r) => r.url.endsWith('/publishing/traffic'))
  const section = () => dialog().querySelector('[data-slot="own-traffic"]')

  it('shows the openings of the public pages to who manages a space with a public name', async () => {
    await open(published(true, 'handbook'))
    await settle(() => section()?.querySelector('[data-slot="site-figures"]') != null, 'the figures')
    expect(section()!.textContent).toContain(tp.traffic.owner.title)
    expect(section()!.querySelector('[data-slot="traffic-chart"]')).not.toBeNull()
    expect(section()!.textContent).not.toMatch(/visitor|访客/i)
    expect(traffic()).toHaveLength(1)
  })

  it('shows no openings without a public name', async () => {
    await open(published(true, ''))
    expect(section()).toBeNull()
    expect(traffic()).toHaveLength(0)
  })

  it('shows no openings to who does not manage the space', async () => {
    await open(published(false, 'handbook'))
    expect(section()).toBeNull()
    expect(traffic()).toHaveLength(0)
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

describe('the public name is checked while it is typed', () => {
  const nameRequests = () => m!.requests.filter((r) => r.method === 'GET' && r.url.includes('/publishing/name'))
  const withOther = (d: any) => {
    d.spaces[0].publishing.section = { ...d.spaces[0].publishing.section, site: true, slug: 'mine' }
    d.admin.otherSpaces.push({
      ...structuredClone(d.spaces[0]),
      info: { ...d.spaces[0].info, id: 'OTHER', name: 'Other' },
    })
    d.admin.otherSpaces[0].publishing.section = { ...d.spaces[0].publishing.section, site: true, slug: 'handbook' }
  }

  it('says taken, free, and the space’s own name, and holds the save back for a taken one', async () => {
    await open(withOther)
    await type(field('publishing-slug'), 'handbook')
    await settle(() => dialog().textContent!.includes(a.name.taken), 'the name is taken')
    expect(field('publishing-slug').getAttribute('aria-invalid')).toBe('true')
    await click(button(a.save))
    expect(puts()).toHaveLength(0)
    await type(field('publishing-slug'), 'free-name')
    await settle(() => dialog().textContent!.includes(a.name.available('free-name')), 'the name is free')
    expect(field('publishing-slug').getAttribute('aria-invalid')).not.toBe('true')
    const asked = nameRequests().length
    await type(field('publishing-slug'), 'mine')
    expect(dialog().textContent).toContain(a.name.current)
    expect(nameRequests()).toHaveLength(asked)
  })

  it('asks once the typing has stopped, and never for a name that cannot be one', async () => {
    await open(withOther)
    await type(field('publishing-slug'), 'ab')
    await type(field('publishing-slug'), 'abc')
    await type(field('publishing-slug'), 'abcd')
    await settle(() => dialog().textContent!.includes(a.name.available('abcd')), 'the answer')
    expect(nameRequests().map((r) => new URL(r.url, 'http://x').searchParams.get('name'))).toEqual(['abcd'])
    await type(field('publishing-slug'), 'bad name')
    expect(dialog().textContent).toContain(a.name.invalid)
    expect(nameRequests()).toHaveLength(1)
  })

  it('still lets the save have the last word when the name was taken in between', async () => {
    await open(withOther)
    await type(field('publishing-slug'), 'free-name')
    await settle(() => dialog().textContent!.includes(a.name.available('free-name')), 'the name is free')
    m!.fx.data.admin.otherSpaces[0].publishing.section.slug = 'free-name'
    await click(button(a.save))
    await settle(() => dialog().textContent!.includes(a.errors.slug_taken), 'the refusal')
  })
})

describe('the sections of the publishing panel', () => {
  it('shows only the switches while public pages are off, and Save only with a change', async () => {
    await open()
    expect(switches()).toHaveLength(2)
    expect(field('publishing-slug')).toBeNull()
    expect(button(a.save)).toBeUndefined()
    await click(switches()[0])
    await settle(() => field('publishing-slug') !== null, 'the settings')
    expect(button(a.save)).toBeDefined()
    await click(switches()[0])
    await settle(() => field('publishing-slug') === null && button(a.save) === undefined, 'gone again')
  })
})

describe('the setup guide of GitHub Pages', () => {
  const stepNow = () => dialog().querySelector('li[aria-current="step"]')
  const mark = (ghSwitchIndex = 1) => switches()[ghSwitchIndex]

  it('walks through the repository, the branch and the domain, with the DNS record to copy, then saves', async () => {
    await open()
    await click(mark())
    expect(stepNow()!.textContent).toContain(a.github.guide.via.title)
    // The way in is told, and the app is the one that is chosen.
    await click(button(tgd.next))
    expect(stepNow()!.textContent).toContain(a.github.guide.repo.title)
    const create = stepNow()!.querySelector<HTMLAnchorElement>('a[href="https://github.com/new"]')!
    expect(create.target).toBe('_blank')
    expect(button(tgd.next)!.disabled).toBe(true)
    await type(field('publishing-github-repo'), 'tang/site')
    expect(button(tgd.next)!.disabled).toBe(false)
    await click(button(tgd.next))
    expect(stepNow()!.textContent).toContain(a.github.guide.branch.title)
    expect(
      stepNow()!.querySelector<HTMLAnchorElement>('a[href="https://github.com/tang/site/settings/pages"]'),
    ).not.toBeNull()
    await click(button(tgd.next))
    expect(stepNow()!.textContent).toContain(a.github.guide.domain.title)
    await type(field('publishing-github-domain'), 'Docs.Example.com')
    // A subdomain is a CNAME, and its host is the label to write at the provider, not the whole domain.
    const copyOf = (label: string) => stepNow()!.querySelector(`[aria-label="${tgd.copyOf(label)}"]`)
    expect(copyOf(a.github.guide.domain.host)!.closest('li')!.textContent).toContain('docs')
    expect(copyOf(a.github.guide.domain.host)!.closest('li')!.textContent).not.toContain('docs.example.com')
    expect(stepNow()!.textContent).toContain('tang.github.io')
    expect(stepNow()!.textContent).not.toContain('185.199.108.153')
    await click(button(tgd.next))
    expect(stepNow()!.textContent).toContain(a.github.guide.save.title)
    await click(button(a.github.guide.save.action))
    await settle(() => puts().length === 1, 'the save')
    expect(body(0).githubPages).toEqual({
      repository: 'tang/site',
      branch: 'gh-pages',
      via: 'app',
      domain: 'docs.example.com',
    })
  })

  it('asks for A records, not a CNAME, for a domain without a subdomain', async () => {
    await open()
    await click(mark())
    await click(button(tgd.next))
    await type(field('publishing-github-repo'), 'tang/site')
    await click(button(tgd.next))
    await click(button(tgd.next))
    await type(field('publishing-github-domain'), 'example.com')
    const text = stepNow()!.textContent!
    for (const ip of ['185.199.108.153', '185.199.109.153', '185.199.110.153', '185.199.111.153'])
      expect(text).toContain(ip)
    expect(text).toContain(a.github.guide.domain.apex)
    expect(text).not.toContain('tang.github.io')
    expect(
      stepNow()!
        .querySelector(`[aria-label="${tgd.copyOf(a.github.guide.domain.host)}"]`)!
        .closest('li')!.textContent,
    ).toContain('@')
  })

  it('shows the plain form for a target that is set up, and the guide is one click away', async () => {
    await open((d) => {
      const s = d.spaces[0]
      s.publishing.section = {
        ...s.publishing.section,
        githubPages: { repository: 'tang/site', branch: 'gh-pages', via: 'app', domain: null },
      }
    })
    expect(field('publishing-github-repo').value).toBe('tang/site')
    expect(stepNow()).toBeNull()
    await click(button(tgd.useGuide))
    expect(stepNow()).not.toBeNull()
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
    expect(d.to).toBe('/settings/publishing?space=SP1')
  })

  it('a push that keeps failing leads there too', () => {
    const d = describeNotification({
      id: 'N2',
      kind: 'publishing_failed',
      ref: 'SP1',
      payload: { space: 'Tang', target: 'github', error: 'denied' },
      read: false,
      created: '2026-12-10T00:00:00Z',
    } as never)
    expect(d.to).toBe('/settings/publishing?space=SP1')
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
    await settle(() => rowOf('团队空间').textContent!.includes(tp.admin.badgeBySite), 'the badge')
    await openMenu()
    await click(item(tp.admin.lift)!)
    await settle(
      () => m!.fx.data.spaces.find((s) => s.info.name === '团队空间')!.publishing.takenDown === null,
      'lifted',
    )
    void t
  })
})

describe('the GitHub Pages part of the publishing panel', () => {
  const g = a.github
  const posts = () =>
    m!.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/publishing/github-pages/publish'))
  const ghSwitch = () => switches()[1]

  it('saves a target with its checks, and shows the status and the address GitHub gives', async () => {
    await open()
    expect(ghSwitch().getAttribute('aria-checked')).toBe('false')
    expect(field('publishing-github-repo')).toBeNull()
    await click(ghSwitch())
    await click(button(tgd.advanced))
    await click(button(a.save))
    expect(dialog().textContent).toContain(g.repositoryInvalid)
    expect(puts()).toHaveLength(0)
    await type(field('publishing-github-repo'), 'tang/site')
    await type(field('publishing-github-domain'), 'not a host')
    await click(button(a.save))
    expect(dialog().textContent).toContain(g.domainInvalid)
    await type(field('publishing-github-domain'), 'Docs.Example.com')
    await click(button(a.save))
    await settle(() => puts().length === 1, 'the save')
    expect(body(0).githubPages).toEqual({
      repository: 'tang/site',
      branch: 'gh-pages',
      via: 'app',
      domain: 'docs.example.com',
    })
    await settle(() => dialog().textContent!.includes('https://docs.example.com/'), 'the site address')
    expect(dialog().textContent).toContain(g.state.idle)
    expect(dialog().textContent).toContain(g.removal)
  })

  it('says why a repository cannot be used, and keeps nothing', async () => {
    await open()
    await click(ghSwitch())
    await click(button(tgd.advanced))
    await type(field('publishing-github-repo'), 'tang/missing-repo')
    await click(button(a.save))
    await settle(() => dialog().textContent!.includes(g.reasons.not_found), 'the reason')
    expect(m!.fx.data.spaces[0].publishing.section.githubPages).toBeNull()
  })

  it('shows the note when GitHub’s Pages setting is not on, and pushes now on request', async () => {
    await open((d) => {
      const s = d.spaces[0]
      s.publishing.section = {
        ...s.publishing.section,
        githubPages: { repository: 'tang/nopages', branch: 'gh-pages', via: 'user', domain: null },
      }
      s.publishing.gh = {
        pushedAt: Date.now() - 60_000,
        files: 4,
        error: {
          code: 'unavailable',
          message: 'GitHub could not be reached',
          since: Date.now() - 3_600_000,
          attempts: 3,
        },
      }
    })
    await settle(() => dialog().textContent!.includes(g.pagesOff), 'the note')
    expect(dialog().textContent).toContain('GitHub could not be reached')
    expect(dialog().textContent).toContain(g.lastPush('', 4).split(',')[1] ?? '')
    await click(button(g.publishNow))
    await settle(() => posts().length === 1, 'the push request')
  })

  it('names what was left out and why, and says a removed page stays in the history', async () => {
    await open((d) => {
      const s = d.spaces[0]
      s.publishing.section = {
        ...s.publishing.section,
        githubPages: { repository: 'tang/site', branch: 'gh-pages', via: 'app', domain: null },
      }
      s.publishing.gh = {
        pushedAt: Date.now(),
        files: 2,
        notPublished: [
          { path: 'foo/index.html', reason: 'taken', id: '01PAGEAAAA', title: 'Foo' },
          { path: 'CNAME', reason: 'changed', id: '', title: '' },
          { path: 'assets/tea.png', reason: 'missing', id: '', title: '' },
          { path: 'assets/cup.png', reason: 'unavailable', id: '', title: '' },
        ],
      }
    })
    await settle(() => dialog().textContent!.includes(g.notPublished), 'the list')
    expect(dialog().textContent).toContain('foo/index.html')
    expect(dialog().textContent).toContain(g.leftOut.taken)
    expect(dialog().textContent).toContain(g.leftOut.changed)
    expect(dialog().textContent).toContain(g.leftOut.missing)
    expect(dialog().textContent).toContain(g.leftOut.unavailable)
    expect(dialog().textContent).toContain(g.removal)
  })

  it('shows the state to those who only read, with nothing to press', async () => {
    await open((d) => {
      const s = d.spaces[0]
      s.publishing.section = {
        ...s.publishing.section,
        githubPages: { repository: 'tang/site', branch: 'gh-pages', via: 'app', domain: null },
      }
      s.publishing.gh = { pushedAt: Date.now(), files: 2 }
      s.info.role = 'viewer'
      s.info.permissions = ['read']
    })
    await settle(() => dialog().textContent!.includes('https://tang.github.io/site/'), 'the address')
    expect(button(g.publishNow)).toBeUndefined()
  })
})

describe('the word filter and public pages', () => {
  // A public site with one page the filter refuses now. The words are the mock's invented ones.
  const withheld = (d: any) => {
    const s = d.spaces[0]
    s.publishing.section = { ...s.publishing.section, site: true, slug: 'handbook', title: 'Notes zzrefuse' }
    s.pages.push({ ...page('01FPHELD01', 'Spring', { publish: true }), body: 'It says zzrefuse here.' })
    s.publishing.order.push('01FPHELD01')
  }
  const list = () => dialog().querySelector<HTMLElement>('#withheld-pages')?.closest('section') ?? dialog()
  const rowOf = (title: string) => [...list().querySelectorAll('li')].find((li) => li.textContent?.includes(title))

  it('lists what is not shown with its words, says why on checking again, and shows it once mended', async () => {
    await open(withheld)
    await settle(() => rowOf('Spring') !== undefined, 'the withheld page')
    expect(dialog().textContent).toContain(tfl.withheld.contains('zzrefuse'))
    expect(dialog().textContent).toContain(tfl.withheld.publicTitle('zzrefuse'))
    await pickFromMenu(rowOf('Spring'), tfl.withheld.checkAgain)
    await settle(() => document.querySelector('[data-slot="refused-notice"] mark') !== null, 'the refusal')
    expect(document.querySelector('[data-slot="refused-notice"] mark')!.textContent).toContain('zzrefuse')
    const toPage = [...document.querySelectorAll('a')].find((l) => l.textContent?.trim() === tfl.refused.open)
    expect(toPage?.getAttribute('href')).toContain('01FPHELD01')
    await click([...document.querySelectorAll('button')].findLast((b) => b.textContent?.trim() === t.common.close))
    m!.fx.data.spaces[0].pages.find((p) => p.id === '01FPHELD01')!.body = 'Mended.'
    await pickFromMenu(rowOf('Spring'), tfl.withheld.checkAgain)
    await settle(() => !dialog().textContent!.includes(tfl.withheld.title), 'shown again')
  })

  it('says at its field that a public title is refused', async () => {
    await open()
    await click(switches()[0])
    await type(field('publishing-slug'), 'handbook')
    await type(field('publishing-title-field'), 'Zzrefuse notes')
    await click(button(a.save))
    await settle(() => field('publishing-title-field').getAttribute('aria-invalid') === 'true', 'the refusal')
    expect(m!.fx.data.spaces[0].publishing.section.site).toBe(false)
  })
})

describe('the notice of pages that are not shown', () => {
  it('names the first page, counts the rest and leads to the publishing settings', () => {
    const d = describeNotification({
      id: 'N3',
      kind: 'publishing_withheld',
      ref: 'SP1',
      payload: { space: 'Tang', page: 'P1', title: 'Spring', words: ['zzrefuse'], count: 3 },
      read: false,
      created: '2026-12-10T00:00:00Z',
    } as never)
    expect(d.title).toContain('Spring')
    expect(d.title).toContain('3')
    expect(d.body).toContain('zzrefuse')
    expect(d.to).toBe('/settings/publishing?space=SP1')
  })
})
