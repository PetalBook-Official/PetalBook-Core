// The containers of the app's pages: the classes that set a page's column (its width and its padding). The real page and
// the loading shape that stands in for it (components/skeletons) both take them from here, so the bars of a page that is
// loading sit where its content will, and a change to a column moves both.

import type { PageWidth } from '@/lib/pageWidth'

// The editor's column: the title, the properties and the text. (The title row's `group/title` is the page's own.) Its
// width is the page's (docs/api.md, "Page width"): standard 39rem, wide 52rem, full the whole pane less its padding.
// On a phone, under 768 px, every width is the same: the whole pane with the normal padding.
const PAGE_MAX: Record<PageWidth, string> = {
  standard: 'max-w-[39rem] max-md:max-w-none',
  wide: 'max-w-[52rem] max-md:max-w-none',
  full: 'max-w-none',
}
export const editorColumn = (width: PageWidth) => `mx-auto w-full ${PAGE_MAX[width]} flex-1 px-5 pt-10 pb-24`
// The strip of tools above the text. It takes the whole width of the pane (the page's width is the text's, not the
// tools': a 720 px column holds five of the toolbar's groups, the pane holds them all), left aligned as in Docs. It
// does not depend on the page's width.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const editorToolbarColumn = (_width: PageWidth) => 'w-full px-(--bar-side)'
// The strip the tools float in on a touch screen: 4 px above and below them, which their tap areas reach over. Its ends keep clear
// of the screen's round corners (`bar-clear`, edges.css).
export const editorStrip = 'bar-clear pointer-coarse:py-1'
// The source view's column, the text of the page's file in a code editor (source/SourceEditor reads the variable).
// Its text is set in a monospace face, so its standard is wider than the page's: 50 rem as it has always been.
export const sourceColumn = (width: PageWidth) =>
  ({ standard: '[--pb-source-max:50rem]', wide: '[--pb-source-max:60rem]', full: '[--pb-source-max:none]' })[width]
// The history view's column (components/history): a version of the page, read, in the standard width.
export const HISTORY_COLUMN = 'mx-auto w-full max-w-[39rem] px-4 @min-[46rem]:px-5'

// The console's page beside its sidebar: one column for every page of it (a section's, a person's, an organization's, in
// the site's scope or an organization's), so the title, the tabs and the frame's edges stand in the same place from page to
// page. A page of a form keeps a readable width inside it (AdminPage, `narrow`), at the column's left edge.
export const ADMIN_MAIN = 'mx-auto w-full min-w-0 flex-1 px-4 py-5 md:px-8 md:py-7 phone:py-page-y'
export const ADMIN_MAX = 'max-w-[1600px]'
// The header of an administration page (AdminPageHeader, and its skeleton): the title's row is 40 px with or without an
// action (more only in large text, where the action goes under the title), and the line under it is always there (two lines high on a phone, where the text wraps and is cut at two; one
// on a tablet and a desktop, where it is cut at one), so the tabs stand at the same height on every page.
export const ADMIN_HEADER_ROW = 'min-h-10 phone:min-h-9'
// (A phone: two lines of 12/16, kept only on a page with tabs. The margin stays: the action is as tall as its row.)
export const ADMIN_HEADER_LINE = 'mt-1 h-10 md:h-5 phone:h-8'
// The readable width of the content of a page that is a form or a detail.
export const ADMIN_READABLE = 'max-w-6xl'

// The body of a section of the settings dialog (and of its page on a phone). It fills the pane beside the list, whose
// width the dialog's own size bounds: a narrower column in the middle left the name and the text standing in nothing.
export const SETTINGS_BODY = 'w-full px-4 py-5 md:px-8 md:py-7 phone:py-page-y'
// The name over it begins where the column does; its other end keeps clear of the dialog's close button.
export const SETTINGS_HEAD = 'flex w-full min-w-0 items-center gap-1 px-4 md:px-8'

// The home page of a space.
export const HOME_COLUMN =
  'mx-auto grid w-full max-w-3xl grid-cols-1 flex-1 content-start gap-8 px-4 py-8 @min-[46rem]:px-8 @min-[46rem]:py-10 phone:gap-section phone:py-page-y'

// A page that lists (the tags, the folders, the spaces): one column under the top bar.
export const LIST_COLUMN = 'mx-auto w-full max-w-[760px] min-w-0 flex-1 px-4 py-6 @xl:px-5 phone:py-page-y'
// The import page's form.
export const IMPORT_COLUMN = 'mx-auto w-full max-w-[640px] flex-1 px-4 py-6 @xl:px-5 phone:py-page-y'
// A page of a narrow column with the bell's and the drop area's rows (notifications, the drop area).
export const NARROW_COLUMN = 'mx-auto w-full max-w-2xl flex-1 px-4 py-4 phone:py-page-y'

// The settings dialog's size on a tablet and a desktop (a phone shows it as a screen of its own), and the width of its
// list of sections.
export const SETTINGS_DIALOG_SIZE = 'md:h-[min(46rem,calc(100dvh-4rem))] md:w-[min(64rem,calc(100vw-4rem))]'
export const SETTINGS_NAV_WIDTH = 'md:w-60'
