import { describe, expect, it } from 'vitest'

// On a phone the system's back closes the topmost open layer (lib/layers). A layer that does not say it is open is
// passed over: back would then take the page away from under it. So the layers of the library are used through
// components/ui only, where each says it, and what is not one of them says it itself.

const sources = import.meta.glob<string>('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })
const files = Object.keys(sources)
  .map((f) => f.slice('/src/'.length))
  .filter((f) => !/\.test\.tsx?$/.test(f) && !f.startsWith('testing/'))
const read = (f: string) => sources[`/src/${f}`]

// What opens over the page. (A tooltip is no layer: it goes by itself and holds nothing to press.)
const LAYERS =
  /@base-ui\/react\/(dialog|alert-dialog|drawer|menu|menubar|context-menu|popover|select|combobox|autocomplete|preview-card|navigation-menu)['"]/

// Outside components/ui, with the reason.
const OUTSIDE: Record<string, string> = {
  'components/search/SearchDialog.tsx': 'says it itself (useLayer)',
  'components/settings/SettingsRoute.tsx': 'has an address of its own, which back leaves',
}

// Drawn by hand over the page, with a backdrop: each says it.
const BY_HAND = [
  'components/history/HistoryMode.tsx',
  'components/editor/BacklinksPanel.tsx',
  'components/editor/KeyboardBar.tsx',
  'components/search/SearchDialog.tsx',
]

// Never a step: what follows the typing (the `/` menu, page links, tags, the suggestions under a field) opens and
// closes with every letter.

describe('layers and the back of a phone', () => {
  it('the layers of the library are used through components/ui', () => {
    const found = files.filter((f) => !f.startsWith('components/ui/') && LAYERS.test(read(f)))
    expect(found.sort()).toEqual(Object.keys(OUTSIDE).sort())
  })

  it('each root in components/ui says when it is open', () => {
    const roots: string[] = []
    for (const f of files.filter((f) => f.startsWith('components/ui/') && LAYERS.test(read(f))))
      for (const line of read(f).split('\n'))
        if (/<\w+Primitive\.(Submenu)?Root\b/.test(line)) {
          roots.push(f)
          expect(line, f).toContain('{...useLayerRoot(props)}')
        }
    expect(roots.length).toBeGreaterThanOrEqual(7)
  })

  it('what is drawn by hand says it too', () => {
    for (const f of BY_HAND) expect(read(f), f).toMatch(/\buseLayer\(/)
  })

  // An app that slides the page away under the finger has to know that beforehand.
  it('what asks before the page is left says so', () => {
    const asking = files.filter((f) => /\buseBlocker\(/.test(read(f)))
    // Pages ask through this one.
    expect(asking).toContain('components/layout/LeaveQuestion.tsx')
    for (const f of asking) expect(read(f), f).toMatch(/\buseAsksToLeave\(/)
  })

  // It would follow the finger all the way, and come back. (The dialog of a space's general access does.)
  it('a dialog that does not close while it is sending says that it is', () => {
    const refusing = files
      .filter((f) => f !== 'components/sharing/MembersAccess.tsx')
      .flatMap((f) =>
        (read(f)!.match(/<\w*Dialog\b[^\n]*onOpenChange=\{\(o\) => !o && !\w+ && [^\n]*/g) ?? []).map((l) => [f, l]),
      )
    expect(refusing.length).toBeGreaterThanOrEqual(4)
    // (With `asks` it moves only a little at any time.)
    for (const [f, line] of refusing.filter(([, line]) => !/ asks /.test(line!)))
      expect(line, f).toContain(`busy={${/&& !(\w+) &&/.exec(line!)![1]}}`)
  })

  // In an app the layer goes with the finger (lib/backing), which has to know its element. The version history has none
  // of its own: it is the page, and only fades.
  it('each says what of it moves', () => {
    const popups = files
      .filter((f) => f.startsWith('components/ui/') && LAYERS.test(read(f)))
      .filter((f) => /Primitive\.Popup\b/.test(read(f)))
    expect(popups.length).toBeGreaterThanOrEqual(6)
    for (const f of popups) expect(read(f), f).toContain("useLayerPart('popup'")
    for (const f of BY_HAND.filter((f) => !f.endsWith('HistoryMode.tsx')))
      expect(read(f), f).toMatch(/useLayerPart\('popup'|\.take\('popup'/)
  })
})
