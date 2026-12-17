import { createContext, useContext, type ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { startCollapsed } from '@/components/admin/adminRail'
import { SECTION_SHAPE, type AdminShape } from '@/components/admin/adminShapes'
import { t } from '@/i18n'
import {
  ADMIN_MAIN,
  ADMIN_HEADER_LINE,
  ADMIN_HEADER_ROW,
  ADMIN_MAX,
  ADMIN_READABLE,
  ADMIN_RAIL_FOLDED,
  ADMIN_RAIL_OPEN,
  EDITOR_COLUMN,
  EDITOR_TOOLBAR_COLUMN,
  HOME_COLUMN,
  IMPORT_COLUMN,
  LIST_COLUMN,
  NARROW_COLUMN,
  SETTINGS_BODY,
  SETTINGS_DIALOG_SIZE,
  SETTINGS_NAV_WIDTH,
} from '@/components/layout/frames'

// What a page shows while it is read: bars in the places its content will be. One shape per kind of page, each in the
// container of the real page (components/layout/frames), so nothing moves when the page arrives. A shape that stands
// inside a container of the page (a panel, a dialog, a drawer) has none of its own.

// A shape is announced once: the outermost one of a tree is the status (busy, with the words for a screen reader), and the
// shapes drawn inside it (a page in a frame, its cards in the page) are only bars.
const Inside = createContext(false)
function Busy({ slot, className, children }: { slot: string; className: string; children: ReactNode }) {
  const inside = useContext(Inside)
  if (inside)
    return (
      <div data-skeleton={slot} className={className}>
        {children}
      </div>
    )
  return (
    <div data-skeleton={slot} role="status" aria-busy="true" className={className}>
      <span className="sr-only">{t.common.loading}</span>
      <Inside.Provider value>{children}</Inside.Provider>
    </div>
  )
}

// A line of text: the bar sits in the middle of a line box of the text's own height, so a bar and the text it stands for
// have the same top.
function Line({
  line,
  bar,
  w,
  className = '',
  slot,
}: {
  line: string
  bar: string
  w: string
  className?: string
  slot?: string
}) {
  return (
    <div data-skeleton={slot} className={`flex items-center ${line} ${className}`}>
      <Skeleton className={`${bar} ${w}`} />
    </div>
  )
}

// A row of a form: the name and its line of help on the left, the control on the right (the settings' own row).
function FormRow({ wide }: { wide?: boolean }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-4 py-1">
      <div className="grid min-w-0 flex-1 gap-1.5">
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-3 w-4/5" />
      </div>
      <Skeleton className={`h-8 shrink-0 ${wide ? 'w-40' : 'w-16'}`} />
    </div>
  )
}

// The rows of whatever is being listed, as many as there are likely to be.
function ListRows({ rows }: { rows: number }) {
  return (
    <div className="divide-y rounded-lg border">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-12 items-center gap-3 px-3">
          <Skeleton className="size-6 shrink-0 rounded-full" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="ml-auto h-4 w-1/6" />
        </div>
      ))}
    </div>
  )
}

// A few rows that fill the width of the card, dialog or drawer they are in.
export function PanelSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <Busy slot="panel" className="grid w-full gap-3">
      {Array.from({ length: rows }, (_, i) => (
        <FormRow key={i} />
      ))}
    </Busy>
  )
}

// A section of the settings or of the console loading as a whole: its heading and rule, then rows.
export function SectionSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <Busy slot="section" className="grid w-full grid-cols-1 gap-3">
      <div className="grid gap-0.5 border-b pb-2">
        <Line line="h-5" bar="h-4" w="w-40" />
        <Line line="h-4" bar="h-3" w="w-2/3" />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <FormRow key={i} />
      ))}
    </Busy>
  )
}

// A toolbar (a search field and a button) and the rows of a table or a list. Alone it fills the column it is in; `framed`
// gives it the column of a list page, for a route that has no page around it yet.
export function ListSkeleton({
  rows = 6,
  toolbar = true,
  framed,
}: {
  rows?: number
  toolbar?: boolean
  framed?: boolean
}) {
  return (
    <Busy slot="list" className={framed ? `${LIST_COLUMN} space-y-4` : 'w-full min-w-0 space-y-4'}>
      {toolbar && (
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-56 max-w-full" />
          <Skeleton className="ml-auto h-9 w-24" />
        </div>
      )}
      <ListRows rows={rows} />
    </Busy>
  )
}

