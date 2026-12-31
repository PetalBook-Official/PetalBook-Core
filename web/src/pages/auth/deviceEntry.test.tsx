// @vitest-environment jsdom
// The way into an app without an account (docs/design/apps.md §6.8): the small link under the first step, the page
// after it, and a start without the server.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { rememberUser, markSignedIn } from '@/api/client'
import { ts } from '@/i18n/signin'
import { te } from '@/i18n/entry'
import { apiErrorText } from '@/i18n/apiErrors'
import { click, installDomShims, settle, type } from '@/testing/harness'
import { bootApp } from '@/testing/shellApp'

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  rememberUser(null)
  markSignedIn()
})

let app: Awaited<ReturnType<typeof bootApp>> | undefined
afterEach(async () => {
  await app?.stop()
  app = undefined
})

const text = () => document.body.textContent ?? ''
const button = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('button, a')].find((b) => b.textContent?.trim() === label)
const form = () => document.querySelector('input[autocomplete="username webauthn"]')
const places = (local: { used?: boolean } | null) => [
  ...(local ? [{ id: 'local', kind: 'local', name: '', used: local.used === true }] : []),
  { id: 'account', kind: 'account', name: '', used: false },
]

async function start(o: {
  local?: { used?: boolean } | null
  down?: boolean
  offline?: boolean
  // Somebody is signed in on this device, as it was told.
  signedIn?: boolean
  path?: string
  browser?: boolean
  platform?: 'ios' | 'desktop'
  // What the shell lists.
  calls?: string[]
  open?: () => unknown
  // The shell answers only after this.
  after?: Promise<void>
}) {
  const net = { down: !!o.down }
  if (o.signedIn) localStorage.setItem('pb.signedIn', 'somebody')
  if (o.offline) vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  app = await bootApp({
    signIn: false,
    path: o.path ?? '/',
    phone: o.platform !== 'desktop',
    data: () => {
      const server = globalThis.fetch
      globalThis.fetch = (...args) => (net.down ? Promise.reject(new TypeError('Failed to fetch')) : server(...args))
    },
    ...(o.browser
      ? {}
      : {
          shell: {
            platform: o.platform ?? 'ios',
            place: 'account',
            calls: o.calls ?? ['places.list', 'places.open'],
            answers: {
              'places.list': () => {
                const list = places(o.local === undefined ? {} : o.local)
                return o.after ? o.after.then(() => list) : list
              },
              'places.open': o.open ?? (() => undefined),
            },
          },
        }),
  })
  return net
}
const opened = () => app!.fake!.calls.filter((c) => c.name === 'places.open').map((c) => c.payload)

describe('a first start without the server', () => {
  it('without a network: the sign-in page with one line, Try Again and the link, and no form', async () => {
    await start({ down: true, offline: true })
    await settle(() => !!button(te.link), 'the link')
    expect(window.location.pathname).toBe('/login')
    expect(text()).toContain(te.offline)
    expect(button(te.retry)).toBeDefined()
    expect(form()).toBeNull()
    expect(document.querySelector('[data-slot="error-state"]')).toBeNull()
  })

  // The page after the link needs no server, so nothing on it says that there is none.
  it('is not told again on the page after the link', async () => {
    await start({ offline: true, down: true })
    await settle(() => button(te.link) !== undefined, 'the link')
    await click(button(te.link)!)
    await settle(() => document.querySelector('[data-slot="device-step"]') !== null, 'the page')
    const label = () => document.querySelector('[data-connection="away"]')
    await settle(() => label() !== null, 'the label')
    expect(label()!.closest('[role="status"]')!.hasAttribute('data-quiet')).toBe(true)
  })

  // A slow phone that starts: the page goes on without the answer, and the answer still counts.
  it('a late answer of the shell leads there too', async () => {
    let answer = () => {}
    await start({ offline: true, down: true, after: new Promise((done) => (answer = done)) })
    await settle(() => document.querySelector('[data-slot="error-state"]') !== null, 'the fault')
    expect(button(te.link)).toBeUndefined()
    await act(async () => answer())
    await settle(() => button(te.link) !== undefined, 'the link')
    expect(window.location.pathname).toBe('/login')
    expect(document.querySelector('[data-slot="error-state"]')).toBeNull()
  })

  it('a server that does not answer is said as that', async () => {
    await start({ down: true })
    await settle(() => text().includes(te.unreachable), 'the line')
    expect(button(te.link)).toBeDefined()
  })

  it('shows the form in place when the network returns', async () => {
    const net = await start({ down: true })
    await settle(() => !!button(te.link), 'the link')
    net.down = false
    await act(async () => void window.dispatchEvent(new Event('online')))
    await settle(() => form() !== null, 'the form')
    expect(document.querySelector('[data-slot="entry-away"]')).toBeNull()
    await settle(() => !!button(te.link), 'the link under the form')
  })

  it('leads on to the page after the link, and Back returns', async () => {
    await start({ down: true })
    await settle(() => !!button(te.link), 'the link')
    await click(button(te.link))
    await settle(() => text().includes(te.body), 'the page')
    await click(button(te.back))
    await settle(() => text().includes(te.unreachable), 'the first step')
  })
})

