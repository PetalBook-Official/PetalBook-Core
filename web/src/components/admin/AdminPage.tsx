import type { ReactNode } from 'react'
import { AdminPageHeader } from './AdminPageHeader'
import { AdminTabs } from './AdminTabs'

// The one frame of a console page with pages (tabs): the header (title, line of help, primary action), the tab bar and the
// content, in that order and in the same place for every tab, so that switching tabs moves none of the three. A page that
// has one page only has no tab bar and is otherwise the same. `narrow` keeps the content of a tab that is a form to a
// readable width, at the left edge the others start from; the frame itself is as wide for a tab as for its neighbours.
export function AdminPage({
  title,
  description,
  actions,
  leading,
  meta,
  tabs,
  tabsLabel,
  active,
  contentKey,
  narrow,
  before,
  children,
}: {
  title: string
  description?: string
  actions?: ReactNode
  leading?: ReactNode
  meta?: ReactNode
  tabs?: { key: string; label: string; to: string }[]
  tabsLabel?: string
  active?: string
  // Changes with the tab, so the content fades in again.
  contentKey: string
  narrow?: boolean
  // What stands between the tab bar and the content on every tab (a warning).
  before?: ReactNode
  children: ReactNode
}) {
  return (
    <AdminPageHeader title={title} description={description} actions={actions} leading={leading} meta={meta}>
      {tabs && tabs.length > 1 && <AdminTabs tabs={tabs} active={active} label={tabsLabel} />}
      {before}
      <div
        data-slot="admin-page-content"
        className={`min-w-0 animate-in duration-150 fade-in-0 ${narrow ? 'max-w-6xl' : ''}`}
        key={contentKey}
      >
        {children}
      </div>
    </AdminPageHeader>
  )
}
