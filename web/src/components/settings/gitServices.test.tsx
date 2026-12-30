// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { SETTING_DEFS } from '@/api/fixtures/data/settingDefs'
import type { Remote, RemoteHost } from '@/api/types'
import { apiErrorsEn } from '@/i18n/apiErrors/en-US'
import { apiErrorsZhCN } from '@/i18n/apiErrors/zh-CN'
import { t } from '@/i18n'
import { tgs } from '@/i18n/gitServices'
import { tgd } from '@/i18n/guide'
import { byText, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { ConnectForm } from './ConnectForm'

// Which Git services a site accepts is said by the address, from what the server says (docs/api.md, `remoteHosts`).

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const text = () => document.body.textContent ?? ''
const field = () => document.querySelector<HTMLInputElement>('input[inputmode="url"]')!
const radio = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((b) => b.textContent === label)!

async function open(hosts: RemoteHost[] | undefined, plain = true, existing: Remote | null = null) {
  m = await mount(
    <ConnectForm
      space="default"
      existing={existing}
      typed={null}
      onTyped={() => {}}
      onRefused={() => {}}
      onDone={() => {}}
    />,
    {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          d.area.connections.remoteHosts = hosts
        },
      },
    },
  )
  await settle(
    () => text().includes(hosts ? (hosts[0].host === '*' ? tgs.any : tgs.accepted) : tgs.unknown),
    'the hosts',
  )
  if (!plain) return
  await click(byText('button', tgd.advanced))
  await settle(() => !!field(), 'the plain form')
}

const services = () =>
  [...document.querySelectorAll('[data-slot="accepted-services"] li')].map((li) => [
    li.textContent,
    li.querySelector('[data-brand]')?.getAttribute('data-brand') ?? '',
  ])

describe('the services named', () => {
  it('are those of the setting, by name, with the marks there are', async () => {
    await open([
      { host: 'github.com' },
      { host: 'gitlab.com' },
      { host: 'codeberg.org' },
      { host: 'bitbucket.org' },
      { host: 'git.example.org' },
    ])
    expect(services()).toEqual([
      ['GitHub', 'github'],
      ['GitLab', 'gitlab'],
      ['Codeberg', 'codeberg'],
      ['Bitbucket', ''],
      ['git.example.org', ''],
    ])
  })
  it('mark a host that keeps a complete copy, so it does not look like the others', async () => {
    await open([{ host: 'github.com' }, { host: 'git.sr.ht' }, { host: 'git.example.org', partialSync: 'no' }])
    expect(services()).toEqual([
      ['GitHub', 'github'],
      [`git.sr.ht${tgs.fullMark}`, ''],
      [`git.example.org${tgs.fullMark}`, ''],
    ])
  })
  it('are named in the first step of the guide too', async () => {
    await open([{ host: 'gitlab.com' }], false)
    expect(services()).toEqual([['GitLab', 'gitlab']])
    // No link to make a repository where the site would not take it.
    expect(document.querySelector('a[href="https://github.com/new"]')).toBeNull()
  })
  it('are any server with *', async () => {
    await open([{ host: '*' }])
    expect(text()).toContain(tgs.any)
    expect(services()).toEqual([])
  })
  it('are not claimed by a server that does not say', async () => {
    await open(undefined)
    expect(text()).toContain(tgs.unknown)
    expect(text()).not.toContain(tgs.accepted)
    await type(field(), 'git@anything.test:a/b.git')
    expect(text()).not.toContain(tgs.refused('anything.test'))
  })
})

describe('the marks and their place', () => {
  it('give a host without a brand mark the mark of a repository, so that none stands bare', async () => {
    await open([{ host: 'github.com' }, { host: 'bitbucket.org' }, { host: 'git.example.org' }])
    for (const li of document.querySelectorAll('[data-slot="accepted-services"] li'))
      expect(li.querySelector('svg')).not.toBeNull()
  })
  it('put the names on a line of their own under the words that lead them', async () => {
    await open([{ host: 'github.com' }])
    const box = document.querySelector('[data-slot="accepted-services"]')!
    expect(box.className).toContain('flex-col')
    expect(box.firstElementChild!.textContent).toBe(tgs.accepted)
    expect(box.querySelector('ul')!.className).toContain('flex-wrap')
    expect(box.querySelector('ul')!.className).not.toContain('contents')
  })
})

