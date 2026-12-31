import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'

// What the page was opened with in a parameter of its address, which is then taken out: said once, and not again after a
// reload.
export function useParamOnce(name: string): string | null {
  const [params, setParams] = useSearchParams()
  const [value] = useState(() => params.get(name))
  const there = params.has(name)
  useEffect(() => {
    if (!there) return
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        next.delete(name)
        return next
      },
      { replace: true },
    )
  }, [there, name, setParams])
  return value
}
