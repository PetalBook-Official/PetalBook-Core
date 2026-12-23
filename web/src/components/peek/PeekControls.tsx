import type { MouseEvent } from 'react'
import { Link } from 'react-router'
import { ChevronDown, ChevronUp, Maximize2, X } from 'lucide-react'
import { useUrls } from '@/api/hooks'
import type { PeekFrame } from '@/components/editor/editorFrame'
import { topBarButton } from '@/components/layout/topBarStyles'
import { t } from '@/i18n'

// 44 px to touch, where the bar's own buttons are 40: these are the panel's way out and along the list.
const peekButton = topBarButton
const ICON = 'size-4 pointer-coarse:size-5'

// The start of a peek's bar: close, open the full page, and the listing's previous and next page.
export function PeekControls({ frame, id }: { frame: PeekFrame; id: string }) {
  const urls = useUrls()
  // The full page is a link (a middle click opens it in a new tab); a plain click goes through the panel, which
  // closes itself on the way.
  const expand = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    frame.onExpand()
  }
  return (
    <div className="bar-group flex min-w-0 items-center gap-1">
      <button
        type="button"
        onClick={frame.onClose}
        aria-label={t.peek.close}
        title={t.peek.close}
        className={peekButton}
      >
        <X className={ICON} />
      </button>
      <Link to={urls.page(id)} onClick={expand} aria-label={t.peek.expand} title={t.peek.expand} className={peekButton}>
        <Maximize2 className={ICON} />
      </Link>
      {frame.step && (
        <>
          <button
            type="button"
            disabled={!frame.step.prev}
            onClick={() => frame.step?.go(-1)}
            aria-label={t.peek.prev}
            title={t.peek.prev}
            className={peekButton}
          >
            <ChevronUp className={ICON} />
          </button>
          <button
            type="button"
            disabled={!frame.step.next}
            onClick={() => frame.step?.go(1)}
            aria-label={t.peek.next}
            title={t.peek.next}
            className={peekButton}
          >
            <ChevronDown className={ICON} />
          </button>
        </>
      )}
    </div>
  )
}