describe('an address while it is typed', () => {
  it('says at the field that the host is not accepted', async () => {
    await open([{ host: 'github.com' }])
    await type(field(), 'git@gitlab.com')
    expect(field().getAttribute('aria-invalid')).toBeNull()
    await type(field(), 'git@gitlab.com:a/b.git')
    expect(field().getAttribute('aria-invalid')).toBe('true')
    expect(text()).toContain(tgs.refused('gitlab.com'))
    await type(field(), 'git@github.com:a/b.git')
    expect(field().getAttribute('aria-invalid')).toBeNull()
  })
  it('says that a complete copy is kept where the host cannot send contents on demand', async () => {
    await open([{ host: 'github.com' }, { host: 'git.example.org', partialSync: 'no' }])
    await type(field(), 'https://git.example.org/a/b.git')
    expect(text()).toContain(tgs.full('git.example.org'))
    await type(field(), 'https://github.com/a/b.git')
    expect(text()).not.toContain(tgs.full('github.com'))
  })
  it('does not say it of the host the space is connected to, whose settings may be changed', async () => {
    await open(
      [
        { host: 'git.example.org', partialSync: 'no' },
        { host: 'git.other.org', partialSync: 'no' },
      ],
      false,
      {
        url: 'https://git.example.org/a/b.git',
        branch: 'main',
        provider: 'git',
        state: 'ok',
        error: '',
        errorCode: '',
        rewritten: null,
        credential: { type: 'token', username: 'me' },
      },
    )
    await settle(() => !!field(), 'the form of the connection')
    expect(text()).not.toContain(tgs.full('git.example.org'))
    await type(field(), 'https://git.example.org/a/other.git')
    expect(text()).not.toContain(tgs.full('git.example.org'))
    // Another host is a new connection.
    await type(field(), 'https://git.other.org/a/b.git')
    expect(text()).toContain(tgs.full('git.other.org'))
  })
  it('says it of sourcehut under *', async () => {
    await open([{ host: '*' }])
    await type(field(), 'git@git.sr.ht:~a/b')
    expect(text()).toContain(tgs.full('git.sr.ht'))
  })
})

describe('the way of connecting', () => {
  it('is the shared control, with a line that says where it works', async () => {
    await open([{ host: 'github.com' }, { host: 'bitbucket.org' }])
    const group = document.querySelector(`[role="radiogroup"][aria-label="${t.remote.credential}"]`)!
    expect(group.getAttribute('data-slot')).toBe('segmented')
    await click(radio(t.remote.ssh))
    expect(text()).toContain(tgs.ssh('GitHub'))
    expect(text()).toContain(tgs.readOnlyKeys)
    await click(radio(t.remote.token))
    expect(text()).toContain(tgs.token(['GitHub', 'Bitbucket'].join(tgs.join)))
    expect(text()).not.toContain(tgs.readOnlyKeys)
  })
  it('does not name Bitbucket where the site does not take it', async () => {
    await open([{ host: 'gitlab.com' }])
    await click(radio(t.remote.ssh))
    expect(text()).toContain(tgs.ssh('GitLab'))
    expect(text()).not.toContain('Bitbucket')
  })
})

describe('a host that cannot send contents on demand', () => {
  it('is refused unless the administrator allows it, which is the default of the setting', () => {
    const def = SETTING_DEFS.find((d) => d.key === 'storage.partial.unsupported')!
    expect(def.site.value).toBe('refuse')
  })
  it('is refused in words that give the reason and who can allow it', () => {
    const say = apiErrorsZhCN.partial_unsupported as (p: { host?: string }) => string
    expect(say({ host: 'git.example.org' })).toContain('按需获取')
    expect(say({ host: 'git.example.org' })).toContain('管理员可以允许')
    const en = apiErrorsEn.partial_unsupported as (p: { host?: string }) => string
    expect(en({ host: 'git.example.org' })).toContain('on demand')
    expect(en({ host: 'git.example.org' })).toContain('administrator')
  })
})
