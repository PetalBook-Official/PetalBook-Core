import { createContext, useContext, useLayoutEffect } from 'react'

// An address of the administration that is not one for the person (they administer nothing, or there is no such
// organization) shows the ordinary page with the app's own sidebar beside it: the page says so here, before the first
// frame, as only the administration knows (layout/AppShell).
export const AdminAbsent = createContext<(absent: boolean) => void>(() => undefined)

export function useAdminAbsent() {
  const tell = useContext(AdminAbsent)
  useLayoutEffect(() => {
    tell(true)
    return () => tell(false)
  }, [tell])
}
