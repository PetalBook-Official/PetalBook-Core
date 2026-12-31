import type { ReactNode } from 'react'
import { useIsMobile } from '@/hooks/use-mobile'
import { useTitleBar } from '@/lib/titleBar'

// On a phone the bar at the bottom says which of its pages this is: Me and Notifications have no top bar there, and begin
// under the system's status. (A narrow window keeps the bar where the system's buttons stand in its row: nothing would be won without it.)
export function useNamedBelow(): boolean {
  const phone = useIsMobile()
  const { on, start, end } = useTitleBar()
  return phone && !on && !start && !end
}

// The name of such a page, for a screen reader.
export function HiddenTitle({ children }: { children: ReactNode }) {
  return <h1 className="sr-only">{children}</h1>
}
