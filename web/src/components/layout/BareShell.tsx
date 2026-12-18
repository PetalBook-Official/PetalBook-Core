import { Outlet } from 'react-router'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { SidebarProvider } from '@/components/ui/sidebar'

// What a page that has no app around it still needs from the shell: the pages the gate can show in its place (not found,
// a space that is switched off) have a top bar, and the top bar reads the sidebar's state. There is no sidebar here.
export function BareShell() {
  return (
    <SidebarProvider open={false}>
      <main className="min-w-0 flex-1">
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>
    </SidebarProvider>
  )
}
