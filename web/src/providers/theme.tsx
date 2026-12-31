// Light / dark / follow-system, as a class on <html>, and a color palette, as
// `data-palette` on <html> (src/lib/palettes.ts; the colors are CSS variables
// in index.css). Small enough to own: the usual library injects a <script> from
// inside a React component, which React 19 logs as an error on every load.
//
// Both are also applied before first paint by public/theme-init.js, so there is
// no flash of the wrong mode or of the default colors. That file does not know
// which palettes there are: this module looks again as it loads.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { isPaletteId, type PaletteId } from '@/lib/palettes'
import { lastingStorage } from '@/lib/lastingStorage'
import { motionOk } from '@/lib/motion'
import { setShellColors, setShellTheme } from '@/lib/shell'
import { appColors } from '@/lib/appColors'

export type Theme = 'light' | 'dark' | 'system'
const KEY = 'theme'
const query = '(prefers-color-scheme: dark)'

function stored(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

const PALETTE_KEY = 'pb.palette'

export function storedPalette(): PaletteId {
  try {
    const v = localStorage.getItem(PALETTE_KEY)
    return isPaletteId(v) ? v : 'default'
  } catch {
    return 'default'
  }
}

// The default palette is no attribute at all: it is the CSS as it always was.
export function applyPalette(id: PaletteId) {
  if (typeof document === 'undefined') return
  if (id === 'default') document.documentElement.removeAttribute('data-palette')
  else document.documentElement.setAttribute('data-palette', id)
}

// At module load, before React renders anything.
applyPalette(storedPalette())

// The colors go over from the old ones to the new: a picture of the page as it was, which the browser takes, fades out
// over the page (motion.css, `pb-theme`). It costs the same however much is on the page, where a transition on every
// element takes longer the longer the page is. Only the old page is a picture: the new one is the page itself, which takes
// every press and key meanwhile.
let moving: ViewTransition | null = null
function moveColors(change: () => void) {
  if (!motionOk() || typeof document.startViewTransition !== 'function' || document.visibilityState === 'hidden')
    return change()
  const { classList } = document.documentElement
  classList.remove('pb-theme')
  const move = document.startViewTransition(() => {
    change()
    classList.add('pb-theme')
  })
  moving = move
  const done = () => {
    if (moving !== move) return
    moving = null
    classList.remove('pb-theme')
  }
  // One that is cut short (another choice, a tab that is hidden) has still made its change.
  move.ready.catch(() => {})
  move.finished.then(done, done)
}

interface ThemeContext {
  theme: Theme
  setTheme: (t: Theme) => void
  // Whether the dark form is what is showing right now (the choice, or the system's when following it).
  dark: boolean
  palette: PaletteId
  setPalette: (p: PaletteId) => void
}
const Ctx = createContext<ThemeContext>({
  theme: 'system',
  setTheme: () => {},
  dark: false,
  palette: 'default',
  setPalette: () => {},
})

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(stored)
  const [palette, setPaletteState] = useState<PaletteId>(storedPalette)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(query).matches)

  useEffect(() => {
    const mql = window.matchMedia(query)
    const on = () => setSystemDark(mql.matches)
    mql.addEventListener('change', on)
    return () => mql.removeEventListener('change', on)
  }, [])

  const dark = theme === 'dark' || (theme === 'system' && systemDark)
  const drawn = useRef(dark)
  useEffect(() => {
    const apply = () => {
      document.documentElement.classList.toggle('dark', dark)
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
    }
    // Not when the page is first drawn: there is nothing it comes from.
    if (drawn.current === dark) apply()
    else moveColors(apply)
    drawn.current = dark
  }, [dark])

  // An app may have put the choice back after this file was read.
  useEffect(() => applyPalette(storedPalette()), [])

  // A shell draws what is around the page (menus, dialogs, the window's controls) in the same light or dark.
  useEffect(() => setShellTheme(theme), [theme])
  // And in the colors of the palette, at the start and as soon as another is chosen.
  useEffect(() => setShellColors(appColors(palette)), [palette])

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t)
    try {
      lastingStorage()?.setItem(KEY, t)
    } catch {
      // Storage blocked: the choice lasts until the page is closed.
    }
  }, [])

  const setPalette = useCallback((p: PaletteId) => {
    setPaletteState(p)
    moveColors(() => applyPalette(p))
    try {
      if (p === 'default') lastingStorage()?.removeItem(PALETTE_KEY)
      else lastingStorage()?.setItem(PALETTE_KEY, p)
    } catch {
      // Storage blocked: the choice lasts until the page is closed.
    }
  }, [])

  const value = useMemo(
    () => ({ theme, setTheme, dark, palette, setPalette }),
    [theme, setTheme, dark, palette, setPalette],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useTheme = () => useContext(Ctx)
