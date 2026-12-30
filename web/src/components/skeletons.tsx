import { createContext, useContext, type ReactNode, type CSSProperties } from 'react'
import { usePlaceholder, Waiting } from '@/components/ui/arrive'
import { Skeleton } from '@/components/ui/skeleton'
import { sidebarOpenAt } from '@/lib/sidebarMemory'
import { SECTION_SHAPE, type AdminShape } from '@/components/admin/adminShapes'
import { useBackInBar } from '@/components/admin/listBack'
import { CARD_PAIRS, columns, HOME_GAP } from '@/components/admin/home/tileColumns'
import { PANEL } from '@/components/admin/Panel'
import { SETTING_COLS, SETTING_CTL, SETTING_HEAD, SETTING_ROW_SPACE } from '@/components/admin/settings/rowLayout'
import { t } from '@/i18n'
import {
  ADMIN_MAIN,
  ADMIN_HEADER_LINE,
  ADMIN_HEADER_ROW,
  ADMIN_MAX,
  ADMIN_READABLE,
  editorColumn,
  editorStrip,
  editorToolbarColumn,
  HISTORY_COLUMN,
  HOME_COLUMN,
  IMPORT_COLUMN,
  LIST_COLUMN,
  NARROW_COLUMN,
  SETTINGS_BODY,
  SETTINGS_DIALOG_SIZE,
  SETTINGS_HEAD,
  SETTINGS_NAV_WIDTH,
  sourceColumn,
} from '@/components/layout/frames'
import type { PageWidth } from '@/lib/pageWidth'
import {
  CARD_EDGE,
  GREETING_LINE,
  SECTION_BODY,
  SECTION_STACK,
  SETTING_ROW,
  SETTING_ROW_INLINE,
  SETTING_ROW_STACKED,
  SITE_RULE_LINES,
  SITE_SETTING_ROW,
  SITE_SWITCH,
  SITE_SWITCH_LINE,
  SITE_SWITCH_ROW,
  SITE_SWITCH_WIDE,
} from '@/lib/density'
import { ROW_LIST, ROW_LIST_OUT, ROW_ONE } from '@/lib/listRow'
import { AdminWindowButtons, WindowButtons } from '@/components/layout/WindowButtons'
import { useIsMobile } from '@/hooks/use-mobile'
import { useWidthClass } from '@/hooks/use-width-class'
import { topBarFrame } from '@/components/layout/topBarStyles'
import { useTitleBar, useTitleRow } from '@/lib/titleBar'

// What a page shows while it is read: bars in the places its content will be. One shape per kind of page, each in the
// container of the real page (components/layout/frames), so nothing moves when the page arrives. A shape that stands
// inside a container of the page (a panel, a dialog, a drawer) has none of its own.

// A shape is announced once: the outermost one of a tree is the status (busy, with the words for a screen reader), and the
// shapes drawn inside it (a page in a frame, its cards in the page) are only bars. It is also the placeholder of the motion
// (ui/arrive): it shows after a moment, and what takes its place fades in.
const Inside = createContext(false)
function Busy({
  slot,
  className,
  style,
  children,
}: {
  slot: string
  className: string
  style?: CSSProperties
  children: ReactNode
}) {
  const inside = useContext(Inside)
  const place = usePlaceholder()
  if (inside)
    return (
      <div data-skeleton={slot} className={className} style={style} {...place}>
        <Waiting.Provider value>{children}</Waiting.Provider>
      </div>
    )
  return (
    <div data-skeleton={slot} role="status" aria-busy="true" className={className} style={style} {...place}>
      <span className="sr-only">{t.common.loading}</span>
      <Inside.Provider value>
        <Waiting.Provider value>{children}</Waiting.Provider>
      </Inside.Provider>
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
      <Skeleton className={`${bar} ${w} max-w-full`} />
    </div>
  )
}

// The heading of a section of settings (SettingsSection): its title and, under it, one line of help, over a rule. The two
// lines have the text's own heights (20 and 16 px), so the bars stand where the words will.
function SectionHead({ description = true, help }: { description?: boolean; help?: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-0.5 border-b pb-2">
      {/* With a "?" beside it the title's row is the button's own height (40 px). */}
      {help ? (
        <div className="flex h-10 items-center justify-between gap-2">
          <Skeleton className="h-4 w-40 min-w-0" />
          <Skeleton className="mr-3 size-4 shrink-0 rounded-full" />
        </div>
      ) : (
        <Line line="h-5" bar="h-4" w="w-40" />
      )}
      {description && <Line line="h-4" bar="h-3" w="w-2/3" />}
    </div>
  )
}

