import { ArrowLeft } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { t } from '@/i18n'
import { topBarBack } from './topBarStyles'

interface Entry {
  idx?: number
  key?: string
}
const entry = () => window.history.state as Entry | null

// Whether the app has a page before this one. The browser's entry is asked only when it is this page's own: with the
// settings open the page behind is drawn under another entry (AppPages), and then a page that was not the first one has.
export function useCanGoBack(): boolean {
  const key = useLocation().key
  const s = entry()
  return (s?.key ?? 'default') === key ? (s?.idx ?? 0) > 0 : key !== 'default'
}

// Goes to the page before in the app; with none, `up` takes this one's place, at its top. The position is read at the
// press. Both go through the router (and not `history.back`), so whatever watches the router's moves sees them.
export function useBack(up: string) {
  const navigate = useNavigate()
  return () => {
    if ((entry()?.idx ?? 0) > 0) void navigate(-1)
    else void navigate(up, { replace: true, state: { top: true } })
  }
}

// The way back at the top left of a page. `onBack` closes what is open over the page first.
export function BackButton({ up, onBack }: { up: string; onBack?: () => void }) {
  const back = useBack(up)
  return (
    <button
      type="button"
      data-slot="bar-back"
      data-stands="all"
      aria-label={t.nav.backTo}
      title={t.nav.backTo}
      className={topBarBack}
      onClick={onBack ?? back}
    >
      <ArrowLeft aria-hidden="true" className="size-6 pointer-coarse:size-5" />
    </button>
  )
}