// The figures of a console page (the overview's) and the two blocks of lists under them.
export function CardsSkeleton({ figures = 6 }: { figures?: number }) {
  return (
    <Busy slot="cards" className="grid min-w-0 gap-6">
      <div className="grid grid-cols-2 gap-3 @min-[40rem]:grid-cols-3">
        {Array.from({ length: figures }, (_, i) => (
          <Skeleton key={i} className="h-[4.4rem] rounded-lg" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 @min-[48rem]:grid-cols-2">
        <Skeleton className="h-72 rounded-lg" />
        <Skeleton className="h-72 rounded-lg" />
      </div>
    </Busy>
  )
}

// The head of a console page: the title, its line of help (two lines on a phone), the action at the end of the header, and
// the strip of tabs a page of several pages has; then cards, a table or a form. A page of one person or one tenant has a
// way back above and a picture before the title. It fills the console's page and adds no column.
export function AdminPageSkeleton({
  tabs,
  content = 'cards',
  actions,
  detail,
  readable,
}: {
  tabs?: boolean
  content?: AdminShape['content']
  actions?: boolean
  detail?: boolean
  // The content keeps the readable width (a form, a detail), at the left edge.
  readable?: boolean
}) {
  return (
    <Busy slot="admin-page" className={detail ? 'grid min-w-0 gap-3' : 'min-w-0 space-y-5'}>
      {detail && (
        <div data-skeleton="back" className="flex h-10 w-fit items-center lg:h-8">
          <Skeleton className="h-4 w-28" />
        </div>
      )}
      <div className="min-w-0 space-y-5">
        {/* The header's fixed shape (AdminPageHeader): the title's row of 40 px with the action at its end, and the line of
            help under it, always there. */}
        <div className="flex min-w-0 items-start gap-3">
          {detail && <Skeleton className="size-16 shrink-0 rounded-full" />}
          <div className="min-w-0 flex-1">
            <div className={`flex min-w-0 items-center gap-x-3 ${detail ? 'min-h-10' : ADMIN_HEADER_ROW}`}>
              <Line slot="title" line="min-w-0 flex-1" bar="h-6" w="w-48 max-w-full" />
              {actions && (
                <div data-skeleton="actions" className="ml-auto flex shrink-0 items-center justify-end gap-2">
                  <Skeleton className="h-9 w-32" />
                  <Skeleton className="h-9 w-28 max-sm:hidden" />
                </div>
              )}
            </div>
            <div className={`${ADMIN_HEADER_LINE} flex items-center`}>
              <Skeleton className="h-4 w-80 max-w-full" />
            </div>
          </div>
        </div>
        {tabs && (
          <div className="-mx-4 px-4 md:mx-0 md:px-0">
            <div data-skeleton="tabs" className="flex h-11 items-center gap-6 border-b px-3">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-14" />
            </div>
          </div>
        )}
        <div data-skeleton="content" className={`min-w-0 ${readable ? ADMIN_READABLE : ''}`}>
          {content === 'table' ? <ListSkeleton /> : content === 'form' ? <SectionSkeleton /> : <CardsSkeleton />}
        </div>
      </div>
    </Busy>
  )
}

// A whole console page before the console's own frame is there (its chunk is read, the scopes are asked): the rail, the
// trail's row and the page's column, in the console's own places.
export function AdminFrameSkeleton({ shape = SECTION_SHAPE.home }: { shape?: AdminShape }) {
  const folded = startCollapsed()
  return (
    <Busy slot="admin-frame" className="flex min-h-dvh w-full min-w-0 flex-col bg-background">
      {shape.scoped && (
        <div
          data-skeleton="scope-bar"
          className="flex h-[calc(3rem+max(env(safe-area-inset-top,0px),var(--viewas-h,0px)))] shrink-0 items-center gap-2 border-b border-info/30 bg-info-soft px-3 pt-[max(env(safe-area-inset-top),var(--viewas-h,0px))]"
        >
          <Skeleton className="h-4 w-56" />
        </div>
      )}
      <div className="flex min-w-0 flex-1">
        <aside
          className={`hidden shrink-0 border-r bg-sidebar md:block ${folded ? ADMIN_RAIL_FOLDED : ADMIN_RAIL_OPEN}`}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="hidden h-12 shrink-0 items-center border-b pl-8 md:flex">
            <Skeleton className="h-4 w-40" />
          </div>
          <div className="flex h-14 shrink-0 items-center border-b px-3 md:hidden">
            <Skeleton className="h-4 w-32" />
          </div>
          <main data-skeleton="admin-main" className={`@container/admin ${ADMIN_MAIN} ${ADMIN_MAX}`}>
            <AdminPageSkeleton
              tabs={shape.tabs}
              content={shape.content}
              actions={shape.actions}
              detail={shape.detail}
              readable={!shape.wide}
            />
          </main>
        </div>
      </div>
    </Busy>
  )
}

// The editor's page: the strip of tools (a page that can be written in has one), then the title, the line under it, the
// properties and the first lines of text, in the editor's column.
export function EditorSkeleton({ toolbar }: { toolbar?: boolean }) {
  return (
    <>
      {toolbar && (
        <div data-skeleton="editor-toolbar" className="border-b" aria-hidden="true">
          <div className={EDITOR_TOOLBAR_COLUMN}>
            <div className="flex h-9 items-center gap-2">
              <Skeleton className="h-5 w-48" />
            </div>
          </div>
        </div>
      )}
      <Busy slot="editor" className={EDITOR_COLUMN}>
        {/* The row of the page's icon, above the title. */}
        <div className="h-9" />
        <Line line="h-[2.7rem]" bar="h-8" w="w-2/3" />
        <Line line="mt-1 h-[1.76rem]" bar="h-5" w="w-1/2" />
        <div className="mt-4 mb-6 flex flex-col gap-2">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-6 w-1/4" />
        </div>
        <div className="grid gap-3">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="mt-3 h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </Busy>
    </>
  )
}

// The home page of a space: the greeting, the quick note, and the lists under it.
export function HomeSkeleton() {
  return (
    <Busy slot="home" className={HOME_COLUMN}>
      <div className="grid gap-4">
        <Line line="h-9" bar="h-7" w="w-1/2" />
        <Skeleton className="h-4 w-1/3" />
      </div>
      <div className="grid gap-2">
        <Line line="h-5" bar="h-4" w="w-24" />
        <Skeleton className="h-24 rounded-lg" />
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="grid gap-2">
          <Line line="h-5" bar="h-4" w="w-28" />
          <ListRows rows={3} />
        </div>
      ))}
    </Busy>
  )
}