// A row of settings (SettingsRow): the name and its line of help on the left, the control on the right (on a narrow
// container, under them, across the row). The two lines are the text's own heights and the row has its own padding, so a
// row is as tall as the real one. `toggle` is a switch, not a field.
function SettingRow({ toggle, help = true }: { toggle?: boolean; help?: boolean }) {
  return (
    <div
      data-skeleton-row=""
      className={`flex items-center justify-between gap-6 py-3 ${SETTING_ROW} ${toggle ? `${SETTING_ROW_INLINE} pointer-fine:@max-xl:flex-col pointer-fine:@max-xl:items-stretch pointer-fine:@max-xl:gap-2.5` : `${SETTING_ROW_STACKED} @max-xl:flex-col @max-xl:items-stretch @max-xl:gap-2.5`}`}
    >
      <div className="min-w-0 flex-1">
        <Line line="h-5" bar="h-4" w="w-2/5" />
        {help && <Line line="mt-0.5 h-4" bar="h-3" w="w-4/5" />}
      </div>
      <div className={`shrink-0 ${toggle ? 'pointer-fine:@max-xl:w-full' : '@max-xl:w-full'}`}>
        {toggle ? <Skeleton className="h-5 w-9 rounded-full" /> : <Skeleton className="h-9 w-full @xl:w-56" />}
      </div>
    </div>
  )
}

// The rows of a section of settings, divided by hairlines (SettingsRows). Every third row is a switch.
export function SettingsRowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="relative divide-y divide-border/60 empty:hidden">
      {Array.from({ length: rows }, (_, i) => (
        <SettingRow key={i} toggle={i % 3 === 1} />
      ))}
    </div>
  )
}

// The rows of a list (lib/listRow): an icon, a title and what stands at the end, at the row's height, with no rule.
function Rows({ rows, height = ROW_ONE, out = false }: { rows: number; height?: string; out?: boolean }) {
  return (
    <div className={`${ROW_LIST} ${out ? ROW_LIST_OUT : ''}`}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} data-skeleton-row="" className={`flex items-center gap-2.5 px-2 ${height}`}>
          <Skeleton className="mx-0.5 size-5 shrink-0" />
          <div className="grid min-w-0 flex-1 gap-1.5">
            <Skeleton className={`h-3.5 ${i % 2 ? 'max-w-40' : 'max-w-56'}`} />
            {height !== ROW_ONE && <Skeleton className={`h-3 ${i % 2 ? 'max-w-64' : 'max-w-48'}`} />}
          </div>
          <Skeleton className="h-3 w-12 shrink-0" />
        </div>
      ))}
    </div>
  )
}

// The lines of a list of pages of the home.
export function PageLinesSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <Busy slot="page-lines" className="">
      <Rows rows={rows} out />
    </Busy>
  )
}

// The rows of a list with a border around it (people, tokens, places), as many as are known to come or one. With none to
// come, the line that says so.
export function BoxRowsSkeleton({ rows = 1, lines = 2 }: { rows?: number; lines?: 1 | 2 }) {
  return (
    <Busy slot="box-rows" className="w-full min-w-0">
      {rows === 0 ? (
        <Line line="h-5" bar="h-4" w="w-2/5" />
      ) : (
        <div className="divide-y divide-border/60 rounded-lg border">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} data-skeleton-row="" className={`flex items-center gap-3 px-3 py-2 ${CARD_EDGE}`}>
              <div className="min-w-0 flex-1">
                <Line line="h-5" bar="h-4" w="w-2/5" />
                {lines === 2 && <Line line="h-4" bar="h-3" w="w-1/4" />}
              </div>
              <Skeleton className="h-5 w-12 shrink-0" />
            </div>
          ))}
        </div>
      )}
    </Busy>
  )
}

// Words that are known, before their page is: bars on the lines they will take, however they wrap.
export function WordsSkeleton({ children, className = '' }: { children: string; className?: string }) {
  return (
    <div aria-hidden="true" className={`relative overflow-hidden ${className}`}>
      <p className="invisible text-sm">{children}</p>
      <div className="absolute inset-0 grid auto-rows-[1lh] text-sm">
        {[0, 1, 2, 3, 4].map((i) => (
          <Line key={i} line="h-[1lh]" bar="h-3.5" w="w-full" />
        ))}
      </div>
    </div>
  )
}

// A few rows that fill the width of the card, dialog or drawer they are in.
// `quiet` is for one of several that wait together on a page (the cards of a person's security): the page announces
// once, and this one is only bars, marked busy.
export function PanelSkeleton({ rows = 3, quiet }: { rows?: number; quiet?: boolean }) {
  if (quiet)
    return (
      <div data-skeleton="panel" aria-busy="true" className="w-full">
        <Inside.Provider value>
          <SettingsRowsSkeleton rows={rows} />
        </Inside.Provider>
      </div>
    )
  return (
    <Busy slot="panel" className="w-full">
      <SettingsRowsSkeleton rows={rows} />
    </Busy>
  )
}

