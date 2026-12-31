import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PALETTE_IDS } from '@/lib/palettes'

// public/theme-init.js runs before the bundle, so that the first frame has the colors that were chosen.
const script = Object.values(
  import.meta.glob('/public/theme-init.js', { query: '?raw', import: 'default', eager: true }),
)[0] as string
const root = document.documentElement
const start = (saved?: string) => {
  if (saved !== undefined) localStorage.setItem('pb.palette', saved)
  new Function(script)()
  return root.getAttribute('data-palette')
}

describe('the first frame', () => {
  beforeEach(() => void vi.stubGlobal('matchMedia', () => ({ matches: false })))
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
    root.removeAttribute('data-palette')
    root.classList.remove('dark')
  })
  it.each(PALETTE_IDS.filter((id) => id !== 'default'))('has the palette %s', (id) => {
    expect(start(id)).toBe(id)
  })
  it.each([undefined, 'default', '"><script>'])('has the default colors for %s', (saved) => {
    expect(start(saved)).toBeNull()
  })
})