describe('somebody is signed in', () => {
  it('keeps the fault page, with no way to pages never used', async () => {
    await start({ down: true, signedIn: true })
    await settle(() => document.querySelector('[data-slot="error-state"]') !== null, 'the fault')
    expect(window.location.pathname).toBe('/')
    expect(button(te.open)).toBeUndefined()
  })

  it('has the way to pages that were used', async () => {
    await start({ down: true, signedIn: true, local: { used: true } })
    await settle(() => !!button(te.open), 'the button')
    expect(document.querySelector('[data-slot="error-state"]')).not.toBeNull()
    await click(button(te.open))
    expect(opened()).toEqual([{ id: 'local' }])
  })
})

describe('the small link', () => {
  it('leads to the page, and Continue opens the place', async () => {
    await start({})
    await settle(() => !!button(te.link), 'the link')
    // Under everything else of the card.
    expect(document.querySelector('[data-slot="auth-card"]')!.textContent!.trim().endsWith(te.link)).toBe(true)
    await click(button(te.link))
    await settle(() => text().includes(te.heading), 'the page')
    expect(opened()).toEqual([])
    await click(button(te.continue))
    expect(opened()).toEqual([{ id: 'local' }])
  })

  it('opens at once where the pages were used before', async () => {
    await start({ local: { used: true } })
    await settle(() => !!button(te.open), 'the link')
    await click(button(te.open))
    expect(opened()).toEqual([{ id: 'local' }])
    expect(text()).not.toContain(te.body)
  })

  it('says so when the place cannot be opened, and the page stays', async () => {
    await start({
      open: () => {
        throw new Error('failed')
      },
    })
    await settle(() => !!button(te.link), 'the link')
    await click(button(te.link))
    await settle(() => !!button(te.continue), 'the page')
    await click(button(te.continue))
    await settle(() => text().includes(te.failed), 'the word')
    expect(button(te.continue)).toBeDefined()
  })

  it('says to update the app, and nothing of trying again, where a newer version made what is there', async () => {
    await start({
      open: () => {
        throw Object.assign(new Error('newer'), { code: 'newer' })
      },
    })
    await settle(() => !!button(te.link), 'the link')
    await click(button(te.link))
    await settle(() => !!button(te.continue), 'the page')
    await click(button(te.continue))
    await settle(() => text().includes(apiErrorText('newer', {})!), 'the word')
    expect(text()).not.toContain(te.failed)
  })

  it('stands on the first step only', async () => {
    await start({})
    await settle(() => form() !== null && !!button(te.link), 'the first step')
    await type(form() as HTMLInputElement, 'someone')
    await click(button(ts.login.next))
    await settle(() => document.querySelector('input[autocomplete="current-password"]') !== null, 'the password')
    await settle(() => !button(te.link), 'gone')
  })

  it('is not there when the shell names no local place', async () => {
    await start({ local: null })
    await settle(() => form() !== null, 'the form')
    expect(button(te.link)).toBeUndefined()
    expect(button(te.open)).toBeUndefined()
  })

  it('and without it a start without the server is as before', async () => {
    await start({ local: null, down: true })
    await settle(() => document.querySelector('[data-slot="error-state"]') !== null, 'the fault')
    expect(window.location.pathname).toBe('/')
  })
})

describe("on a computer's app", () => {
  const words: Record<string, [link: string, open: string, heading: string, body: string]> = {
    desktop: [
      '不使用账号，仅在本机使用',
      '打开本机页面',
      '页面仅保存在本机',
      '页面不会备份，也无法在其他设备上查看。你可以随时登录。',
    ],
  }

  it('the same link and page, in the words of a computer', async () => {
    const [link, , heading, body] = words.desktop!
    await start({ platform: 'desktop' })
    await settle(() => !!button(link), 'the link')
    await click(button(link))
    await settle(() => text().includes(heading), 'the page')
    expect(text()).toContain(body)
    expect(text()).not.toContain('设备上使用')
    await click(button(te.continue))
    expect(opened()).toEqual([{ id: 'local' }])
  })

  it('opens at once where the pages were used before', async () => {
    await start({ platform: 'desktop', local: { used: true } })
    await settle(() => !!button(words.desktop![1]), 'the link')
    await click(button(words.desktop![1]))
    expect(opened()).toEqual([{ id: 'local' }])
  })

  it('is there without the server too', async () => {
    await start({ platform: 'desktop', down: true })
    await settle(() => !!button(words.desktop![0]), 'the link')
    expect(window.location.pathname).toBe('/login')
    expect(text()).toContain(te.unreachable)
    expect(form()).toBeNull()
  })

  it('an older app, which names its places and opens none, has no link', async () => {
    await start({ platform: 'desktop', calls: ['places.list'] })
    await settle(() => form() !== null, 'the form')
    expect(button(words.desktop![0])).toBeUndefined()
  })
})

describe('in a browser', () => {
  it('has no link', async () => {
    await start({ browser: true, path: '/login?device=1' })
    await settle(() => form() !== null, 'the form')
    expect(button(te.link)).toBeUndefined()
    expect(text()).not.toContain(te.body)
  })

  it('keeps the fault page', async () => {
    await start({ browser: true, down: true, offline: true })
    await settle(() => document.querySelector('[data-slot="error-state"]') !== null, 'the fault')
    expect(window.location.pathname).toBe('/')
    expect(text()).not.toContain(te.offline)
  })
})
