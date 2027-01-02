// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { act } from 'react'
import { SidebarProvider } from '@/components/ui/sidebar'
import { AppShell } from '@/components/layout/AppShell'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { PageIcon } from './PageIcon'
import IconPickerBody from './IconPickerBody'
import { IconPicker } from './IconPicker'
import { ALL_ICONS, ALL_NAMES } from '@/lib/icons/lucideAll'
import { FORMER_NAMES } from '@/lib/icons/formerNames'
import { ICON_COLORS } from '@/lib/icons/colors'
import { readRecent } from '@/lib/icons/recent'
import { t } from '@/i18n'
import { CORE_ICONS } from '@/lib/icons/coreIcons'
// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readdirSync, readFileSync, statSync } from 'node:fs'

// Icons and colors: the full Lucide set is a chunk of its own, the picker searches its names, tags and Chinese
// aliases, eight colors have a light and a dark shade, and a folder's choice is kept and drawn.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const index = readFileSync('src/index.css', 'utf8')

describe('the icon of a name', () => {
  it('draws a core icon at once, an emoji as text, and an uncommon icon once the full set has loaded', async () => {
    m = await mount(
      <>
        <PageIcon icon="book-open" color="teal" />
        <PageIcon icon="🌸" />
        <PageIcon icon="atom" />
        <PageIcon icon="drum" color="red" />
      </>,
      { fixtures: true },
    )
    expect(document.querySelector('[data-icon="book-open"]')).not.toBeNull()
    expect((document.querySelector('[data-icon="book-open"]') as SVGElement).style.color).toBe('var(--icon-teal)')
    expect(document.querySelector('[data-icon="🌸"]')!.textContent).toBe('🌸')
    // "drum" is not among the core icons: it appears when the whole set is there.
    expect(CORE_ICONS['drum']).toBeUndefined()
    await settle(() => document.querySelector('svg[data-icon="drum"]') !== null, 'the uncommon icon')
  })

  it('has a light and a dark shade for each of the eight colors', () => {
    expect(ICON_COLORS).toHaveLength(8)
    for (const c of ICON_COLORS) {
      const light = new RegExp(`:root \\{[^}]*--icon-${c}: #[0-9a-f]{6}`)
      const dark = new RegExp(`\\.dark \\{[^}]*--icon-${c}: #[0-9a-f]{6}`)
      expect(index).toMatch(light)
      expect(index).toMatch(dark)
    }
  })
})

describe('a name that is a key of every object', () => {
  // `constructor` looks like a Lucide name; read from a plain object it would be Object's own constructor, which React
  // cannot draw. Such a name, from a file written by hand, is no icon.
  const names = ['constructor', 'valueof', 'tostring', '__proto__', 'toString', 'hasOwnProperty', 'isprototypeof']

  it('is drawn as no icon, and the fallback is drawn instead', async () => {
    m = await mount(
      <>
        {names.map((n) => (
          <PageIcon key={n} icon={n} fallback={<span data-fallback={n} />} />
        ))}
        <PageIcon icon="book-open" color="constructor" />
        <PageIcon icon="drum" />
      </>,
      { fixtures: true },
    )
    await settle(() => document.querySelector('svg[data-icon="drum"]') !== null, 'the whole set')
    expect(document.querySelector('svg[data-icon="constructor"]')).toBeNull()
    expect(document.querySelector('[data-fallback="constructor"]')).not.toBeNull()
    expect(document.querySelector('[data-fallback="valueof"]')).not.toBeNull()
    expect((document.querySelector('[data-icon="book-open"]') as SVGElement).style.color).toBe('')
  })

  it('in the recent icons does not break the picker', async () => {
    localStorage.setItem('pb.icons.recent', JSON.stringify(['constructor', 'valueof', 'book-open']))
    m = await mount(<IconPickerBody icon="" color="" onChange={() => {}} />, { fixtures: true })
    const recent = document.querySelector('[data-slot="icon-picker"] section [role="listbox"]')!
    const titles = [...recent.querySelectorAll('[role="option"]')].map((o) => o.getAttribute('title'))
    expect(titles).toEqual(['book-open'])
  })

  it('leaves room around the icons for the chosen frame and the focus ring, and keeps the search box its full height', async () => {
    m = await mount(<IconPickerBody icon="book-open" color="" onChange={() => {}} />, { fixtures: true })
    const picker = document.querySelector('[data-slot="icon-picker"]')!
    const scroller = picker.querySelector('.overflow-y-auto')!
    // The rings are drawn outside the buttons: the scroller pads them and stays where it was.
    expect(scroller.className).toMatch(/(^| )px-1( |$)/)
    expect(scroller.className).toContain('-mx-1')
    const search = picker.querySelector('input')!
    expect(search.className).toContain('h-11')
    // In a column that is short of room, the search box does not give up its height.
    expect(search.className).toContain('shrink-0')
  })

  it('is drawn by the name it had before, which the picker does not offer', () => {
    for (const [former, name] of Object.entries(FORMER_NAMES)) {
      expect(ALL_ICONS[former], former).toBeDefined()
      expect(ALL_ICONS[former]).toBe(ALL_ICONS[name])
      expect(ALL_NAMES).toContain(name)
      expect(ALL_NAMES).not.toContain(former)
    }
  })

  it('is refused by the server, whose list of names is the one the app ships', () => {
    const server = readFileSync('../internal/icons/lucide.txt', 'utf8').trim().split('\n')
    expect(server, 'run scripts/lucide-names.mjs').toEqual([...ALL_NAMES, ...Object.keys(FORMER_NAMES)].sort())
    expect(server).not.toContain('constructor')
  })
})

