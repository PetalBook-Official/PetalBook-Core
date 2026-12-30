// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { NotificationSettings } from '@/components/notifications/NotificationSettings'
import { BrowserNotifier } from '@/components/notifications/BrowserNotifier'
import { addNotification } from '@/api/fixtures/data/area'
import { keys } from '@/api/hooks'
import { api } from '@/api/client'
import { pushApi } from '@/api/push'
import { tn } from '@/i18n/notify'
import { endBrowserPush, setOwnerOfPush } from '@/lib/pushSubscription'
import { disableBrowserPush, enableBrowserPush, syncBrowserPush } from '@/lib/webPush'
import { fakeIdb } from '@/testing/fakeIdb'
import { fakePushBrowser } from '@/testing/fakePush'
import { click, installDomShims, locationText, mount, settle, type FxMounted } from '@/testing/harness'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
let browser: ReturnType<typeof fakePushBrowser> | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
  browser?.remove()
  browser = undefined
})

const page = (
  <Routes>
    <Route path="*" element={<NotificationSettings />} />
  </Routes>
)
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name)
const me = () => m!.fx.data.auth.signedIn!
const targets = () => m!.fx.data.push.targets
const open = async () => {
  m = await mount(page, { signIn: true, fixtures: { mode: 'accounts' } })
}

describe('turning on the notices of this browser', () => {
  it('asks only after the press, subscribes, and ends it again', async () => {
    browser = fakePushBrowser()
    await open()
    await settle(() => !!button(tn.push.enable), 'the button')
    expect(browser.Notification.requestPermission).not.toHaveBeenCalled()
    expect(browser.made).toHaveLength(0)
    await click(button(tn.push.enable))
    await settle(() => !!button(tn.push.disable), 'on')
    expect(browser.Notification.requestPermission).toHaveBeenCalledTimes(1)
    expect(browser.registered).toEqual(['/push-worker.js'])
    expect(targets()).toMatchObject([{ user: me(), kind: 'webpush', address: browser.made[0]!.endpoint }])
    await click(button(tn.push.disable))
    await settle(() => !!button(tn.push.enable), 'off')
    expect(browser.made[0]!.unsubscribed).toBe(true)
    expect(targets()).toEqual([])
  })

  it('says where to allow it when the browser refused, with nothing to press', async () => {
    browser = fakePushBrowser('denied')
    await open()
    await settle(() => document.body.textContent!.includes(tn.push.denied), 'the state')
    expect(button(tn.push.enable)).toBeUndefined()
  })

  it('subscribes anew for another key of the server and for another person, and ends it at the sign-out', async () => {
    browser = fakePushBrowser('granted')
    await open()
    await settle(() => !!button(tn.push.enable), 'the button')
    await click(button(tn.push.enable))
    await settle(() => !!button(tn.push.disable), 'on')
    const who = me()
    await syncBrowserPush(who)
    expect(browser.made).toHaveLength(1)
    // The server's key is another now.
    m!.fx.reply('GET', '/api/notifications/push', { key: 'BBBB' })
    await syncBrowserPush(who)
    expect(browser.made).toHaveLength(2)
    expect(browser.made[0]!.unsubscribed).toBe(true)
    // Another person, who did not ask for it: the one before is not left behind.
    await syncBrowserPush('someone-else')
    expect(browser.subscription()).toBeNull()
    await syncBrowserPush(who)
    expect(browser.subscription()).not.toBeNull()
    await endBrowserPush()
    expect(browser.subscription()).toBeNull()
  })

  it('ends it when the person signs out, before the session ends', async () => {
    browser = fakePushBrowser('granted')
    await open()
    await settle(() => !!button(tn.push.enable), 'the button')
    await click(button(tn.push.enable))
    await settle(() => !!button(tn.push.disable), 'on')
    await endBrowserPush()
    await api.logout(false)
    expect(browser.subscription()).toBeNull()
    // The wish stays for their next sign-in.
    expect(Object.keys(localStorage).some((k) => k.startsWith('pb.push.to.'))).toBe(true)
  })
})

describe('what every device is told of', () => {
  const sw = (id: string) =>
    document.getElementById(id)!.closest('[data-slot="settings-row"]')!.querySelector<HTMLElement>('[role="switch"]')!
  it('has a switch for each group and one for the details', async () => {
    await open()
    await settle(() => !!document.getElementById('pref-push-results'), 'the groups')
    expect(sw('pref-push-shares').getAttribute('aria-checked')).toBe('true')
    expect(sw('pref-push-results').getAttribute('aria-checked')).toBe('false')
    await click(sw('pref-push-results'))
    await click(sw('pref-notify-details'))
    await settle(() => m!.fx.data.push.prefs[me()]?.details === false, 'saved')
    expect(m!.fx.data.push.prefs[me()]!.groups).toEqual({ results: true })
  })
})

