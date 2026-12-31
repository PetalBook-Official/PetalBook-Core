import { Fragment, useLayoutEffect, useRef, type ReactNode } from 'react'
import { arrive } from '@/components/ui/arrive'
import { drawnPage } from '@/lib/pageMotion'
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
  back,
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
  // Before the title, on its line: the way back to the list this page was opened from.
  back?: ReactNode
  leading?: ReactNode
  meta?: ReactNode
  tabs?: { key: string; label: string; to: string; preload?: () => void }[]
  tabsLabel?: string
  active?: string
  // Changes with the tab or the section (`section/tab`), so the content fades in again.
  contentKey: string
  narrow?: boolean
  // What stands between the tab bar and the content on every tab (a warning).
  before?: ReactNode
  children: ReactNode
}) {
  // The content fades in where it takes the place of another, and with it the title and the tabs where they are another
  // section's; the first one is simply there (what brought the page has its own motion).
  const content = useRef<HTMLDivElement>(null)
  const shown = useRef({ contentKey, title })
  useLayoutEffect(() => {
    const was = shown.current
    shown.current = { contentKey, title }
    const el = content.current
    if (!el || was.contentKey === contentKey) return
    arrive([...(was.title === title ? el : el.parentElement!).children], undefined, !drawnPage())
  }, [contentKey, title])
  return (
    <AdminPageHeader
      title={title}
      description={description}
      actions={actions}
      back={back}
      leading={leading}
      meta={meta}
      tabbed={!!tabs && tabs.length > 1}
    >
      {tabs && tabs.length > 1 && <AdminTabs tabs={tabs} active={active} label={tabsLabel} />}
      {before}
      <div data-slot="admin-page-content" ref={content} className={`min-w-0 ${narrow ? ADMIN_READABLE : ''}`}>
        <Fragment key={contentKey}>{children}</Fragment>
      </div>
    </AdminPageHeader>
  )
}
