import { useEffect, useState } from 'react'
import { drawMath, katexNow, loadKatex, type Drawn } from './mathRender'

export interface MathState {
  // What was drawn, or why not; null while KaTeX loads.
  drawn: Drawn | null
  // The library could not be loaded.
  unavailable: boolean
}

export function useMath(value: string, display: boolean): MathState {
  const [katex, setKatex] = useState(katexNow)
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    if (katex) return
    let live = true
    loadKatex().then(
      (k) => live && setKatex(() => k),
      () => live && setUnavailable(true),
    )
    return () => {
      live = false
    }
  }, [katex])
  return { drawn: katex && value.trim() !== '' ? drawMath(katex, value, display) : null, unavailable }
}