// A page or a section of the settings or of the console loading as a whole: for each section its heading, its line of
// help and its rule, then its rows (SettingsSection and SettingsRows), as many sections as the page has, 32 px apart
// as in the real form.
export function SectionSkeleton({
  rows = 3,
  sections = 1,
  help,
  description,
  table,
  list,
}: {
  rows?: number
  sections?: number
  help?: boolean
  // The line of help under the heading (every heading has one unless told it has not).
  description?: boolean
  // The section's body is a table with its toolbar, not rows of settings.
  table?: boolean
  // The section's body is a bordered list of two lines to a row (the organizations and their figures).
  list?: boolean
}) {
  return (
    <Busy slot="section" className={`grid w-full grid-cols-1 ${SECTION_STACK}`}>
      {Array.from({ length: sections }, (_, i) => (
        <div key={i} data-skeleton="settings-section" className={`grid grid-cols-1 gap-3 ${SECTION_BODY}`}>
          <SectionHead help={help} description={description ?? true} />
          {table ? (
            <TableSkeleton rows={rows} />
          ) : list ? (
            <div className="relative divide-y divide-border/60 rounded-lg border">
              {Array.from({ length: rows }, (_, k) => (
                <div key={k} data-skeleton-row="" className="grid h-11 content-center gap-0.5 px-3">
                  <Line line="h-5" bar="h-4" w="w-1/4" />
                  <Line line="h-4" bar="h-3" w="w-1/2" />
                </div>
              ))}
            </div>
          ) : (
            <SettingsRowsSkeleton rows={rows} />
          )}
        </div>
      ))}
    </Busy>
  )
}

// Several shapes of a page in one column, announced once: the sections a page is made of, one under the other, 32 px apart.
export function StackSkeleton({ children }: { children: ReactNode }) {
  return (
    <Busy slot="stack" className={`grid w-full min-w-0 grid-cols-1 ${SECTION_STACK}`}>
      {children}
    </Busy>
  )
}

