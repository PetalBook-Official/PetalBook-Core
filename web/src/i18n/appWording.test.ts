import { describe, expect, it } from 'vitest'

// The web's interface also runs inside the desktop and phone apps, so what a person reads there must not speak of a
// browser, its tabs, its address bar or reloading its page. This walks every message in both languages (a message that
// is a function is called with sample values) and fails on one that does and is not on the list below, and on an entry
// of the list that no longer does, so that the list stays true.

const modules = import.meta.glob<Record<string, unknown>>(
  ['./*/en-US.ts', './*/zh-CN.ts', './en-US.ts', './zh-CN.ts'],
  { eager: true },
)

// Every "tab" counts: the few that are the app's own tabs, or the key, are on the list.
const browserWord =
  /浏览器|标签页|地址栏|(刷新|重新加载)(本页|此页|页面)|请刷新|browser|address bar|\btabs?\b|\breload\b|refresh and|Safari|Chrome|Firefox/i

// Sample values for a message's parameters. Several at once, so that each branch of a message is read.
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
  } else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) yield* texts(x, `${path}.${k}`)
  }
}

// Each entry: the messages, by their paths, and why they may keep the word.
// A web-only entry has a text for the app beside it (its key with InApp, which is checked), or says why no app shows
// it. That the code chooses between them is for the tests of each place.
const twin = 'web only: the app has its own text (…InApp)'
const hidden = 'web only: the preferences have no such section in an app'
const own = "the app's own tabs, or the Tab key"
const searchWords = 'search words, never shown'
const elsewhere = 'changed in another branch: remove from this list when it is merged'
const allowed: Record<string, string> = {
  'notify.browser.heading': hidden,
  'notify.browser.help': hidden,
  'notify.browser.switch': hidden,
  'notify.browser.denied': hidden,
  'notify.browser.unsupported': hidden,
  'notify.browser.pre.title': hidden,
  'notify.browser.pre.body': hidden,
  'notify.browser.granted': hidden,
  'app.manage.openNewTab': twin,
  'app.search.hintNewTab': twin,
  'app.tenantVerify.passkeyUnsupported': twin,
  'signin.login.passkeyUnsupported': twin,
  'signin.passkeys.unsupported': twin,
  'signin.terms.opensNew': twin,
  'reverify.passkeyUnsupported': twin,
  'guide.newTab': twin,
  // Only where window.print is missing outside a phone app: a desktop app's window prints.
  'app.exporting.unavailable': 'no app shows it: an app either prints or has its own text',
  'admin.daily.languagesHelp': own,
  'storageTarget.noInstallations': own,
  'admin.daily.linesHelp': own,
  'app.pageMenu.keywords.newTab': searchWords,
  'app.editor.leaveFailed': elsewhere,
  'app.editor.leaveSignedOut': elsewhere,
  'app.editor.recoverHelp': elsewhere,
  'app.editor.leaveUnsaved': elsewhere,
  'app.conflict.olderDescription': elsewhere,
  'app.conflict.olderMine': elsewhere,
  'app.remote.unavailable.commitLocalHint': elsewhere,
  'app.modes.changedUnderBroken': elsewhere,
  'app.modes.leaveBroken': elsewhere,
  'app.modes.cannotSetAside': elsewhere,
  'app.modes.rescued.help': elsewhere,
}

function all(lang: 'en-US' | 'zh-CN'): [string, string][] {
  const out: [string, string][] = []
  for (const [file, mod] of Object.entries(modules)) {
    if (!file.endsWith(`/${lang}.ts`)) continue
    const area = file === `./${lang}.ts` ? 'app' : file.split('/')[1]
    for (const v of Object.values(mod)) out.push(...texts(v, area))
  }
  return out
}
const found = (lang: 'en-US' | 'zh-CN') => new Map(all(lang).filter(([, text]) => browserWord.test(text)))

describe('words that an app must not say', () => {
  const zh = found('zh-CN')
  const en = found('en-US')

  it('walks every module, into functions too', () => {
    expect(Object.keys(modules).length).toBeGreaterThan(100)
    const seen = [...texts({ a: (n: number) => (n === 1 ? 'in this browser' : 'here') }, 'x')]
    expect(seen.some(([, text]) => browserWord.test(text))).toBe(true)
  })
  it('no message speaks of a browser, but the allowed ones', () => {
    const bad = (m: Map<string, string>) => [...m].filter(([path]) => !(path in allowed)).map((x) => x.join(': '))
    expect(bad(zh)).toEqual([])
    expect(bad(en)).toEqual([])
  })
  it('each allowed message still does, in one language or the other', () => {
    // The other branch's group may lose its words in any order with this one: remove the group once it is merged.
    const gone = Object.keys(allowed).filter((p) => allowed[p] !== elsewhere && !zh.has(p) && !en.has(p))
    expect(gone).toEqual([])
  })
  it('each entry with a text for the app has it', () => {
    const paths = new Set(all('en-US').map(([path]) => path))
    expect(Object.keys(allowed).filter((p) => allowed[p] === twin && !paths.has(`${p}InApp`))).toEqual([])
  })
})
