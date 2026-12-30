// The words of a phone's local place (docs/design/apps.md §6.8): no text that can be reached there says "computer",
// "browser", 电脑, 本机 or 浏览器. Every message of both languages is read as that place picks it (i18n/onDevice), a
// message that is a function with sample values.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { onDevice } from './onDevice'

const modules = import.meta.glob<Record<string, unknown>>(
  ['./*/en-US.ts', './*/zh-CN.ts', './en-US.ts', './zh-CN.ts'],
  { eager: true },
)

const argSets: unknown[][] = [['⟦x⟧'], [1], [2], ['⟦x⟧', true], [2, '⟦x⟧', true], [2, '⟦x⟧', false]]
function* texts(v: unknown, path: string): Generator<[string, string]> {
  if (typeof v === 'string') yield [path, v]
  else if (typeof v === 'function') {
    for (const set of argSets) {
      let out: unknown
      try {
        out = (v as (...x: unknown[]) => unknown)(...Array.from({ length: 5 }, (_, i) => set[i] ?? set[0]))
      } catch {
        continue
      }
      yield* texts(out, path)
    }
  } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) yield* texts(x, `${path}.${k}`)
}

// What the local place never shows, and why: it has no account, no server to administer, no notices of the system.
const unreachable: RegExp[] = [
  /^(admin|console|manage|security|signin|reverify|oauth|tokens|mail|scim|domains|hosts|setup|ipPlaces|reportsAdmin|feedbackAdmin|systemStatus)\./,
  /^notify\.browser\.|^notify\.push\.denied$/,
  // Said in a browser only; the app has its own text beside each.
  /^app\.manage\.openNewTab$|^app\.search\.hintNewTab$|^app\.tenantVerify\.passkeyUnsupported$|^guide\.newTab$/,
  // Words that search finds an entry by, never shown.
  /^app\.pageMenu\.keywords\./,
]

const all = () => {
  const out: [string, string][] = []
  for (const [file, mod] of Object.entries(modules)) {
    const area = /^\.\/(en-US|zh-CN)\.ts$/.test(file) ? 'app' : file.split('/')[1]!
    for (const v of Object.values(mod)) out.push(...texts(onDevice(v), area))
  }
  return out
}

afterEach(() => {
  delete (window as { petalbookShell?: unknown }).petalbookShell
  vi.resetModules()
})

describe("the words of a phone's local place", () => {
  it('names no computer anywhere, and no browser where it can be read', () => {
    const found = all()
    expect(found.length).toBeGreaterThan(3000)
    expect(found.filter(([, text]) => /computer|电脑|本机/i.test(text))).toEqual([])
    expect(
      found.filter(([path, text]) => /browser|浏览器/i.test(text) && !unreachable.some((r) => r.test(path))),
    ).toEqual([])
  })

  it('reads a message that is a function, and leaves what is no text', () => {
    const pattern = /computer/
    const said = onDevice({ f: (n: number) => `${n} on this computer`, list: ['本机', '这台电脑'], pattern })
    expect([said.f(2), ...said.list]).toEqual(['2 on this device', '此设备', '此设备'])
    expect(said.pattern).toBe(pattern)
  })

  it.each([
    ['local', '此设备'],
    ['account', '这台电脑'],
  ])('are picked for the %s place as the page loads', async (place, word) => {
    ;(window as { petalbookShell?: unknown }).petalbookShell = {
      bridge: 1,
      platform: 'ios',
      place,
      calls: [],
      events: [],
      call: vi.fn(),
      on: vi.fn(),
    }
    vi.resetModules()
    const { t } = await import('./index')
    expect(t.local.save.upToDateName).toContain(word)
  })
})
