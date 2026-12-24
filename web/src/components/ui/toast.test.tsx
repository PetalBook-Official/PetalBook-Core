// @vitest-environment jsdom
import { act } from 'react'
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync, existsSync } from 'node:fs'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { t } from '@/i18n'
import { en } from '@/i18n/en-US'
import { zhCN } from '@/i18n/zh-CN'
import { contrast } from '@/lib/contrast'
import { palettes } from '@/lib/palettes'
import { ThemeProvider } from '@/providers/theme'
import { installDomShims, settle } from '@/testing/harness'
import { createRoot, type Root } from 'react-dom/client'

// The notices (ui/sonner, toast.css): the app's own capsule, not sonner's box.

let host: HTMLDivElement
let root: Root
const width = window.innerWidth
beforeEach(() => installDomShims())
afterEach(async () => {
  await act(async () => void toast.dismiss())
  await act(async () => root?.unmount())
  host?.remove()
  document.body.innerHTML = ''
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
})

async function show(narrow = false) {
  if (narrow) {
    window.matchMedia = ((q: string) => ({
      matches: q.includes('max-width: 767px'),
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    })) as unknown as typeof window.matchMedia
  }
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () =>
    root.render(
      <ThemeProvider>
        <Toaster />
      </ThemeProvider>,
    ),
  )
  await act(async () => {
    toast.success('Saved to the inbox', {
      action: { label: 'Open', onClick: () => {} },
      cancel: { label: 'Undo', onClick: () => {} },
      closeButton: true,
    })
  })
  await settle(() => document.querySelector('[data-sonner-toast]') !== null, 'the notice')
  return document.querySelector<HTMLElement>('[data-sonner-toast]')!
}

describe('a notice', () => {
  it('takes none of sonner’s look, and its buttons are 44 px to the touch without growing to the eye', async () => {
    const it = await show()
    expect(it.dataset.styled).toBe('false')
    for (const b of it.querySelectorAll('button')) expect(b.className, b.textContent ?? '').toContain('touch-hit')
    expect(it.querySelectorAll('button')).toHaveLength(3)
  })

  // Sonner's own are English, whatever the language of the page.
  it('names its region and its close button in the language in use', async () => {
    const it = await show()
    const region = it.closest('section')!
    expect(region.getAttribute('aria-label')).toMatch(new RegExp(`^${t.common.notices} `))
    expect(it.querySelector('[data-close-button]')!.getAttribute('aria-label')).toBe(t.common.closeNotice)
    expect([en.common.notices, zhCN.common.notices]).toEqual(['Notifications', '通知'])
    expect([en.common.closeNotice, zhCN.common.closeNotice]).toEqual(['Close notification', '关闭通知'])
  })

  it('puts the main one of two actions last', async () => {
    const it = await show()
    expect([...it.querySelectorAll('[data-button]')].map((b) => b.textContent)).toEqual(['Undo', 'Open'])
  })

  it('stands at the bottom right of a wide window', async () => {
    const it = await show()
    expect([it.dataset.yPosition, it.dataset.xPosition]).toEqual(['bottom', 'right'])
  })

  it('stands under the top bar of a phone', async () => {
    const it = await show(true)
    expect([it.dataset.yPosition, it.dataset.xPosition]).toEqual(['top', 'center'])
  })
})

describe('the look of a notice (toast.css)', () => {
  const css = (): string => {
    expect(existsSync('src/toast.css'), 'src/toast.css').toBe(true)
    return (readFileSync('src/toast.css', 'utf8') as string).replace(/\/\*[\s\S]*?\*\//g, '')
  }

  it('is part of the app’s style', () => {
    expect(readFileSync('src/index.css', 'utf8')).toContain('@import "./toast.css";')
  })

  it('is that of what floats: the ground, the line and shadow, the blur; a capsule of one line, 18 px of more', () => {
    expect(css()).toContain('var(--bar-ground)')
    expect(css()).toContain('box-shadow: var(--bar-shadow)')
    expect(css()).toMatch(/backdrop-filter: blur\(/)
    expect(css()).toContain('border-radius: 20px;')
    expect(css()).toContain('border-radius: 18px;')
  })

  it('keeps 16 px from the sides and 10 from the top bar, and clear of the safe areas', () => {
    expect(css()).toContain('top: calc(var(--view-top) + var(--topbar-h) + 10px')
    expect(css()).toContain('left: calc(16px + var(--safe-left))')
    expect(css()).toContain('right: calc(16px + var(--safe-right))')
    expect(css()).toContain('var(--keyboard) + 10px')
    // The editor's bar at the bottom of a low window (--float-under, index.css).
    expect(css()).toContain('var(--edit-bar, 0px)')
  })

  it('moves in 150 to 250 ms, and not at all for a person who asked for that', () => {
    expect(css()).toContain('@media (prefers-reduced-motion: no-preference)')
    // The app's own durations (motion.css: 150 to 250 ms), and no number of its own.
    expect(css()).toContain('var(--transition-duration-base)')
    expect(css()).not.toMatch(/[\d.]m?s\b/)
  })
})

// `color-mix(in oklab, a, b share%)` of two `#rrggbb`, as `#rrggbb`: what the browser draws the ground and the words in.
function oklabMix(a: string, b: string, share: number): string {
  const lab = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }) as [number, number, number]
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl)
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
  }
  const x = lab(a)
  const [L, A, B] = lab(b).map((v, i) => (v * share) / 100 + x[i]! * (1 - share / 100)) as [number, number, number]
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  return `#${[
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
    .map((c) => {
      const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
      return Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`
}

