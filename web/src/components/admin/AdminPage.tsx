import { useState, type ReactNode } from 'react'
import { ADMIN_READABLE } from '@/components/layout/frames'
import { AdminPageHeader } from './AdminPageHeader'
import { AdminTabs } from './AdminTabs'

// The one frame of a console page with pages (tabs): the header (title, line of help, primary action), the tab bar and the
// content, in that order and in the same place for every tab and every page, so that switching tabs (or pages) moves none
// of the three: the header has one fixed shape (AdminPageHeader). A page that has one page only has no tab bar and is
// otherwise the same. `narrow` keeps the content of a page that is a form or a detail to a readable width, at the left
// edge the others start from; the frame itself is as wide for every page.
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
  tabs?: { key: string; label: string; to: string; preload?: () => void }[]
  tabsLabel?: string
  active?: string
  // Changes with the tab or the section, so the content fades in again.
  contentKey: string
  narrow?: boolean
  // What stands between the tab bar and the content on every tab (a warning).
  before?: ReactNode
  children: ReactNode
}) {
  // The content fades in where it takes the place of another; the first one is simply there (what brought the page has
  // its own motion).
  const [first] = useState(contentKey)
  const [changed, setChanged] = useState(false)
  if (!changed && contentKey !== first) setChanged(true)
  return (
    <AdminPageHeader
      title={title}
      description={description}
      actions={actions}
      leading={leading}
      meta={meta}
      tabbed={!!tabs && tabs.length > 1}
    >
      {tabs && tabs.length > 1 && <AdminTabs tabs={tabs} active={active} label={tabsLabel} />}
      {before}
      <div
        data-slot="admin-page-content"
        className={`min-w-0 ${changed ? 'pb-fade' : ''} ${narrow ? ADMIN_READABLE : ''}`}
        key={contentKey}
      >
        {children}
      </div>
    </AdminPageHeader>
  )
}
