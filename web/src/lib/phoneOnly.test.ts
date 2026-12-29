import { describe, expect, it } from 'vitest'

// The interface is one for a browser, a computer's app and a phone's, and hides and shows by where the pages are
// (`inLocalPlace`), by what the shell can do (`has`, `hasPlaces`, `opensWindows`) and by what the engine says of itself
// (the session's `local`). Who asks for a phone instead stands here with the reason, which is something that only a
// phone's shell, web view or engine has.

const sources = import.meta.glob<string>('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

// By file: how often it asks, and why.
const ENGINE = "a phone's own engine is in the app and is reached below /device/api"
const PHONE: Record<string, [asks: number, why: string]> = {
  'api/client.ts': [3, ENGINE],
  'api/exchange.ts': [2, `${ENGINE}: no connection comes and goes`],
  'lib/connectionWatch.ts': [1, `${ENGINE}: no connection comes and goes`],
  'lib/deviceStorage.ts': [
    1,
    'the local engine is asked from the account place (/device/local/api), a route of phones',
  ],
  'components/editor/PageMenu.tsx': [1, "a phone's own engine publishes nothing, and its session does not say so"],
  'components/settings/ExportSection.tsx': [
    1,
    'removing the app from a phone deletes its pages; a computer keeps them',
  ],
  'components/onboarding/KeepSwitch.tsx': [1, 'only a phone waits for Wi-Fi'],
  'components/onboarding/Tour.tsx': [1, 'the picture of the device'],
  'i18n/byDevice.ts': [1, 'the words: this device, or this computer'],
  'i18n/current.ts': [1, 'the words: this device, or this computer'],
  'lib/iconSize.ts': [1, 'the web view of a phone makes the text larger, and no length with it'],
  'lib/stillBehind.ts': [1, "a phone's keyboard, and the scroll view that its shell holds still"],
  'lib/stillPage.ts': [1, "a phone's keyboard, and the scroll view that its shell holds still"],
  'components/editor/ownScroll.ts': [1, "a phone's keyboard, and the scroll view that its shell holds still"],
  'lib/sharedSaver.ts': [1, "a page made on a phone's own engine is not on the server until it is sent"],
  'lib/printReady.ts': [1, "`print` of a phone's web view does nothing: its shell prints"],
  'pages/PrintPage.tsx': [3, "`print` of a phone's web view does nothing: its shell prints"],
}

describe('who asks for a phone', () => {
  it('is listed with the reason', () => {
    const found: Record<string, number> = {}
    for (const [path, text] of Object.entries(sources)) {
      const file = path.slice('/src/'.length)
      if (/\.test\.tsx?$/.test(file) || file.startsWith('testing/') || file === 'lib/shell.ts') continue
      const code = text.replace(/^import[^;]*?from .*$/gm, '').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      const asks = code.match(/\b(inPhoneApp|inDevicePlace|phoneShell)\b/g)?.length ?? 0
      if (asks) found[file] = asks
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(PHONE).map(([file, [asks]]) => [file, asks])))
    for (const [file, [, why]] of Object.entries(PHONE)) expect(why.length, file).toBeGreaterThan(10)
  })
})