describe('what the service worker says to an open page', () => {
  it('leads to the notice and answers, and only there', async () => {
    browser = fakePushBrowser('granted')
    m = await mount(<BrowserNotifier />, { signIn: true, fixtures: { mode: 'accounts' } })
    await settle(() => m!.qc.getQueryData(['notifications', 'unread']) !== undefined, 'the page')
    expect(browser.say({ type: 'pb:ping' })).toBe(true)
    browser.say({ type: 'pb:open', path: '/admin' })
    expect(locationText()).toBe('/')
    browser.say({ type: 'pb:open', path: '/notifications/1' })
    await settle(() => locationText() === '/notifications/1', 'there')
  })
})

const pause = (ms = 300) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
// A subscription as an earlier person of this browser left it.
async function leftBy(who: string) {
  const reg = await (navigator.serviceWorker.ready as Promise<ServiceWorkerRegistration>)
  await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: new Uint8Array([1, 2]) })
  localStorage.setItem('pb.push.owner', who)
}
const scopedSession = (fx: FxMounted['fx']) =>
  fx.fail('GET', '/api/account/notifications', 403, { code: 'session_scoped' })

describe('a subscription is one person’s', () => {
  for (const scoped of [false, true])
    it(`ends when another person’s session starts (organization session: ${scoped})`, async () => {
      browser = fakePushBrowser('granted')
      await leftBy('person-A')
      const close = vi.fn()
      browser.shown.push({ close })
      m = await mount(<BrowserNotifier />, {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: (fx) => (scoped && scopedSession(fx), ['/']),
      })
      await settle(() => browser!.subscription() === null, 'ended')
      expect(close).toHaveBeenCalled()
      expect(localStorage.getItem('pb.push.owner')).toBeNull()
    })

  it('ends on a page that shows no notices at all, as soon as the session is read', async () => {
    browser = fakePushBrowser('granted')
    await leftBy('person-A')
    m = await mount(<p />, { signIn: true, fixtures: { mode: 'accounts' } })
    await act(() => api.session())
    await settle(() => browser!.subscription() === null, 'ended')
  })

  it('is registered from a session for one organization too', async () => {
    browser = fakePushBrowser('granted')
    m = await mount(page, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => (scopedSession(fx), ['/']),
    })
    await settle(() => !!button(tn.push.enable), 'the button')
    await click(button(tn.push.enable))
    await settle(() => targets().length === 1, 'registered')
  })

  it('is ended with the next person when ending it failed', async () => {
    browser = fakePushBrowser('granted')
    m = await mount(<p />, { signIn: true, fixtures: { mode: 'accounts' } })
    await leftBy('person-A')
    const sub = browser.subscription()!
    const real = sub.unsubscribe
    sub.unsubscribe = async () => Promise.reject(new Error('offline'))
    await endBrowserPush()
    expect(localStorage.getItem('pb.push.owner')).toBe('person-A')
    sub.unsubscribe = real
    await syncBrowserPush('person-B')
    expect(browser.subscription()).toBeNull()
  })

  it('is ended at a sync that does not want it, whatever was noted of it', async () => {
    browser = fakePushBrowser('granted')
    m = await mount(<p />, { signIn: true, fixtures: { mode: 'accounts' } })
    await leftBy('person-A')
    localStorage.removeItem('pb.push.owner')
    await syncBrowserPush('person-B')
    expect(browser.subscription()).toBeNull()
  })

  it('has its address removed from the server also when the browser cannot end it', async () => {
    browser = fakePushBrowser('granted')
    await open()
    await settle(() => !!button(tn.push.enable), 'the button')
    await click(button(tn.push.enable))
    await settle(() => targets().length === 1, 'on')
    browser.subscription()!.unsubscribe = async () => Promise.reject(new Error('offline'))
    await expect(disableBrowserPush(me())).rejects.toThrow('offline')
    expect(targets()).toEqual([])
  })

  it('does not come from a first subscribing that was under way at the sign-out', async () => {
    browser = fakePushBrowser('granted')
    m = await mount(<p />, { signIn: true, fixtures: { mode: 'accounts' } })
    const { key } = await pushApi.browserKey()
    let go!: () => void
    vi.spyOn(pushApi, 'browserKey').mockImplementation(() => new Promise((r) => (go = () => r({ key }))))
    const on = enableBrowserPush('person-A').catch(() => undefined)
    await pause(20)
    await endBrowserPush()
    go()
    await on
    expect(browser.subscription()).toBeNull()
  })

  it('stays the one the server has when two tabs start at once', async () => {
    browser = fakePushBrowser('granted')
    m = await mount(<p />, { signIn: true, fixtures: { mode: 'accounts' } })
    const who = me()
    localStorage.setItem('pb.push.to.' + who, '1')
    await leftBy('person-A')
    localStorage.removeItem('pb.push.owner')
    vi.resetModules()
    const other = await import('@/lib/webPush')
    const otherApi = (await import('@/api/push')).pushApi
    const { key } = await pushApi.browserKey()
    const puts: string[] = []
    const slow = (ms: number) => async (s: { endpoint: string }) => {
      await new Promise((r) => setTimeout(r, ms))
      puts.push(s.endpoint)
    }
    vi.spyOn(pushApi, 'browserKey').mockResolvedValue({ key })
    vi.spyOn(otherApi, 'browserKey').mockResolvedValue({ key })
    vi.spyOn(pushApi, 'addBrowser').mockImplementation(slow(60))
    vi.spyOn(otherApi, 'addBrowser').mockImplementation(slow(10))
    await Promise.all([syncBrowserPush(who), other.syncBrowserPush(who)])
    expect(puts.at(-1)).toBe(browser.subscription()?.endpoint)
  })

  it('has its owner noted where the service worker reads it', async () => {
    const idb = fakeIdb()
    vi.stubGlobal('indexedDB', idb.indexedDB)
    setOwnerOfPush('person-A')
    await vi.waitFor(() => expect(idb.kept.get('owner')).toBe('person-A'))
    setOwnerOfPush(null)
    await vi.waitFor(() => expect(idb.kept.has('owner')).toBe(false))
    vi.unstubAllGlobals()
  })
})

