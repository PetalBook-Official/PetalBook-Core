// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { sceneOfOwnSpaces } from '@/api/fixtures/data/ownMoves'
import { ownMovesKey } from '@/api/ownMoves'
import type { FixtureData } from '@/api/fixtures/data/model'
import { githubProvider } from '@/api/fixtures/data/connections'
import { githubInstallations, githubProviderMore } from '@/api/fixtures/data/connections'
import { HOME_TENANT, adoptCurrentTenantId } from '@/lib/currentTenant'
import { addTenant } from '@/testing/adminScene'
import { click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import { scrollFadeDownClass } from '@/components/ui/scroll-fade'
import { tor } from '@/i18n/ownRepo'
import { longDate } from '@/lib/time'
import { OwnMovesCard } from './OwnMovesCard'

// Moving several spaces to one's own repositories, from Home, against the fixture server.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  adoptCurrentTenantId(null)
})

const card = () => document.querySelector<HTMLElement>('[data-slot="own-moves"]')
const list = () => document.querySelector<HTMLElement>('[data-slot="move-list"]')
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="move-space"]')]
const moves = () => [...document.querySelectorAll<HTMLElement>('[data-slot="move"]')]
const button = (label: string, root: ParentNode = document.body) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const started = () =>
  m!.requests
    .filter((r) => r.method === 'POST' && r.url === '/api/account/storage/moves')
    .map((r) => JSON.parse(r.body!))

// The person connected to GitHub, with `count` spaces that have a last day.
const scene = (count: number, change?: (d: FixtureData) => void) => (d: FixtureData) => {
  githubProvider(d, 'connected')
  githubInstallations(d)
  sceneOfOwnSpaces(d, count, Date.now())
  change?.(d)
}
async function open(count = 3, change?: (d: FixtureData) => void) {
  m = await mount(<OwnMovesCard />, { signIn: true, fixtures: { mode: 'accounts', data: scene(count, change) } })
  await settle(() => card() !== null, 'the card')
}
async function openList() {
  await click(button(tor.move.home.start)!)
  await settle(() => rows().length > 0, 'the list')
}
const startButton = (n: number, assetsOnly = false) => button(tor.move.start(n, assetsOnly))!
// The proposed name is text; pressed, it is a field.
async function rename(row: HTMLElement, to: string) {
  await click(row.querySelector<HTMLButtonElement>('[data-slot="repo-name"] button'))
  await type(row.querySelector<HTMLInputElement>('input:not([type="checkbox"])')!, to)
}
const ready = (n: number) => settle(() => !!startButton(n) && !startButton(n).disabled, 'an account to move to')

