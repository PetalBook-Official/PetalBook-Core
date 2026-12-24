import type { ReactNode } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useSidebar } from '@/components/ui/sidebar'
import { isMac, withShortcut } from '@/components/editor/shortcuts'
import { useTitleBar } from '@/lib/titleBar'
import { useWindowHistory } from '@/lib/windowHistory'
import { t } from '@/i18n'
import { AppMenuButton, RowMenuButton } from './AppMenuButton'
import { SidebarToggle } from './SidebarToggle'

// The buttons at the start of a window without a title bar (apps.md §7.5): the menu, the sidebar's, Back and Forward,
// as one group of one size. With controls at the left the whole group follows them, in the sidebar's head while it is
// open and in the top bar while it is not, at the same place in the window. Otherwise the sidebar's head has the menu
// and the toggle at its two ends, and Back and Forward start the top bar. A browser has its own Back and Forward: there
// the top bar has the toggle alone, as it always did.

// One size in both rows, so that nothing moves as the sidebar opens and closes. To a finger the gap is wider, and the
// tap areas (touch-hit) do not reach the next button.
const SIZE = 'size-7 pointer-coarse:size-7 shrink-0'
const GROUP = 'flex shrink-0 items-center gap-1 pointer-coarse:gap-2'

function HistoryButtons() {
  const { canGoBack, canGoForward } = useWindowHistory()
  const step = (label: string, keys: string, can: boolean, by: number, icon: ReactNode) => (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      // It keeps the focus when the last step is gone.
      focusableWhenDisabled
      disabled={!can}
      className={`${SIZE} aria-disabled:pointer-events-none aria-disabled:opacity-50`}
      aria-label={label}
      title={withShortcut(label, keys)}
      onClick={() => window.history.go(by)}
    >
      {icon}
    </Button>
  )
  const mac = isMac()
  return (
    <>
      {step(t.nav.back, mac ? 'Mod-[' : 'Alt-ArrowLeft', canGoBack, -1, <ArrowLeft />)}
      {step(t.nav.forward, mac ? 'Mod-]' : 'Alt-ArrowRight', canGoForward, 1, <ArrowRight />)}
    </>
  )
}

type Row = 'sidebar' | 'topbar'

function Group({ where }: { where: Row }) {
  const { start, banner } = useTitleBar()
  const { isMobile, state } = useSidebar()
  // Whether the group is in the sidebar's head. Under a banner the controls are not over the head.
  const docked = !isMobile && state === 'expanded'
  const inHead = docked && start && !banner
  if ((where === 'sidebar') !== inHead) return null
  return (
    <div data-slot="window-buttons" data-stands="all" className={GROUP}>
      {/* Each of the two is drawn in the row that has it: with controls at the right, not in the top bar of an open sidebar. */}
      <AppMenuButton where={where} className={SIZE} />
      <SidebarToggle where={where} className={SIZE} always />
      <HistoryButtons />
    </div>
  )
}

// The same group in a row of the administration, which has a sidebar of its own: the menu where that row holds it, what
// opens the sections on a narrow window, and Back and Forward.
export function AdminWindowButtons({ menu, children }: { menu: boolean; children?: ReactNode }) {
  return (
    <div data-slot="window-buttons" data-stands="all" className={GROUP}>
      {menu && <RowMenuButton className={SIZE} />}
      {children}
      <HistoryButtons />
    </div>
  )
}

// `drawer` false: the page has something of its own where a browser's top bar has the button of a phone's drawer.
// (In the sidebar's head beside the system's buttons alone: elsewhere the head has the toggle at its end, AppSidebar.)
export function WindowButtons({ where, drawer = true }: { where: Row; drawer?: boolean }) {
  if (useTitleBar().on) return <Group where={where} />
  return where === 'sidebar' || drawer ? <SidebarToggle where={where} /> : null
}
