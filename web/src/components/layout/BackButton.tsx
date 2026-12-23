import { ArrowLeft } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { t } from '@/i18n'
import { topBarBack } from './topBarStyles'

interface Entry {
  idx?: number
  key?: string
}
const entry = () => window.history.state as Entry | null

// Whether the app has a page before this one, by the position of the browser's entry. With the settings open the page
// behind is drawn under another entry (AppPages), one above its own.
export function useCanGoBack(): boolean {
  const key = useLocation().key
  const s = entry()
  const own = (s?.key ?? 'default') === key
  return (s?.idx ?? 0) > (own ? 0 : 1)
}

// When Back was last pressed: on a phone the sidebar's button may come to stand where it was (SidebarToggle).
let pressed = -Infinity
export const justWentBack = () => performance.now() - pressed < 400

// Where Back leads with no page before: an address, or what finds it out at the press.
export type Up = string | (() => string)

// Goes to the page before in the app; with none, `up` takes this one's place, at its top. The position is read at the
// press. Both go through the router (and not `history.back`), so whatever watches the router's moves sees them.
export function useBack(up: Up) {
  const navigate = useNavigate()
  return () => {
    if ((entry()?.idx ?? 0) > 0) void navigate(-1)
    else void navigate(typeof up === 'function' ? up() : up, { replace: true, state: { top: true } })
  }
}

// The way back at the top left of a page. `onBack` closes what is open over the page first.
export function BackButton({ up, onBack }: { up: Up; onBack?: () => void }) {
  const back = useBack(up)
  return (
    <button
      type="button"
      data-slot="bar-back"
      data-stands="all"
      aria-label={t.nav.backTo}
      title={t.nav.backTo}
      className={topBarBack}
      onClick={() => {
        pressed = performance.now()
        ;(onBack ?? back)()
      }}
    >
      <ArrowLeft aria-hidden="true" className="size-6 pointer-coarse:size-5" />
    </button>
  )
}