describe('moving several spaces', () => {
  const asksOwn = () => m!.requests.filter((r) => r.url.startsWith('/api/account/storage/'))
  const quiet = () => act(async () => void (await new Promise((r) => setTimeout(r, 80))))

  it('asks nothing while no space carries a notice', async () => {
    m = await mount(<OwnMovesCard />, { signIn: true, fixtures: { mode: 'accounts' } })
    await settle(() => m!.requests.some((r) => r.url === '/api/spaces'), 'the spaces')
    await quiet()
    expect(card()).toBeNull()
    expect(asksOwn()).toEqual([])
  })

  it('asks nothing in a session for one organization', async () => {
    m = await mount(<OwnMovesCard />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: scene(2) },
      // Signing in makes a full session: it is made a scoped one after that.
      entries: (server) => {
        server.data.auth.scoped = '0000000001'
        return ['/']
      },
    })
    await settle(() => m!.requests.some((r) => r.url === '/api/spaces'), 'the spaces')
    await quiet()
    expect(asksOwn()).toEqual([])
  })

  // In an organization only its spaces are loaded, and none of them is the person's own.
  const inOrganization = (d?: (d: FixtureData) => void) =>
    mount(<OwnMovesCard />, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (data) => {
          d?.(data)
          const org = addTenant(data, 'acme', 'Acme')
          const userId = data.auth.users[0]!.id
          const joined = '2026-11-01T09:00:00Z'
          data.admin.members[org.id] = [
            { userId, role: 'member', via: 'invite', state: 'active', emergency: false, joined },
          ]
          adoptCurrentTenantId(org.id)
        },
      },
    })
  const sessions = () => m!.requests.filter((r) => r.url === '/api/session')

  it('shows the card where no loaded space carries a notice, and takes it away when the moves end', async () => {
    m = await inOrganization(scene(3))
    await settle(() => card() !== null, 'the card')
    await openList()
    await posted(3)
    const read = sessions().length
    for (const move of m!.fx.data.area.own.moves) move.since -= 60_000
    await m!.qc.invalidateQueries({ queryKey: ownMovesKey })
    await settle(() => sessions().length > read, 'the session read again')
    await click(button(tor.move.close)!)
    await settle(() => card() === null, 'the card gone')
    const asked = asksOwn().length
    await quiet()
    expect(asksOwn()).toHaveLength(asked)
  })

  it('keeps no card, and asks once, when what the session says is no longer so', async () => {
    m = await mount(<OwnMovesCard />, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (server) => {
        const session = server.call('GET', '/api/session').body
        server.reply('GET', '/api/session', { ...session, user: { ...session.user, storageDue: { required: 'any' } } })
        return ['/']
      },
    })
    await settle(() => asksOwn().length > 0, 'the summary')
    await quiet()
    expect(card()).toBeNull()
    expect(asksOwn().map((r) => r.url)).toEqual(['/api/account/storage/spaces?due=1&limit=50'])
  })

  it("offers the person's own accounts in an organization, and asks for them as the personal home", async () => {
    m = await inOrganization(scene(2))
    await settle(() => card() !== null, 'the card')
    await openList()
    await ready(2)
    const select = list()!.querySelector('select')!
    expect([...select.options].map((o) => o.textContent)).toContain('tang-gh')
    expect([...select.options].map((o) => o.textContent)).not.toContain('acme')
    await posted(2)
    const places = m!.requests.filter((r) => r.url.startsWith('/api/account/links') || r.method === 'POST')
    const home = places.filter((r) => r.url !== '/api/login')
    expect(home.length).toBeGreaterThan(2)
    expect(new Set(home.map((r) => r.tenant))).toEqual(new Set([HOME_TENANT]))
  })

  it('opens the connections of a space of the home from an organization, not of the space open there', async () => {
    m = await inOrganization((d) => {
      githubProvider(d, 'app')
      sceneOfOwnSpaces(d, 2, Date.now())
    })
    await settle(() => card() !== null, 'the card')
    await openList()
    await settle(() => !!button(tor.move.connect('GitHub')), 'the connect button')
    await click(button(tor.move.connect('GitHub'))!)
    await settle(() => locationText() !== '/', 'the settings')
    expect(locationText()).toMatch(/^\/settings\/connections\?space=01FOWN00[12]0$/)
  })

  it('takes the platform the session names where no notice does', async () => {
    m = await inOrganization(
      scene(2, (d) => {
        corp(d)
        d.admin.settings.find((x) => x.key === 'storage.remotes.require')!.site.value = 'corp'
      }),
    )
    await settle(() => card() !== null, 'the card')
    await openList()
    await ready(2)
    expect((await posted(2))[0].target).toMatchObject({ provider: 'corp' })
  })

  it('starts all hundred, every one chosen, without loading them one by one', async () => {
    await open(100)
    expect(card()!.textContent).toContain(tor.move.home.title(100, false))
    await openList()
    expect(rows()).toHaveLength(50)
    expect(rows().every((r) => r.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked)).toBe(true)
    await ready(100)
    await click(startButton(100))
    await settle(() => started().length === 1, 'the start')
    expect(started()[0]).toMatchObject({
      all: true,
      due: true,
      what: ['notes', 'assets'],
      target: { provider: 'github' },
    })
    await settle(() => moves().length > 0, 'the progress')
  })

  it('sends the chosen ones by id, with the names that were changed', async () => {
    await open(3)
    await openList()
    await ready(3)
    const [first, second, third] = rows()
    await rename(second!, 'my-notes')
    await click(third!.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    await click(startButton(2))
    await settle(() => started().length === 1, 'the start')
    expect(started()[0].all).toBeUndefined()
    expect(started()[0].spaces).toEqual([{ id: first!.dataset.space }, { id: second!.dataset.space, name: 'my-notes' }])
  })

  it('speaks only of attachments when only they are asked for', async () => {
    await open(3, (d) => {
      for (const rec of Object.values(d.area.own.spaces)) delete rec.deadline
    })
    expect(card()!.textContent).toContain(tor.move.home.title(3, true))
    await openList()
    await settle(() => !!startButton(3, true) && !startButton(3, true).disabled, 'an account')
    await click(startButton(3, true))
    await settle(() => started().length === 1, 'the start')
    expect(started()[0].what).toEqual(['assets'])
  })

  it('offers to connect instead of moving while no platform is connected', async () => {
    m = await mount(<OwnMovesCard />, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          githubProvider(d, 'app')
          sceneOfOwnSpaces(d, 3, Date.now())
        },
      },
    })
    await settle(() => card() !== null, 'the card')
    await openList()
    await settle(() => !!button(tor.move.connect('GitHub')), 'the connect button')
    expect(startButton(3).disabled).toBe(true)
  })

  it('puts the failed ones first with what helps, and takes another name', async () => {
    await open(3)
    m!.fx.call('POST', '/api/account/storage/moves', {
      spaces: [{ id: '01FOWN0010' }, { id: '01FOWN0020', name: 'taken-name' }],
      what: ['notes', 'assets'],
      target: { provider: 'github', owner: 'kazuhahub', private: true },
    })
    // The mock plays time: its moves end after ten seconds.
    for (const move of m!.fx.data.area.own.moves) move.since -= 60_000
    await m!.unmount()
    const data = m!.fx.data
    m = await mount(<OwnMovesCard />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => Object.assign(d, data) },
    })
    await settle(() => !!button(tor.move.home.view), 'the card')
    await click(button(tor.move.home.view)!)
    await settle(() => moves().length === 2, 'the moves')
    expect(moves()[0]!.dataset.state).toBe('failed')
    expect(moves()[0]!.textContent).toContain(tor.move.codes.name_taken)
    await click(button(tor.move.rename, moves()[0]!)!)
    await type(moves()[0]!.querySelector('input')!, 'other-name')
    await click(button(tor.move.retry, moves()[0]!)!)
    await settle(() => started().length === 1, 'the retry')
    expect(started()[0]).toMatchObject({ spaces: [{ id: '01FOWN0020', name: 'other-name' }] })
  })

  const posted = async (n: number) => {
    await ready(n)
    await click(startButton(n))
    await settle(() => !!document.querySelector('[data-slot="move-progress"]'), 'the progress')
    return started()
  }
  // Time passes in the mock: its moves end; the card and the dialog read them again.
  const later = async () => {
    for (const move of m!.fx.data.area.own.moves) move.since -= 60_000
    await m!.qc.invalidateQueries()
  }

  it('asks of each space only what has a day of it', async () => {
    await open(3, (d) => {
      for (const rec of Object.values(d.area.own.spaces)) delete rec.assetsDeadline
    })
    await openList()
    expect((await posted(3))[0].what).toEqual(['notes'])
  })

  it('moves only the attachments of a space whose notes have no day, beside the others', async () => {
    await open(3, (d) => {
      delete d.area.own.spaces['01FOWN0020']!.deadline
    })
    await openList()
    await ready(3)
    expect(rows().find((r) => r.dataset.space === '01FOWN0020')!.textContent).toContain(tor.move.onlyAssets)
    const sent = await posted(3)
    await settle(() => started().length === 2, 'both starts')
    expect(sent.length).toBeGreaterThan(0)
    const asked = started().map((b) => [
      b.what.join(),
      b.spaces
        .map((x: { id: string }) => x.id)
        .sort()
        .join(),
    ])
    expect(asked.sort()).toEqual([
      ['assets', '01FOWN0020'],
      ['notes,assets', '01FOWN0010,01FOWN0030'],
    ])
  })

  it('says of the attachments what is true of their day when theirs is the nearer one', async () => {
    const soon = new Date(Date.now() + 5 * 86_400_000).toISOString()
    await open(2, (d) => {
      for (const rec of Object.values(d.area.own.spaces)) rec.assetsDeadline = soon
    })
    expect(card()!.textContent).toContain(tor.move.home.left(5, longDate(soon), true))
    expect(card()!.textContent).toContain(tor.move.home.title(2, false))
  })

  const corp = (d: FixtureData) => {
    githubProviderMore(d, 'corp')
    d.area.connections.providers.find((p) => p.id === 'corp')!.connection = {
      login: 'tang-corp',
      accountId: '9001',
      state: 'ok',
      connected: '2026-12-01T00:00:00Z',
      spaces: 0,
    }
    d.area.connections.owners['corp'] = [
      { login: 'corp-team', type: 'Organization', via: 'app', installationId: 9001, needsInstall: false },
    ]
  }

  it('offers each account on its platform where there are several, and moves to the one chosen', async () => {
    await open(2, corp)
    await openList()
    await ready(2)
    const select = list()!.querySelector('select')!
    await settle(() => select.options.length === 4, 'the accounts of both')
    expect([...select.options].map((o) => o.textContent)).toContain('corp-team · Corp GitHub')
    await type(select, [...select.options].find((o) => o.textContent!.startsWith('corp-team'))!.value)
    expect((await posted(2))[0].target).toMatchObject({ provider: 'corp', owner: 'corp-team' })
  })

  it('takes only the platform the rule requires, and names it', async () => {
    await open(2, (d) => {
      corp(d)
      d.admin.settings.find((x) => x.key === 'storage.remotes.require')!.site.value = 'corp'
    })
    await openList()
    await ready(2)
    expect(list()!.textContent).toContain(tor.move.oneWay)
    expect((await posted(2))[0].target).toMatchObject({ provider: 'corp' })
  })

  it('says when the accounts cannot be read, and tries again', async () => {
    m = await mount(<OwnMovesCard />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: scene(2) },
      entries: (server) => {
        server.fail('GET', '/api/account/links', 500, { code: 'internal', message: 'x' })
        return ['/']
      },
    })
    await settle(() => card() !== null, 'the card')
    await openList()
    await settle(() => list()!.textContent!.includes(tor.move.accountsFailed), 'the failure', 600)
    expect(list()!.textContent).not.toContain(tor.move.connectHelp(''))
  })

  // One space failed as `word` says; the others are still to be moved.
  async function failed(word: string) {
    await open(3)
    m!.fx.call('POST', '/api/account/storage/moves', {
      spaces: [{ id: '01FOWN0020', name: `${word}-name` }],
      what: ['notes', 'assets'],
      target: { provider: 'github', owner: 'kazuhahub', private: true },
    })
    await later()
    await settle(() => !!button(tor.move.home.view), 'the failure on the card')
  }

  it('keeps the way to start the rest beside a failed one', async () => {
    await failed('taken')
    expect(button(tor.move.home.start)).toBeDefined()
    expect(card()!.textContent).toContain(tor.move.home.failed(1))
  })

  it('says what to do after a move whose history is incomplete, and lets the card be put away', async () => {
    await failed('history')
    await click(button(tor.move.home.view)!)
    await settle(() => moves().length > 0, 'the moves')
    expect(moves()[0]!.textContent).toContain(tor.move.codes.history_incomplete)
    expect(button(tor.move.syncSettings, moves()[0]!)).toBeDefined()
    expect(button(tor.move.retry, moves()[0]!)).toBeUndefined()
    await click(button(tor.move.close)!)
    // The space was seen to by itself: nothing has a day but what failed.
    for (const id of ['01FOWN0010', '01FOWN0030']) delete m!.fx.data.area.own.spaces[id]!.deadline
    for (const id of ['01FOWN0010', '01FOWN0030']) delete m!.fx.data.area.own.spaces[id]!.assetsDeadline
    await m!.qc.invalidateQueries()
    await settle(() => button(tor.move.home.start) !== undefined, 'the one still due')
    await click(card()!.querySelector<HTMLButtonElement>(`[aria-label="${tor.move.home.later}"]`))
    await settle(() => card()?.dataset.kind === 'failed', 'what failed alone')
    await click(card()!.querySelector<HTMLButtonElement>(`[aria-label="${tor.move.home.dismiss}"]`))
    await settle(() => card() === null, 'the card put away')
  })

  it('says notes are read only when their day passed, also after the attachments’ day did', async () => {
    const past = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
    await open(1, (d) => {
      for (const rec of Object.values(d.area.own.spaces)) {
        rec.deadline = past(1)
        rec.assetsDeadline = past(5)
      }
    })
    await settle(() => card()!.textContent!.includes(tor.move.home.overdue(false)), 'the notes sentence')
  })

  it('takes a typed name that is the proposed one for none', async () => {
    await open(2)
    await openList()
    await ready(2)
    const row = rows()[0]!
    const proposed = row.querySelector('[data-slot="repo-name"] span')!.textContent!.split(' · ')[0]!
    // Typed, and typed back.
    await rename(row, `${proposed}-x`)
    await type(row.querySelector<HTMLInputElement>('input:not([type="checkbox"])')!, proposed)
    await click(startButton(2))
    await settle(() => started().length > 0, 'the request')
    expect(started()).toEqual([expect.objectContaining({ all: true })])
  })

  it('tries again with the name that was chosen', async () => {
    await open(2)
    await openList()
    await ready(2)
    const id = rows()[0]!.dataset.space
    await rename(rows()[0]!, 'large-notes')
    await click(startButton(2))
    await settle(() => !!document.querySelector('[data-slot="move-progress"]'), 'the progress')
    const before = started().length
    await later()
    await settle(() => moves()[0]?.dataset.state === 'failed', 'the failure')
    await click(button(tor.move.retry, moves()[0]!)!)
    await settle(() => started().length > before, 'the retry')
    expect(started().at(-1).spaces).toEqual([{ id, name: 'large-notes' }])
  })

  it('tries again for the account the repository was made in, all of its name', async () => {
    await open(1)
    m!.fx.reply('GET', '/api/account/storage/moves', {
      summary: {
        total: 1,
        done: 0,
        failed: 1,
        cancelled: 0,
        running: 0,
        waiting: 0,
        bytesDone: 0,
        bytesTotal: null,
        secondsLeft: null,
        limitedUntil: null,
      },
      items: [
        {
          space: { id: '01FOWN0010', name: 'Notes' },
          what: ['notes'],
          state: 'failed',
          bytesDone: 0,
          bytesTotal: null,
          repo: { fullName: 'group/team/notes', htmlUrl: 'https://github.com/group/team/notes' },
          assetsRepo: null,
          code: 'insufficient_storage',
          retryable: true,
        },
      ],
      next: '',
    })
    await m!.qc.invalidateQueries()
    await settle(() => !!button(tor.move.home.view), 'the card')
    await click(button(tor.move.home.view)!)
    await settle(() => moves().length === 1, 'the moves')
    await settle(() => !!button(tor.move.retry, moves()[0]!), 'the retry')
    await act(async () => void (await new Promise((r) => setTimeout(r, 80))))
    await click(button(tor.move.retry, moves()[0]!)!)
    await settle(() => started().length === 1, 'the retry sent')
    expect(started()[0].target.owner).toBe('group/team')
  })

  // A list that scrolls fades at its end, has no lines between its rows, and leaves the sentence under it in sight.
  const isQuietList = (box: Element) => {
    expect(box.className).toContain(scrollFadeDownClass)
    expect(box.closest('[class*="divide-"]')).toBeNull()
    expect(box.querySelector('[class*="divide-"], li[class*="border-"]')).toBeNull()
  }

  it('ticks a space by a press on its name', async () => {
    await open(3)
    await openList()
    const row = rows()[0]!
    const box = row.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    const name = row.querySelector<HTMLElement>('label span')!
    expect(box.checked).toBe(true)
    await act(async () => name.click())
    expect(box.checked).toBe(false)
  })

  it('shows the spaces without lines, fading where there are more, over one sentence', async () => {
    await open(3)
    await openList()
    const box = document.querySelector('[data-slot="move-spaces"]')!
    isQuietList(box)
    const small = [...list()!.querySelectorAll('p')].filter((p) => !box.contains(p))
    expect(small.map((p) => p.textContent)).toEqual([tor.move.oneWay])
  })

  it('says it may be closed while it moves, and what not to delete once it has moved', async () => {
    await open(1)
    await openList()
    await ready(1)
    await click(startButton(1))
    await settle(() => moves().length === 1, 'the progress')
    const box = () => document.querySelector('[data-slot="move-progress"]')!
    isQuietList(document.querySelector('[data-slot="moves"]')!)
    expect(box().textContent).toContain(tor.move.canClose)
    expect(box().textContent).not.toContain(tor.move.keepRepos('GitHub'))
    await later()
    await settle(() => box().textContent!.includes(tor.move.keepRepos('GitHub')), 'the warning')
    await settle(() => !box().textContent!.includes(tor.move.canClose), 'in its place')
  })

  it('takes back a move that waits', async () => {
    await open(3)
    await openList()
    await posted(3)
    await settle(() => moves().some((x) => x.dataset.state === 'waiting'), 'one that waits')
    const waiting = moves().find((x) => x.dataset.state === 'waiting')!
    await click(button(tor.move.cancel, waiting)!)
    await settle(
      () => m!.requests.some((r) => r.method === 'DELETE' && r.url.startsWith('/api/account/storage/moves/')),
      'the cancel',
    )
  })
})