// The settings of the console in groups (SettingsPanel): the layer's heading with its "?" and its line of help, then for
// each group of settings its name and count over a bordered table: the head of the columns and the rows, each a name, a
// value and a rule (a switch and a segmented control). `groups` is the number of rows of each.
export function SettingsTableSkeleton({ groups = [6, 3] }: { groups?: number[] }) {
  return (
    <Busy slot="settings-table" className="grid w-full grid-cols-1 gap-3">
      <SectionHead help />
      <div className="@container grid min-w-0 gap-6">
        {groups.map((rows, g) => (
          <div key={g} data-skeleton="setting-group" className="grid min-w-0 gap-2">
            <div className="flex h-5 items-center gap-2">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-3 w-8" />
            </div>
            <div className="overflow-hidden rounded-lg border">
              <div className={`${SETTING_HEAD} ${SETTING_COLS} @min-[46rem]:grid`}>
                {[0, 1, 2].map((i) => (
                  <Line key={i} line="h-4" bar="h-3" w="w-16" />
                ))}
              </div>
              <div className="relative divide-y divide-border/60">
                {Array.from({ length: rows }, (_, i) => (
                  <div
                    key={i}
                    data-skeleton-row=""
                    className={`grid items-start ${SETTING_CTL} ${SETTING_ROW_SPACE} ${SITE_SETTING_ROW} ${SITE_SWITCH_ROW} ${SETTING_COLS}`}
                  >
                    <Line line={`h-(--ctl) ${SITE_SWITCH_LINE}`} bar="h-4" w="w-3/5 max-w-60" />
                    <div className={`flex h-(--ctl) items-center ${SITE_SWITCH}`}>
                      <Skeleton className="h-5 w-9 rounded-full" />
                    </div>
                    {/* The rule: on a phone its label over it. */}
                    <Skeleton className={`h-(--ctl) w-full ${SITE_RULE_LINES} ${SITE_SWITCH_WIDE}`} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </Busy>
  )
}

// Lines of running text (a paragraph of help at the head of a page), the width of the line they are in, the last one short.
export function ParagraphSkeleton({ lines = 2, className = '' }: { lines?: number; className?: string }) {
  return (
    <div data-skeleton="paragraph" className={`grid max-w-prose ${className}`}>
      {Array.from({ length: lines }, (_, i) => (
        <Line key={i} line="h-5" bar="h-4" w={i === lines - 1 ? 'w-3/5' : 'w-full'} />
      ))}
    </div>
  )
}

// The strip of tabs inside a page (AdminTabs): its rule and its tabs of 44 px.
export function TabStripSkeleton({ tabs = 2 }: { tabs?: number }) {
  return (
    <div data-skeleton="tabs" className="flex h-11 items-center gap-6 border-b px-3">
      {Array.from({ length: tabs }, (_, i) => (
        <Skeleton key={i} className={`h-4 ${i % 2 === 0 ? 'w-16' : 'w-20'}`} />
      ))}
    </div>
  )
}

// A table with the toolbar over it (DataTable): the search field, the chips of its filters and the two tools at the end,
// then the head of the columns and the rows, with the real heights (a head of 57 px, or 33 where no column sorts; rows of 56). For a list that is not
// a DataTable yet, or that is read before its own table can stand.
export function TableSkeleton({
  rows = 5,
  columns = 4,
  chips = 2,
  toolbar = true,
  sortable = true,
}: {
  rows?: number
  columns?: number
  chips?: number
  toolbar?: boolean
  // A head with columns that sort has a button of 40 px in each (a head of 57 px); one with none is 33 px.
  sortable?: boolean
}) {
  return (
    <Busy slot="table" className="grid min-w-0 gap-3">
      {toolbar && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Skeleton className="h-10 w-full sm:w-60" />
          {Array.from({ length: chips }, (_, i) => (
            <Skeleton key={i} className="h-[34px] w-[70px] max-sm:hidden" />
          ))}
          <div className="ml-auto flex shrink-0 gap-1">
            <Skeleton className="size-10" />
            <Skeleton className="size-10" />
          </div>
        </div>
      )}
      <div className="overflow-hidden rounded-lg border">
        <div className={`flex items-center gap-6 border-b bg-muted/40 px-4 ${sortable ? 'h-[57px]' : 'h-[33px]'}`}>
          {Array.from({ length: columns }, (_, i) => (
            <Skeleton key={i} className={`h-3 ${i === 0 ? 'w-24 flex-1' : 'w-16'}`} />
          ))}
        </div>
        <div className="divide-y divide-border/60">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} data-skeleton-row="" className="flex h-14 items-center gap-6 px-4">
              {Array.from({ length: columns }, (_, c) => (
                <Skeleton key={c} className={`h-4 ${c === 0 ? 'w-24 flex-1' : 'w-16'}`} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </Busy>
  )
}

// Cards in a column, each a name with its line and a row of small buttons under it (the console's providers, hosts).
export function CardRowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <Busy slot="card-rows" className="grid min-w-0 gap-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} data-skeleton-row="" className="grid gap-2 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="grid min-w-0 flex-1 gap-1">
              <Line line="h-5" bar="h-4" w="w-1/3" />
              <Line line="h-4" bar="h-3" w="w-1/2" />
            </div>
            <Skeleton className="h-5 w-9 rounded-full" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-16" />
          </div>
        </div>
      ))}
    </Busy>
  )
}

// Cards of a person's page (PersonCard) before they are read: each a head of 56 px (its name, and a line under it) over a
// rule, then lines of 44 px.
export function PersonCardsSkeleton({ cards = 2, rows = 3 }: { cards?: number; rows?: number }) {
  return (
    <Busy slot="person-cards" className="grid min-w-0 gap-6">
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} data-skeleton="person-card" className={`${PANEL} overflow-hidden`}>
          <div className="flex min-h-14 items-center border-b px-4 py-2">
            <Line line="h-5" bar="h-4" w="w-32" />
          </div>
          <div className="grid divide-y divide-border/60">
            {Array.from({ length: rows }, (_, k) => (
              <div key={k} data-skeleton-row="" className="flex h-11 items-center gap-3 px-4">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="ml-auto h-4 w-16" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </Busy>
  )
}

// The entries of a list of pages (PageListView), at the height its rows will have: one line, two when the person chose to
// see more (lib/listDetails), or what a search finds.
export function PageEntriesSkeleton({ rows = 6, height }: { rows?: number; height?: string }) {
  return (
    <Busy slot="page-entries" className="">
      <Rows rows={rows} height={height} />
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
  // A search field with a control at the end of it (the tags), or the search field alone (all spaces), or nothing.
  toolbar?: boolean | 'field'
  framed?: boolean
}) {
  return (
    <Busy slot="list" className={`space-y-4 pointer-coarse:space-y-3 ${framed ? LIST_COLUMN : 'w-full min-w-0'}`}>
      {toolbar === 'field' && <Skeleton className="h-9 w-full" />}
      {toolbar === true && (
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 min-w-0 flex-1" />
          <Skeleton className="h-9 w-48 shrink-0" />
        </div>
      )}
      <Rows rows={rows} out />
    </Busy>
  )
}

// A card of the overview (HomeCard): its header row of 48 px over a rule, then `rows` rows of a name and its facts.
function CardSkeleton({ rows }: { rows: number }) {
  return (
    <div data-skeleton="card" className={`${PANEL} overflow-hidden`}>
      <div className="flex min-h-12 items-center border-b px-4 py-1">
        <Skeleton className="h-4 w-28" />
      </div>
      <div className="grid gap-0.5 p-2">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex h-11 items-center justify-between gap-4 px-2 pointer-fine:md:h-9">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-1/4" />
          </div>
        ))}
      </div>
    </div>
  )
}

// The overview: the line of what needs acting on, the figures in the columns the real ones have (`columns`), each a label
// over a number over a line, the chart of the days, and the pairs of cards of equal width (CARD_PAIRS).
export function CardsSkeleton({ figures = 6 }: { figures?: number }) {
  return (
    <Busy slot="cards" className={`grid min-w-0 ${HOME_GAP}`}>
      <div data-skeleton="line" className={`${PANEL} flex h-12 items-center px-4`}>
        <Skeleton className="h-4 w-48 max-w-full" />
      </div>
      <div data-skeleton-row="" className={`grid min-w-0 ${HOME_GAP} ${columns(figures)}`}>
        {Array.from({ length: figures }, (_, i) => (
          <div key={i} className="grid content-start gap-1 rounded-lg border bg-card p-3">
            <Line line="h-4" bar="h-3" w="w-1/2" />
            <Line line="h-[1.5625rem]" bar="h-5" w="w-1/4" />
            <Line line="h-4" bar="h-3" w="w-2/3" />
          </div>
        ))}
      </div>
      <div data-skeleton="chart" className={`${PANEL} p-4`}>
        <Line line="h-10" bar="h-4" w="w-28" />
        {/* The switch, and the way to the table, where they do not stand beside the title. */}
        <Skeleton className="mt-2 h-9 w-full rounded-full @min-[66.5rem]:hidden" />
        <Line line="mt-2 h-9 @min-[30rem]:hidden" bar="h-4" w="w-20" />
        <Skeleton className="mt-3 h-[13.375rem] w-full" />
        <Line line="mt-2 -mb-2 h-11 md:h-9" bar="h-4" w="w-40" />
      </div>
      <div className={`grid min-w-0 ${HOME_GAP} ${CARD_PAIRS}`}>
        <CardSkeleton rows={5} />
        <CardSkeleton rows={5} />
      </div>
    </Busy>
  )
}

// A heading over a bordered list of rows with a title and a line each (the roles' built-in ones, the lists in a page that
// is made of several): the heading's line of 20 px, then rows of 52 px with a rule between them.
export function BorderedListSkeleton({ rows = 3, action }: { rows?: number; action?: boolean }) {
  return (
    <div data-skeleton="bordered-list" className="grid min-w-0 grid-cols-1 gap-2">
      <div className="flex min-h-10 items-center justify-between gap-2">
        <Skeleton className="h-4 w-28" />
        {action && <Skeleton className="h-10 w-24" />}
      </div>
      <div className="divide-y divide-border/60 rounded-lg border">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} data-skeleton-row="" className="grid h-[52px] content-center gap-0.5 px-3">
            <Line line="h-5" bar="h-4" w="w-1/4" />
            <Line line="h-4" bar="h-3" w="w-1/2" />
          </div>
        ))}
      </div>
    </div>
  )
}

