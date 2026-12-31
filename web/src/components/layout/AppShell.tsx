import { useEffect, useState, type CSSProperties } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router'
import { SidebarInset, SidebarProvider, useSidebar } from '@/components/ui/sidebar'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { FileOpsProvider } from '@/components/files/FileOps'
import { SearchDialogProvider } from '@/components/search/SearchDialog'
import { isSettingsPath, useOpenSettingsFront } from '@/components/settings/useSettings'
import { OnboardingHost } from '@/components/onboarding/OnboardingHost'
import { CopyHost } from '@/components/places/CopyHost'
import { BrowserNotifier } from '@/components/notifications/BrowserNotifier'
import { AppSidebar } from './AppSidebar'
import { BottomBar } from './BottomBar'
import { QuickCaptureProvider } from './QuickCapture'
import { SharedNoteProvider } from './SharedNote'
import { DropShortcut } from '@/components/drop/DropShortcut'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { useTenant } from './TenantProvider'
import { viewAsId } from '@/lib/viewAs'
import { useWideTouch, useWidthClass } from '@/hooks/use-width-class'
import { MainWidthProvider } from '@/hooks/use-main-width'
import { preloadSettingsWhenIdle, readUsualWhenIdle } from '@/lib/preload'
import { isAdminPath, realmOf } from '@/lib/realm'
import { Crossover } from '@/components/ui/motion'
import { useIsMobile } from '@/hooks/use-mobile'
import { tc } from '@/i18n/console'
import { SideHost } from './sideHost'
import { AdminAbsent } from './adminAbsent'
import { usePagePath } from './usePagePath'
import { useOfflineBarPlace } from '@/lib/offlineBar'
import { useNoticeColumn } from '@/lib/notices'
import { onMenuCommand } from '@/lib/shell'
import { followNavOpen } from '@/lib/navOpen'
import { rememberSidebar, sidebarOpenAt } from '@/lib/sidebarMemory'

// On a phone the sidebar is a drawer; it should close once a destination is picked.
function CloseMobileOnNavigate() {
  const { setOpenMobile } = useSidebar()
  const { pathname, search } = useLocation()
  useEffect(() => setOpenMobile(false), [pathname, search, setOpenMobile])
  return null
}

// "Settings" of a desktop app's menu bar. Settings that are open already stay on their page.
function MenuCommands() {
  const open = useOpenSettingsFront()
  const { pathname } = useLocation()
  const shown = isSettingsPath(pathname)
  useEffect(() => onMenuCommand((id) => id === 'preferences' && !shown && open()) ?? undefined, [open, shown])
  // A tapped reminder of a phone leads here (`nav.open`).
  const navigate = useNavigate()
  useEffect(() => followNavOpen((path) => void navigate(path)), [navigate])
  return null
}

export function AppShell() {
  // The administration has the app's frame, with contents of its own in the sidebar (but on a phone, where each has a
  // drawer of its own). An address of it that is none of the person's is an ordinary page (AdminAbsent).
  const page = usePagePath()
  useOfflineBarPlace()
  const [absent, setAbsent] = useState(false)
  const [wrapper, setWrapper] = useState<HTMLDivElement | null>(null)
  const isMobile = useIsMobile()
  const [sideHost, setSideHost] = useState<HTMLElement | null>(null)
  // An emergency proof opens the administration only: nothing that reads spaces, notifications or copies is started.
  const { emergency: proof, notFound } = useTenant()
  const inAdmin = isAdminPath(page) && !absent && !notFound
  const emergency = proof !== null
  // The code of the usual pages is read once the signed-in app is idle, so the first click on one does not wait for it,
  // nor for a connection that has gone (the sign-in and public pages never come here).
  useEffect(() => (emergency ? preloadSettingsWhenIdle() : readUsualWhenIdle()), [emergency])
  // Beside the page the sidebar is open on a desktop and collapsed on a tablet, until the person chooses at that
  // width (lib/sidebarMemory); crossing from one width class to another takes the other class's state.
  const cls = useWidthClass()
  const [main, setMain] = useState<HTMLElement | null>(null)
  useNoticeColumn(main)
  const [open, setOpen] = useState(() => sidebarOpenAt(cls))
  // (On a touch screen it starts open from another width than the class's.)
  const at = `${cls} ${useWideTouch()}`
  const [seen, setSeen] = useState(at)
  // It is as it is by the width, until it is pressed (ui/sidebar moves it otherwise then).
  const [byWidth, setByWidth] = useState(false)
  if (seen !== at) {
    setSeen(at)
    setOpen(sidebarOpenAt(cls))
    setByWidth(true)
  }
  return (
    <SidebarProvider
      ref={setWrapper}
      // The administration's folded rail of icons.
      style={{ '--sidebar-width-icon': 'calc(4rem + var(--side-l))' } as CSSProperties}
      open={open}
      onOpenChange={(next) => {
        rememberSidebar(cls, next)
        setOpen(next)
        setByWidth(false)
      }}
      byWidth={byWidth}
    >
      <QuickCaptureProvider>
        <SharedNoteProvider>
          <SearchDialogProvider>
            <FileOpsProvider>
              {/* Between the app and the administration a copy of the page left fades off the new one. */}
              <Crossover realm={realmOf(page)} root={wrapper} main={main}>
                <CloseMobileOnNavigate />
                <MenuCommands />
                <DropShortcut />
                {/* None of these in a view as a person: the notices and the tour are the
                  administrator's own, or the person's (lib/viewAs). */}
                {viewAsId() === null && !emergency && (
                  <>
                    <BrowserNotifier />
                    <OnboardingHost />
                    <CopyHost />
                  </>
                )}
                {(!isMobile || !inAdmin) && (
                  <AppSidebar app={!inAdmin}>
                    <div ref={setSideHost} className="contents" />
                  </AppSidebar>
                )}
                {/* The page is a container: what is inside it follows its own width, not the screen's. */}
                <SidebarInset
                  ref={setMain}
                  // Focus comes here when what had it is gone with a crossing, and the page's name is then read.
                  tabIndex={-1}
                  aria-label={inAdmin ? tc.title : undefined}
                  // Beside an open sidebar the page does not reach the window's left edge (titlebar.css).
                  className="@container/main min-w-0 outline-none max-md:pb-[calc(var(--bottom-inset)+1rem)] max-md:has-data-[full-height]:pb-(--bottom-inset) md:peer-data-[state=expanded]:[--bar-l:var(--sidebar-width)] print:pb-0"
                >
                  <SideHost value={sideHost}>
                    <AdminAbsent value={setAbsent}>
                      <MainWidthProvider el={main}>
                        <ErrorBoundary>
                          {/* An address of an organization that is not the person's: the ordinary page, and nothing else. */}
                          {notFound ? <NotFoundPage /> : <Outlet />}
                        </ErrorBoundary>
                      </MainWidthProvider>
                    </AdminAbsent>
                  </SideHost>
                </SidebarInset>
                {/* On a phone: the way around the app. (An emergency proof opens the administration, and nothing else.) */}
                {!emergency && <BottomBar />}
              </Crossover>
            </FileOpsProvider>
          </SearchDialogProvider>
        </SharedNoteProvider>
      </QuickCaptureProvider>
    </SidebarProvider>
  )
}
