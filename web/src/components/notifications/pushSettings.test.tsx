// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { NotificationSettings } from '@/components/notifications/NotificationSettings'
import { BrowserNotifier } from '@/components/notifications/BrowserNotifier'
import { api } from '@/api/client'
import { tn } from '@/i18n/notify'
import { endBrowserPush } from '@/lib/pushSubscription'
import { syncBrowserPush } from '@/lib/webPush'
import { fakePushBrowser } from '@/testing/fakePush'
import { click, installDomShims, locationText, mount, settle, type FxMounted } from '@/testing/harness'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
let browser: ReturnType<typeof fakePushBrowser> | undefined
afterEach(async () => {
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
    expect(browser.say({ type: 'pb:open', path: '/admin' })).toBe(false)
    expect(browser.say({ type: 'pb:open', path: '/notifications/1' })).toBe(true)
    await settle(() => locationText() === '/notifications/1', 'there')
  })
})