describe('the emoji of the picker', () => {
  it('keeps one emoji whole, cut by grapheme and not by UTF-16 unit', async () => {
    const saved: string[] = []
    m = await mount(
      <IconPicker
        open
        onOpenChange={() => {}}
        description=""
        icon=""
        color=""
        onSave={async (icon) => void saved.push(icon)}
      />,
      { fixtures: true },
    )
    const input = document.querySelector<HTMLInputElement>(`input[aria-label="${t.icons.emoji}"]`)!
    // A family is 11 UTF-16 units; 15 keycaps and a book cut at 16 would end in half a surrogate pair.
    for (const [typed, want] of [
      ['\u{1F469}\u{1F3FD}\u200d\u{1F4BB}x', '\u{1F469}\u{1F3FD}\u200d\u{1F4BB}'],
      ['1\ufe0f\u20e3'.repeat(5) + '\u{1F4DA}', '1\ufe0f\u20e3'],
      [
        '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}\u200d\u{1F466}\u{1F4DA}',
        '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}\u200d\u{1F466}',
      ],
    ]) {
      await type(input, typed)
      expect(input.value).toBe(want)
    }
  })
})

describe('the chunk of the whole set', () => {
  it('is imported statically only by the picker (itself a lazy chunk) and dynamically by the hook', async () => {
    const files: string[] = []
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = `${d}/${f}`
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.(ts|tsx)$/.test(f) && !/\.test\./.test(f)) files.push(p)
      }
    }
    walk('src')
    const users = files.filter((f) => /from '[^']*lucideAll'|from '\.\/lucideAll'/.test(readFileSync(f, 'utf8')))
    expect(users).toEqual(['src/components/icons/IconPickerBody.tsx'])
    expect(readFileSync('src/components/icons/IconPicker.tsx', 'utf8')).toContain(
      "chunk(() => import('./IconPickerBody'))",
    )
    expect(readFileSync('src/lib/icons/useIcons.ts', 'utf8')).toContain("import('./lucideAll')")
  })
})