describe('the notices of an open page', () => {
  async function counts(refuse: (reg: ServiceWorkerRegistration) => void, preset: boolean) {
    browser = fakePushBrowser('granted')
    const shown: string[] = []
    vi.stubGlobal(
      'Notification',
      class {
        static permission = 'granted'
        static requestPermission = async () => 'granted'
        constructor(title: string) {
          shown.push(title)
        }
      },
    )
    refuse(await (navigator.serviceWorker.ready as Promise<ServiceWorkerRegistration>))
    if (preset) localStorage.setItem('pb.notify.browser', 'true')
    m = await mount(
      <>
        <BrowserNotifier />
        {page}
      </>,
      { signIn: true, fixtures: { mode: 'accounts' } },
    )
    await settle(() => !!button(tn.push.enable), 'the button')
    return async () => {
      await settle(() => m!.qc.getQueryData(keys.unread) !== undefined, 'the count')
      vi.spyOn(document, 'hasFocus').mockReturnValue(false)
      addNotification(m!.fx.data, 'todo', 'SPACE1', { todo: 'T', title: 'x', space: 's', page: 'P1' })
      await act(async () => void (await m!.qc.invalidateQueries({ queryKey: keys.unread })))
      await settle(() => shown.length === 1, 'the notice')
    }
  }
  const refusing = (reg: ServiceWorkerRegistration) => {
    reg.pushManager.subscribe = async () => Promise.reject(new DOMException('no push service', 'AbortError'))
  }

  it('stay, with their own row, where push is possible and this browser is not registered', async () => {
    const comes = await counts(() => undefined, true)
    expect(button(tn.push.disable)).toBeTruthy()
    await comes()
  })

  it('stay where the push service refuses', async () => {
    const comes = await counts(refusing, true)
    await click(button(tn.push.enable))
    await pause()
    await comes()
  })

  it('are offered where the push service refused', async () => {
    const comes = await counts(refusing, false)
    expect(document.getElementById('pref-page-notices')).toBeNull()
    await click(button(tn.push.enable))
    await settle(() => !!document.getElementById('pref-page-notices'), 'the offer')
    await click(document.getElementById('pref-page-notices')!)
    await comes()
  })

  it('are there without a PushManager', async () => {
    browser = undefined
    const comes = await counts(() => delete (window as { PushManager?: unknown }).PushManager, false)
    await click(button(tn.push.enable))
    await pause()
    await comes()
  })
})