// One bordered card of steps (the guided set-up of mail): its title and line of help, then the steps, each a number and a
// name; the first open, with its text.
export function StepsCardSkeleton({ steps = 3 }: { steps?: number }) {
  return (
    <Busy slot="steps" className="grid min-w-0 gap-4 rounded-lg border p-4">
      <div className="grid gap-1">
        <Line line="h-5" bar="h-4" w="w-1/3" />
        <Line line="h-4" bar="h-3" w="w-4/5" />
      </div>
      <div className="grid gap-3">
        {Array.from({ length: steps }, (_, i) => (
          <div key={i} className="flex items-start gap-3">
            <Skeleton className="size-6 shrink-0 rounded-full" />
            <div className="grid min-w-0 flex-1 gap-2">
              <Line line="h-6" bar="h-4" w="w-1/3" />
              {i === 0 && <Skeleton className="h-16 w-full" />}
            </div>
          </div>
        ))}
      </div>
    </Busy>
  )
}

// The roles page (a paragraph, the two tabs, a line under them, the built-in roles and the custom ones).
export function RolesSkeleton() {
  return (
    <Busy slot="roles" className="grid min-w-0 gap-6">
      <ParagraphSkeleton lines={2} />
      <TabStripSkeleton tabs={2} />
      <div className="grid min-w-0 grid-cols-1 gap-6">
        <ParagraphSkeleton lines={2} />
        <BorderedListSkeleton rows={3} />
        <BorderedListSkeleton rows={2} action />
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
  // Where the bar at the top has the way back, the page has no row for it.
  const inBar = useBackInBar()
  return (
    <Busy slot="admin-page" className={detail ? 'grid min-w-0 gap-3' : 'min-w-0 space-y-5 phone:space-y-page-y'}>
      {detail && !inBar && (
        <div data-skeleton="back" className="flex h-10 w-fit items-center lg:h-8">
          <Skeleton className="h-4 w-28" />
        </div>
      )}
      <div className="min-w-0 space-y-5 phone:space-y-page-y">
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
            <div className={`${ADMIN_HEADER_LINE} flex items-center ${tabs ? '' : 'phone:h-auto'}`}>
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
          <ContentBars content={content} />
        </div>
      </div>
    </Busy>
  )
}

// What stands for the content of a page of the console.
function ContentBars({ content }: { content: AdminShape['content'] }) {
  return content === 'table' ? (
    <TableSkeleton />
  ) : content === 'form' ? (
    <SectionSkeleton />
  ) : content === 'steps' ? (
    <StepsCardSkeleton />
  ) : content === 'settings' ? (
    <SettingsTableSkeleton groups={[7, 3]} />
  ) : (
    <CardsSkeleton />
  )
}

// The content alone, under a title and tabs that are already drawn.
export function AdminContentSkeleton({ content }: { content: AdminShape['content'] }) {
  return (
    <Busy slot="admin-content" className="min-w-0">
      <ContentBars content={content} />
    </Busy>
  )
}

// A console page before the console's own frame is there (its chunk is read, the scopes are asked): the header's row and
// the page's column, in the console's own places. The sidebar is the app's, which stays as it is.
export function AdminPagePlaceholder({ shape = SECTION_SHAPE.home }: { shape?: AdminShape }) {
  // The window's top row, as the console has it (AdminLayout): the buttons are in their places already.
  const phone = useIsMobile()
  const folded = !sidebarOpenAt(useWidthClass())
  const { start, banner } = useTitleBar()
  const row = useTitleRow(!phone && !banner)
  const wide = row['data-titlebar-row'] === ''
  return (
    <Busy slot="admin-frame" className="flex min-h-dvh w-full min-w-0 flex-col bg-background">
      {wide && start && (
        <div
          className="fixed top-0 left-[max(var(--bar-side),var(--row-l))] z-30 flex h-[calc(3.5rem+var(--bar-raise))] items-center pb-px"
          {...row}
        >
          <AdminWindowButtons menu />
        </div>
      )}
      <div
        className={`bar-line bar-strip hidden h-(--topbar-h) shrink-0 items-center border-b pt-(--app-top) pb-(--topbar-under) md:flex ${wide && !start ? 'gap-4 pl-3' : wide && folded ? '-ml-16 bg-background pl-[calc(var(--row-l)+6.75rem)]' : 'pl-8'}`}
      >
        {wide && !start && <AdminWindowButtons menu={folded} />}
        <Skeleton className="h-4 w-40" />
      </div>
      <div data-skeleton="admin-bar" className={`${topBarFrame} md:hidden`}>
        <Skeleton className="h-4 w-32" />
      </div>
      {shape.scoped && (
        <div
          data-skeleton="scope-bar"
          className="flex h-12 shrink-0 items-center gap-2 border-b border-info/30 bg-info-soft px-3 md:pl-8"
        >
          <Skeleton className="h-4 w-56" />
        </div>
      )}
      <div data-skeleton="admin-main" className={`@container/admin ${ADMIN_MAIN} ${ADMIN_MAX}`}>
        <AdminPageSkeleton
          tabs={shape.tabs}
          content={shape.content}
          actions={shape.actions}
          detail={shape.detail}
          readable={!shape.wide}
        />
      </div>
    </Busy>
  )
}

// The strip of tools above the text (a page that can be written in has one), in the column of the text.
const TOOLBAR_STRIP = `bar-strip border-b ${editorStrip} pointer-coarse:max-md:hidden`
/** Its room alone, over a page that is only read until the server has given it. */
export function ToolbarRoom() {
  return (
    <div className={TOOLBAR_STRIP} aria-hidden="true">
      <div className="h-(--editor-bar-h)" />
    </div>
  )
}
function ToolbarBars({ width }: { width: PageWidth }) {
  return (
    <div data-skeleton="editor-toolbar" className={TOOLBAR_STRIP} aria-hidden="true">
      <div className={editorToolbarColumn(width)}>
        <div className="bar-capsule flex h-(--editor-bar-h) items-center gap-2">
          <Skeleton className="h-5 w-48" />
        </div>
      </div>
    </div>
  )
}

// What is known of a page that is being read (editor/PageHead): it stands in the place of its bars.
export interface KnownHead {
  cover?: ReactNode
  // The row above the title.
  row: ReactNode
  // Whether the person may write in it: then there is a line under the title.
  writes: boolean
  title: ReactNode
  // (null: the page has none, and no room for one.)
  subtitle?: ReactNode
  // Its fields and its first lines, where the page itself has been read (editor/stillPage).
  fields?: ReactNode
  text?: ReactNode
}

// The title, the line under it, the properties and the first lines of text, in the editor's column.
// Shown at once, not after the moment a placeholder waits (motion.css).
const SOON = { '--pb-late': '0s' } as CSSProperties

// A tap on the bars of the text, by one who may write.
type OnPress = (text: Element, at: { clientX: number; clientY: number }) => void

function RichBars({
  width,
  head,
  soon,
  onPress,
}: {
  width: PageWidth
  head?: KnownHead
  soon?: boolean
  onPress?: OnPress
}) {
  const style = soon ? SOON : undefined
  const bars = (
    <Busy slot="editor" className={`group/title ${editorColumn(width)}`} style={style}>
      {/* The row of the page's icon, above the title. */}
      {head ? head.row : <div className="h-9" />}
      {head?.title ?? <Line line="h-[2.7rem]" bar="h-8" w="w-2/3" />}
      {typeof head?.subtitle === 'string' && head.subtitle !== '' ? (
        <div className="pb-subtitle mt-1 break-words whitespace-pre-wrap pointer-coarse:min-h-9">{head.subtitle}</div>
      ) : head?.fields ? (
        head.subtitle
      ) : (
        (!head || head.writes) && <Line line="mt-1 h-[1.76rem] pointer-coarse:h-9" bar="h-5" w="w-1/2" />
      )}
      {head?.fields ?? (
        <div className="mt-4 mb-6 flex flex-col gap-2">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-6 w-1/4" />
        </div>
      )}
      {head?.text ?? (
        <div
          className="grid gap-3"
          data-pressable={onPress ? true : undefined}
          onClick={onPress && ((e) => onPress(e.currentTarget, e))}
        >
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="mt-3 h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      )}
    </Busy>
  )
  if (!head?.cover) return bars
  return (
    <>
      <Cover style={style}>{head.cover}</Cover>
      {bars}
    </>
  )
}

function Cover({ style, children }: { style?: CSSProperties; children: ReactNode }) {
  return (
    <div style={style} {...usePlaceholder()}>
      {children}
    </div>
  )
}

// What the source view shows while it loads: the lines of a text, not a table. A heading and two paragraphs, as most
// pages begin (the header is shown only when the person asks). The lines are as tall as the editor's (a line of 1.75 at
// 14 px) and stand in its column (components/layout/frames, sourceColumn), with its padding, so nothing moves when it
// arrives.
const SOURCE_LINES = ['w-1/3', '', 'w-full', 'w-11/12', 'w-full', 'w-2/3', '', 'w-full', 'w-3/4']
export function SourceSkeleton({ width = 'standard', className = '' }: { width?: PageWidth; className?: string }) {
  return (
    <Busy
      slot="source"
      className={`mx-auto w-full max-w-(--pb-source-max) px-5 pt-6 ${sourceColumn(width)} ${className}`}
    >
      {SOURCE_LINES.map((w, i) =>
        w ? <Line key={i} line="h-[1.53125rem]" bar="h-3.5" w={w} /> : <div key={i} className="h-[1.53125rem]" />,
      )}
    </Busy>
  )
}

// The editor's page, in the way the person edits: the rich text (the strip of tools, then the title, the line under it,
// the properties and the first lines of text), the source text, or the two side by side (one, the rich text, on a phone,
// as the editor itself does). In the width the page will have.
export function EditorSkeleton({
  toolbar,
  width = 'standard',
  mode = 'rich',
  head,
  soon,
  onPress,
}: {
  toolbar?: boolean
  onPress?: OnPress
  // What it shows is to be seen at once.
  soon?: boolean
  head?: KnownHead
  width?: PageWidth
  mode?: 'rich' | 'source' | 'split'
}) {
  if (mode === 'source') return <SourceSkeleton width={width} />
  if (mode === 'split')
    return (
      <Busy slot="editor-split" className="grid flex-1 md:grid-cols-2 md:divide-x">
        <SourceSkeleton width={width} className="max-md:hidden" />
        <div className="min-w-0">
          {toolbar && <ToolbarBars width={width} />}
          <RichBars width={width} head={head} soon={soon} onPress={onPress} />
        </div>
      </Busy>
    )
  return (
    <>
      {toolbar && <ToolbarBars width={width} />}
      <RichBars width={width} head={head} soon={soon} onPress={onPress} />
    </>
  )
}

// A page's history while it loads: the row with the way back and the name of the version, and a few lines of the
// version, in the history's column.
export function HistorySkeleton() {
  return (
    <Busy slot="history" className="min-w-0 flex-1">
      <div className="border-b">
        <div className={`${HISTORY_COLUMN} flex items-center gap-2 py-2`}>
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-4 w-40" />
        </div>
      </div>
      <div className={`${HISTORY_COLUMN} grid gap-3 pt-5`}>
        <Skeleton className="h-3 w-2/3" />
        <Skeleton className="mt-3 h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="mt-3 h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </Busy>
  )
}

// The home page of a space: the greeting, the quick note, and the lists under it.
export function HomeSkeleton() {
  return (
    <Busy slot="home" className={HOME_COLUMN}>
      <div className="grid gap-4">
        <Line line={`h-9 ${GREETING_LINE}`} bar="h-7" w="w-1/2" />
      </div>
      {/* The note box: its title, the field of 80 px and the line under it. */}
      <div className="grid gap-2">
        <Line line="h-5" bar="h-4" w="w-24" />
        <div className="grid gap-2">
          <Skeleton className="h-20 rounded-lg" />
          <Skeleton className="ml-auto h-7 w-24" />
        </div>
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="grid gap-2 pointer-coarse:gap-3">
          <Line line="h-5" bar="h-4" w="w-28" />
          <PageLinesSkeleton rows={i === 0 ? 3 : 2} />
        </div>
      ))}
    </Busy>
  )
}