// The strip above every page of the app (components/layout/TopBar): its height and its rule.
export function TopBarSkeleton() {
  return <div data-skeleton="topbar" aria-hidden="true" className="h-(--topbar-h) shrink-0 border-b" />
}

// The settings dialog before it is there: the dialog's size, the list of sections, the section's head and its body.
function SettingsDialogSkeleton() {
  return (
    <Busy
      slot="settings"
      className={`fixed inset-0 z-50 flex flex-col overflow-hidden bg-background md:inset-auto md:top-1/2 md:left-1/2 ${SETTINGS_DIALOG_SIZE} md:-translate-x-1/2 md:-translate-y-1/2 md:flex-row md:rounded-xl md:shadow-2xl md:ring-1 md:ring-foreground/10`}
    >
      {/* The list of sections: a column on a tablet and a desktop, a title row with the sections in a row on a phone. */}
      <aside
        className={`h-[6.3125rem] shrink-0 border-b md:h-auto md:border-r md:border-b-0 md:bg-sidebar ${SETTINGS_NAV_WIDTH}`}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex h-14 shrink-0 items-center border-b px-4 md:px-8">
          <Skeleton className="h-4 w-28" />
        </div>
        <div className="scroll-gutter min-h-0 flex-1 overflow-y-hidden">
          <div className={SETTINGS_BODY}>
            <SectionSkeleton rows={4} />
          </div>
        </div>
      </div>
    </Busy>
  )
}

export type RouteKind = 'editor' | 'home' | 'list' | 'narrow' | 'import' | 'settings' | 'admin'

// What a route shows while its chunk is read: the top bar and the shape of the kind of page it is.
export function RouteSkeleton({ kind }: { kind: RouteKind }): ReactNode {
  switch (kind) {
    case 'editor':
      return (
        <>
          <TopBarSkeleton />
          {/* Most people who open a page can write in it, and their page has the strip of tools. */}
          <EditorSkeleton toolbar />
        </>
      )
    case 'home':
      return (
        <>
          <TopBarSkeleton />
          <HomeSkeleton />
        </>
      )
    case 'list':
      return (
        <>
          <TopBarSkeleton />
          <ListSkeleton framed />
        </>
      )
    case 'narrow':
      return (
        <>
          <TopBarSkeleton />
          <div className={NARROW_COLUMN}>
            <ListSkeleton toolbar={false} />
          </div>
        </>
      )
    case 'import':
      return (
        <>
          <TopBarSkeleton />
          <div className={IMPORT_COLUMN}>
            <SectionSkeleton />
          </div>
        </>
      )
    case 'settings':
      return <SettingsDialogSkeleton />
    case 'admin':
      return <AdminFrameSkeleton />
  }
}
