// @vitest-environment jsdom
import { Route, Routes } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { BrowserNotifier } from '@/components/notifications/BrowserNotifier'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { NotificationSettings } from '@/components/notifications/NotificationSettings'
import { browserNotifyOn, browserNotifyState, disableBrowserNotify } from '@/lib/browserNotify'
import { browserPrefs } from '@/lib/prefsStore'
import { setOwnerOfPush } from '@/lib/pushSubscription'
import { disableBrowserPush, syncBrowserPush } from '@/lib/webPush'
import { tn } from '@/i18n/notify'
import { fakePushBrowser } from '@/testing/fakePush'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { entry, openApp, type PhoneApp } from '@/testing/phoneApp'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
let app: PhoneApp | undefined
let shell: FakeShell | undefined
let browser: ReturnType<typeof fakePushBrowser> | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  await app?.close()
  shell?.remove()
  browser?.remove()
  m = app = shell = browser = undefined
})

const pause = (ms = 200) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
const me = () => m!.fx.data.auth.signedIn!
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name)
const bell = () => document.querySelector<HTMLElement>('[data-slot="bell"]')!
const panel = () => document.querySelector('[data-slot="bell-panel"]')
const asked = () => browser!.Notification.requestPermission
const settingsPage = (
  <Routes>
    <Route path="*" element={<NotificationSettings />} />
  </Routes>
)
async function start(ui = <></>) {
  m = await mount(
    <>
      <BrowserNotifier />
      <NotificationBell />
      {ui}
    </>,
    { signIn: true, fixtures: { mode: 'accounts' } },
  )
  await settle(() => !!bell(), 'the bell')
  await pause()
}
const again = async (ui = <></>) => {
  await m!.unmount()
  await start(ui)
}

describe('on by default where the system allows it', () => {
  it('subscribes a signed-in person at the start, without a question', async () => {
    browser = fakePushBrowser('granted')
    await start()
    await settle(() => m!.fx.data.push.targets.length === 1, 'subscribed')
    expect(asked()).not.toHaveBeenCalled()
  })

  it('stays off for who switched it off here, and says nothing about the next person', async () => {
    browser = fakePushBrowser('granted')
    await start()
    await settle(() => m!.fx.data.push.targets.length === 1, 'subscribed')
    const who = me()
    await disableBrowserPush(who)
    await syncBrowserPush(who)
    expect(browser.subscription()).toBeNull()
    await syncBrowserPush('person-B')
    expect(browser.subscription()).not.toBeNull()
  })

  it('shows as on in the settings once subscribed, with no second row', async () => {
    browser = fakePushBrowser('granted')
    await start(settingsPage)
    await settle(() => !!button(tn.push.disable), 'on')
    expect(document.getElementById('pref-page-notices')).toBeNull()
  })

  it('does not have a hidden page poll for what is pushed', async () => {
    browser = fakePushBrowser('granted')
    expect(browserNotifyOn()).toBe(true)
    setOwnerOfPush('person-A')
    expect(browserNotifyOn()).toBe(false)
  })

  it('has the notices of an open page on too, and keeps them off once switched off', () => {
    browser = fakePushBrowser('granted')
    expect(browserNotifyState()).toBe('on')
    disableBrowserNotify()
    expect(browserPrefs.read('pb.notify.browser')).toBe(false)
    expect(browserNotifyState()).toBe('off')
  })
})

describe('where the system has not been asked', () => {
  it('asks at the first press on the bell, never at the start, and opens the list at once', async () => {
    browser = fakePushBrowser('default')
    await start()
    expect(asked()).not.toHaveBeenCalled()
    await click(bell())
    expect(asked()).toHaveBeenCalledTimes(1)
    expect(panel()).not.toBeNull()
    await settle(() => m!.fx.data.push.targets.length === 1, 'subscribed')
  })

  it('does not ask again after the question was closed', async () => {
    browser = fakePushBrowser('default', 'default')
    await start()
    await click(bell())
    await again()
    await click(bell())
    expect(asked()).toHaveBeenCalledTimes(1)
  })

  it('does not ask at the bell after the press in the settings was closed', async () => {
    browser = fakePushBrowser('default', 'default')
    await start(settingsPage)
    await settle(() => !!button(tn.push.enable), 'the button')
    await click(button(tn.push.enable))
    await again()
    await click(bell())
    expect(asked()).toHaveBeenCalledTimes(1)
  })

  it('does not ask who switched notices off', async () => {
    browser = fakePushBrowser('default')
    await start()
    await disableBrowserPush(me())
    await click(bell())
    expect(asked()).not.toHaveBeenCalled()
  })

  it('does not ask in an app', async () => {
    browser = fakePushBrowser('default')
    shell = installFakeShell()
    await start()
    await click(bell())
    expect(asked()).not.toHaveBeenCalled()
  })

  it('does not ask where only the Home Screen helps', async () => {
    browser = fakePushBrowser('default')
    delete (window as { PushManager?: unknown }).PushManager
    Object.defineProperty(navigator, 'standalone', { value: false, configurable: true })
    try {
      await start()
      await click(bell())
      expect(asked()).not.toHaveBeenCalled()
    } finally {
      delete (navigator as { standalone?: boolean }).standalone
    }
  })

  it('asks at the first press on a phone’s entry too', async () => {
    browser = fakePushBrowser('default')
    app = await openApp((fx) => `/s/${fx.data.spaces[0].info.id}/`)
    await settle(() => !!entry('notifications'), 'the bar')
    await pause()
    expect(asked()).not.toHaveBeenCalled()
    await click(entry('notifications'))
    expect(asked()).toHaveBeenCalledTimes(1)
  })
})
