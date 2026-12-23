import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'

// The drawer of a row is in the address (`?<name>=<id>`), so that Back closes it and a link opens it. What the drawer
// itself says in the address has names starting with `own`, and leaves with it.
export function useDrawerParam(name: string, own?: string) {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const open = params.get(name) ?? ''
  const show = (id: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set(name, id)
        return next
      },
      { state: { statsDrawer: name } },
    )
  // Going back has been asked for and the address has not changed yet: asking again would go two pages back.
  const leaving = useRef(false)
  useLayoutEffect(() => {
    leaving.current = false
  }, [location.key])
  const close = () => {
    // Opened from here: going back is what Back does. Opened by a link: the address just loses it.
    if ((location.state as { statsDrawer?: string } | null)?.statsDrawer === name) {
      if (leaving.current) return
      leaving.current = true
      void navigate(-1)
    } else
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.delete(name)
          if (own) for (const key of [...next.keys()]) if (key.startsWith(own)) next.delete(key)
          return next
        },
        { replace: true },
      )
  }
  return { open, show, close }
}
