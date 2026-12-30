// What this client is, as every request says it (docs/api.md, "Client information"), and the names of clients. This is
// the one place for both. Anybody can write the header: the server never decides anything by it.

import type { Client } from '@/api/types'
import { tcl } from '@/i18n/clients'
import { shellIdentity, shellInfo, shellNow } from './shell'

declare const __PB_BUILD__: string

export const CLIENT_HEADER = 'PetalBook-Client'

// A version or build as the header carries it.
const VALUE = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/
export const webBuild = typeof __PB_BUILD__ === 'string' && VALUE.test(__PB_BUILD__) ? __PB_BUILD__ : 'dev'

export function browserOs(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints ?? 0): string {
  if (/Windows/.test(ua)) return 'windows'
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios'
  if (/Android/.test(ua)) return 'android'
  // An iPad says it is a Mac; a Mac has no touch screen.
  if (/Mac OS X|Macintosh/.test(ua)) return touchPoints > 1 ? 'ios' : 'macos'
  if (/CrOS/.test(ua)) return 'chromeos'
  return /Linux|X11/.test(ua) ? 'linux' : 'other'
}

// The system this client runs on: what the app says, else what the browser says.
export const clientOs = (): string => shellIdentity()?.os ?? browserOs()

// The app's version is in what the shell is. One that says none there, or none that can be compared, is asked (shell.info),
// and answers after the page has begun.
const VERSION = /^\d+(\.\d+){0,3}(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/
let asked: object | null = null
let appVersion = ''
let coming: Promise<boolean> | null = null
function learnVersion() {
  const shell = shellNow()
  if (shell === asked) return
  asked = shell
  held = null
  appVersion = ''
  coming = null
  const own = shellIdentity()?.version
  if (typeof own === 'string' && VERSION.test(own) && VALUE.test(own)) {
    appVersion = own
    return
  }
  coming = shellInfo().then((info) => {
    if (asked !== shell) return false
    coming = null
    if (!info || !VALUE.test(info.app)) return false
    appVersion = info.app
    return true
  })
}

// While the shell has not answered, requests say no version: resolves to whether one was learned. Null in a browser and
// once the shell has answered.
export function versionToCome(): Promise<boolean> | null {
  if (!shellIdentity()) return null
  learnVersion()
  return coming
}

// Until then nothing is asked of a server; but a shell that never answers holds nothing up for longer than this.
export const VERSION_WAIT_MS = 2_000
let held: Promise<unknown> | null = null
export function versionSettled(): Promise<unknown> | null {
  const waits = versionToCome()
  return waits && (held ??= Promise.race([waits, new Promise((r) => setTimeout(r, VERSION_WAIT_MS))]))
}

export function clientHeader(): string {
  const shell = shellIdentity()
  if (!shell) return `web/${webBuild} (os ${browserOs()}; web ${webBuild})`
  learnVersion()
  return `${shell.platform}/${appVersion || 'unknown'} (os ${shell.os}; bridge ${shell.bridge}; web ${webBuild})`
}

const SYSTEMS: Record<string, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  ios: 'iOS',
  android: 'Android',
  chromeos: 'ChromeOS',
}
const BROWSERS: Record<string, string> = {
  chrome: 'Chrome',
  edge: 'Edge',
  firefox: 'Firefox',
  safari: 'Safari',
  opera: 'Opera',
}

// The system as people write it; "" for one without a name of its own.
export const systemName = (os: string): string => SYSTEMS[os] ?? ''

const joined = (...parts: string[]) => parts.filter(Boolean).join(' ')

function appName(platform: string, os: string): string {
  // A phone's app names its system whether or not it was sent.
  const system = SYSTEMS[platform === 'desktop' ? os : platform]
  return system ? tcl.app(system) : tcl.desktopApp
}

// "PetalBook for Windows 1.2.0", "Chrome · Windows"; "" where nothing is known.
export function clientName(c: Client | null | undefined): string {
  if (!c?.platform) return ''
  if (c.platform !== 'web') return joined(appName(c.platform, c.os), c.version)
  const browser = BROWSERS[c.browser] ?? (c.browser ? tcl.otherBrowser : tcl.browser)
  return [browser, SYSTEMS[c.os]].filter(Boolean).join(' · ')
}

// A client as the usage overview counts it: "desktop.windows", "ios", "web.chrome", "app", "web", "unknown".
export function clientIdName(id: string): string {
  if (id === 'app') return tcl.allApps
  if (id === 'web') return tcl.allBrowsers
  const [platform, rest = ''] = id.split('.')
  if (platform === 'web') return BROWSERS[rest] ?? tcl.otherBrowser
  if (platform === 'desktop' || platform === 'ios' || platform === 'android') return appName(platform, rest)
  return tcl.unknown
}

// The browser and system a user agent names, in a few words: "Firefox · Linux". Anything it cannot read is shown as it
// is (cut), because an administrator may know better than the parser.
export function deviceOf(ua: string): string {
  if (!ua) return ''
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : /curl\//.test(ua)
              ? 'curl'
              : ''
  const system = /Windows/.test(ua)
    ? 'Windows'
    : /iPhone|iPad/.test(ua)
      ? 'iOS'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux|X11/.test(ua)
            ? 'Linux'
            : ''
  if (!browser && !system) return ua.length > 60 ? ua.slice(0, 60) + '…' : ua
  return [browser, system].filter(Boolean).join(' · ')
}

// This client's own name, as the details of an error carry it.
export function ownClientName(): string {
  const shell = shellIdentity()
  if (!shell) return deviceOf(navigator.userAgent) || tcl.browser
  learnVersion()
  return joined(appName(shell.platform, shell.os), appVersion)
}