describe('the picker', () => {
  const routes = (
    <SidebarProvider>
      <Routes>
        <Route path="/*" element={<AppShell />} />
      </Routes>
    </SidebarProvider>
  )
  const openPicker = async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void d.spaces[0].folders.push('Tang') },
      entries: ['/s/default/f/Tang'],
    })
    await settle(() => document.querySelector('[data-file-key="f:Tang"]') !== null, 'the folder in the tree')
  }
  const menuFor = async () => {
    const row = document.querySelector('[data-file-key="f:Tang"]')!
    await act(async () => {
      row.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, button: 2 }),
      )
    })
    await settle(
      () => [...document.querySelectorAll('[role="menuitem"]')].some((i) => i.textContent === t.icons.menu),
      'the menu',
    )
    await click([...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent === t.icons.menu))
    await settle(() => document.querySelector('[data-slot="icon-picker"]') !== null, 'the picker')
  }
  const search = (q: string) => type(document.querySelector<HTMLInputElement>('input[type="search"]')!, q)
  const names = () =>
    [...document.querySelectorAll('[data-slot="icon-picker"] [role="option"]')].map((o) => o.getAttribute('title'))

  it('puts the colors in a small row under the grid, and tints the grid with the one chosen', async () => {
    m = await mount(<IconPickerBody icon="book-open" color="blue" onChange={() => {}} />, { fixtures: true })
    const picker = document.querySelector('[data-slot="icon-picker"]')!
    const colors = picker.querySelector('[data-slot="icon-colors"]')!
    const list = picker.querySelector('[role="listbox"]')!
    // After the icons, not above them; small swatches that grow their hit area only to touch.
    expect(list.compareDocumentPosition(colors) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const radios = [...colors.querySelectorAll<HTMLElement>('[role="radio"]')]
    expect(radios).toHaveLength(ICON_COLORS.length + 1)
    for (const r of radios) {
      // 32 px, 36 px on a touch screen, with the 44 px hit area of touch-hit.
      expect(r.className).toContain('size-8')
      expect(r.className).toContain('pointer-coarse:size-9')
      expect(r.className).toContain('touch-hit')
      expect(r.getAttribute('aria-label')).toBeTruthy()
    }
    expect(radios.filter((r) => r.getAttribute('aria-checked') === 'true')).toHaveLength(1)
    expect(radios.find((r) => r.getAttribute('aria-checked') === 'true')!.getAttribute('aria-label')).toContain(
      t.icons.colors.blue,
    )
    // Every icon in the grid is drawn in the chosen color.
    const glyphs = [...list.querySelectorAll<SVGElement>('svg[data-icon]')]
    expect(glyphs.length).toBeGreaterThan(0)
    for (const g of glyphs) expect(g.style.color).toBe('var(--icon-blue)')
  })

  it('searches the names, the tags and the Chinese aliases', async () => {
    await openPicker()
    await menuFor()
    await search('book open')
    expect(names()).toContain('book-open')
    // A Lucide tag: "feather" is found by its tag "writing"/"quill" rather than by its name alone.
    await search('栀子')
    expect(names()).toContain('flower')
    await search('日历')
    expect(names()).toContain('calendar')
    await search('qqqqzzzz')
    expect(document.querySelector('[data-slot="icon-picker"]')!.textContent).toContain(t.icons.noResults)
  })

  it('keeps room for the icons in a low window, where the dialog scrolls', async () => {
    await openPicker()
    await menuFor()
    expect(document.querySelector('[data-slot="icon-picker"]')!.className).toMatch(/\bmin-h-56\b/)
    expect(document.querySelector('[data-layer="dialog"]')!.className).toContain('overflow-y-auto')
  })

  it('keeps what is chosen in space.yml, draws it in the tree, and lists it first next time', async () => {
    await openPicker()
    await menuFor()
    await search('日历')
    await click(document.querySelector('[data-slot="icon-picker"] [role="option"][title="calendar"]'))
    await click(document.querySelector('[role="radio"][aria-label*="蓝"], [role="radio"][aria-label*="Blue"]'))
    await click([...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === t.icons.save))
    await settle(
      () => document.querySelector('[data-file-key="f:Tang"] svg[data-icon="calendar"]') !== null,
      'the icon in the tree',
    )
    expect(
      (document.querySelector('[data-file-key="f:Tang"] svg[data-icon="calendar"]') as SVGElement).style.color,
    ).toBe('var(--icon-blue)')
    expect(m!.fx.requests.find((r) => r.url.endsWith('/folders/style'))?.body).toBe(
      JSON.stringify({ folder: 'Tang', icon: 'calendar', color: 'blue' }),
    )
    expect(readRecent()[0]).toBe('calendar')
  })
})