// The strip above every page of the app (components/layout/TopBar): its height and its rule.
export function TopBarSkeleton() {
  const row = useTitleRow()
  // In a window without a title bar the bar's shape is the window's top row, and its buttons are in it already.
  if (row['data-titlebar-row'] === '')
    return (
      <div
        data-skeleton="topbar"
        data-stands="all"
        className="bar-strip flex h-(--topbar-h) shrink-0 items-center border-b pt-(--app-top) pl-[max(var(--bar-side),calc(var(--row-l,0px)-var(--bar-l,0px)))]"
        {...row}
      >
        <WindowButtons where="topbar" />
      </div>
    )
  return (
    <div
      data-skeleton="topbar"
      data-stands="all"
      aria-hidden="true"
      className="bar-line bar-strip h-(--topbar-h) shrink-0 border-b"
    />
  )
}

// The settings dialog before it is there: the dialog's size, the list of sections, the section's head and its body.
function SettingsDialogSkeleton() {
  return (
    <Busy
      slot="settings"
      data-layer="window"
      className={`fixed inset-0 z-50 flex flex-col overflow-hidden bg-background md:inset-auto ${SETTINGS_DIALOG_SIZE} md:-translate-x-1/2 md:-translate-y-1/2 md:flex-row md:rounded-xl md:shadow-2xl md:ring-1 md:ring-foreground/10`}
    >
      {/* The list of sections: a column on a tablet and a desktop, a title row with the sections in a row on a phone. */}
      <aside
        className={`h-[6.3125rem] shrink-0 border-b md:h-auto md:border-r md:border-b-0 md:bg-sidebar ${SETTINGS_NAV_WIDTH}`}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="scroll-gutter h-12 shrink-0 overflow-hidden border-b phone:sr-only">
          <div className={`${SETTINGS_HEAD} h-full`}>
            <Skeleton className="h-4 w-28" />
          </div>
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

// What a route shows while its chunk is read: the top bar and the shape of the kind of page it is. `bar` is the real bar
// with the page's name, where the app is around it; `above` is what the page has over its list, so that the list is where
// it will be.
export function RouteSkeleton({
  kind,
  bar = <TopBarSkeleton />,
  heading,
  above,
  head,
}: {
  kind: RouteKind
  // Of a document.
  head?: KnownHead
  bar?: ReactNode
  // The name a phone has over the page.
  heading?: ReactNode
  above?: ReactNode
}): ReactNode {
  switch (kind) {
    case 'editor':
      return (
        <>
          {bar}
          {/* Most people who open a page can write in it, and their page has the strip of tools. */}
          <EditorSkeleton toolbar head={head} />
        </>
      )
    case 'home':
      return (
        <>
          {bar}
          <HomeSkeleton />
        </>
      )
    case 'list':
      return (
        <>
          {bar}
          {above || heading ? (
            <Busy
              slot="list-page"
              className={`${LIST_COLUMN} ${above ? 'space-y-5' : 'space-y-4 pointer-coarse:space-y-3'}`}
            >
              {heading}
              {above}
              <ListSkeleton />
            </Busy>
          ) : (
            <ListSkeleton framed />
          )}
        </>
      )
    case 'narrow':
      return (
        <>
          {bar}
          <Busy slot="narrow-page" className={NARROW_COLUMN}>
            {heading}
            {above}
            <ListSkeleton toolbar={false} />
          </Busy>
        </>
      )
    case 'import':
      return (
        <>
          {bar}
          <div className={IMPORT_COLUMN}>
            {heading}
            {above}
            <SectionSkeleton />
          </div>
        </>
      )
    case 'settings':
      return <SettingsDialogSkeleton />
    case 'admin':
      return <AdminPagePlaceholder />
  }
}
