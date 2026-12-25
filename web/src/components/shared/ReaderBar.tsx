// The bar of a shared page shown alone: the app's own top bar (topBarStyles, bars.css) with the product's name and one
// way on. While it is too narrow it gives up, in this order, the name, the words of the way on for shorter ones, and
// those for an icon. The logo stays as it is.

import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router'
import { House, LogIn } from 'lucide-react'
import { useSession } from '@/api/hooks'
import { Logo } from '@/components/brand/Logo'
import { BarGroup } from '@/components/layout/BarStrip'
import { LanguageToggle } from '@/components/layout/LanguageMenu'
import { ThemeToggle } from '@/components/layout/ThemeToggle'
import { countGroups, pickFold } from '@/components/layout/topBarFold'
import { topBarButton, topBarFrame, topBarTextButton } from '@/components/layout/topBarStyles'
import { loginUrl } from '@/lib/auth'
import { useScrolledUnder, type Under } from '@/lib/scrolledUnder'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { tps } from '@/i18n/pageSharing'

// The steps after 0: no name, short words, an icon.
const LAST = 3

// What goes under the bar: the page. A strip of tools stuck under the bar has the fade then, as in the editor.
const under: Under = (bar) => {
  const main = bar.nextElementSibling
  if (main?.querySelector('.bar-strip')) return null
  return { box: main?.querySelector('[data-keyboard-scroller]'), window: true }
}

function useFit() {
  const bar = useRef<HTMLElement>(null)
  const end = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = bar.current!
    const last = end.current!
    const fit = () => {
      // With less motion every change of size still takes a moment (index.css): not while it is measured.
      el.dataset.measuring = ''
      const step = pickFold((s) => {
        el.dataset.fold = String(s)
        countGroups(el)
        const edge = el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight || '0')
        return el.scrollWidth <= el.clientWidth && last.getBoundingClientRect().right <= edge + 1
      }, LAST)
      el.dataset.fold = String(step)
      countGroups(el)
      delete el.dataset.measuring
    }
    fit()
    let frame = 0
    const refit = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    }
    // The window's width, the text's size, and the save state, which comes once the page may be edited.
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(refit)
    sizes?.observe(el)
    sizes?.observe(last)
    const parts = new MutationObserver(refit)
    parts.observe(last, { childList: true, subtree: true })
    return () => {
      cancelAnimationFrame(frame)
      sizes?.disconnect()
      parts.disconnect()
    }
  }, [])
  return { bar, end }
}

export function ReaderBar({
  back,
  onSignIn,
  status,
}: {
  // Where a sign-in comes back to.
  back: string
  onSignIn?: () => void
  // Where the editor says whether the text is saved.
  status: (place: HTMLElement | null) => void
}) {
  const session = useSession().data
  const { bar, end } = useFit()
  useScrolledUnder(bar, under)
  return (
    <header ref={bar} data-fold="0" data-stands="frame" className={`${topBarFrame}`}>
      {/* In the narrowest window beside the system's buttons there is room for one of the two, and one row. */}
      <Logo
        className={cn('size-6 shrink-0 rounded-md', session?.user && 'max-[359px]:in-data-window-controls:hidden')}
      />
      <span className="text-sm font-semibold whitespace-nowrap fold-1:sr-only">{t.appName}</span>
      <div ref={end} data-slot="bar-actions" className="ml-auto flex shrink-0 items-center gap-1.5">
        <BarGroup>
          <div
            ref={status}
            className="flex shrink-0 empty:hidden *:animate-[pb-fade_var(--transition-duration-fast)_ease-out] motion-reduce:*:animate-none pointer-coarse:*:w-(--bar-button)"
          />
          <LanguageToggle className={topBarButton} />
          <ThemeToggle className={topBarButton} />
        </BarGroup>
        {session?.mode === 'accounts' &&
          (session.user ? (
            <WayOn to="/" words={tps.reader.openApp} short={tps.reader.open} icon={<House />} />
          ) : (
            <WayOn to={loginUrl(back)} onClick={onSignIn} words={tps.reader.signIn} icon={<LogIn />} />
          ))}
      </div>
    </header>
  )
}

function WayOn({
  to,
  onClick,
  words,
  short,
  icon,
}: {
  to: string
  onClick?: () => void
  words: string
  short?: string
  icon: ReactNode
}) {
  return (
    <Link
      to={to}
      onClick={onClick}
      aria-label={words}
      title={words}
      className={`${topBarTextButton} fold-3:w-(--bar-button,2.25rem) fold-3:px-0`}
    >
      <span className={short ? 'fold-2:hidden' : 'fold-3:hidden'}>{words}</span>
      {short && <span className="hidden fold-2:inline fold-3:hidden">{short}</span>}
      <span aria-hidden="true" className="contents [&>svg]:hidden [&>svg]:size-4 fold-3:[&>svg]:block">
        {icon}
      </span>
    </Link>
  )
}