describe('the words of a notice', () => {
  const read = (file: string) => (readFileSync(file, 'utf8') as string).replace(/\/\*[\s\S]*?\*\//g, '')
  const share = (css: string, id: string, name: string) => {
    const rule = new RegExp(`html\\[data-palette="${id}"\\]\\.dark \\{([^}]*)\\}`, 'g')
    for (const [, body] of css.matchAll(rule)) {
      const found = new RegExp(`${name}: ([\\d.]+)%`).exec(body!)
      if (found) return Number(found[1])
    }
    return 0
  }

  // The floating ground of a dark page is lighter than the page (bars.css), so a color chosen for the page can be too
  // faint on it. (The plain theme's colors are in oklch and far from the limit.)
  it('are 4.5:1 on their ground in every theme, the action’s and the quiet ones', () => {
    const toastCss = read('src/toast.css')
    const lift = Number(
      /\.dark \{\s*--bar-ground: color-mix\(in oklab, var\(--background\), var\(--foreground\) ([\d.]+)%/.exec(
        read('src/bars.css'),
      )![1],
    )
    const faint: string[] = []
    for (const p of palettes)
      for (const mode of ['light', 'dark'] as const) {
        const tones = p[mode]
        if (!tones) continue
        const dark = mode === 'dark'
        const ground = dark ? oklabMix(tones.bg, tones.fg, lift) : tones.bg
        for (const [what, color, name] of [
          ['action', tones.brand, '--toast-action-mix'],
          ['quiet', tones.mutedFg, '--toast-quiet-mix'],
        ] as const) {
          const drawn = oklabMix(color, tones.fg, dark ? share(toastCss, p.id, name) : 0)
          const ratio = contrast(drawn, ground)
          if (ratio < 4.5) faint.push(`${p.id} ${mode} ${what} ${ratio.toFixed(2)}`)
        }
      }
    expect(faint).toEqual([])
  })
})

describe('where a notice goes and how its action stands', () => {
  const css = () => (readFileSync('src/toast.css', 'utf8') as string).replace(/\/\*[\s\S]*?\*\//g, '')

  // A limit in rem moves with the reader's font size; the one that picks the position (useIsMobile) does not.
  it('parts phone from wide window at the same px as what picks the position', () => {
    const limit = Number(
      /MOBILE_BREAKPOINT = (\d+)/.exec(readFileSync('src/hooks/use-mobile.ts', 'utf8') as string)![1],
    )
    const limits = [...css().matchAll(/@media \(width (?:<|>=) ([^)]+)\)/g)].map((m) => m[1])
    expect(limits.length).toBeGreaterThan(0)
    expect([...new Set(limits)]).toEqual([`${limit}px`])
  })

  // Measured in a browser: a long message beside "Open Storage & sync" at 320 px had 74 px of text.
  it('takes the next row for the action when the text does not fit in one line beside it', () => {
    expect(css()).toMatch(/\[data-sonner-toast\] \{[^}]*flex-wrap: wrap;/)
    // The text has the row, beside an icon or alone, and does not give way to the action.
    expect(css()).toMatch(/\[data-content\] \{[^}]*flex: 1 0 auto;[^}]*max-width: 100%;/)
    expect(css()).toContain('max-width: calc(100% - 1rem - 10px);')
    // The close button stands outside the rows, at the top, so that the action does not take it along.
    expect(css()).toMatch(/\[data-close-button\]\[data-close-button\] \{[^}]*position: absolute;/)
    // A long label of its own wraps within the notice instead of running out of it.
    expect(css()).toMatch(/\[data-button\] \{[^}]*max-width: 100%;/)
  })

  // Room for the close button is for the text beside it: the two actions are a row below, and end where the notice does.
  it('ends the row of two actions at the right of the notice, beside a close button too', () => {
    const both = '\\[data-sonner-toast\\]:has\\(\\[data-cancel\\]\\):has\\(\\[data-close-button\\]\\)'
    expect(css()).toMatch(new RegExp(`${both} \\{[^}]*padding-right: 16px;[^}]*row-gap: 12px;`))
    expect(css()).toMatch(new RegExp(`${both} \\[data-content\\] \\{[^}]*padding-right: calc\\(3\\.25rem - 16px\\);`))
  })
})
