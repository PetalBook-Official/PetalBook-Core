// The containers of the app's pages: the classes that set a page's column (its width and its padding). The real page and
// the loading shape that stands in for it (components/skeletons) both take them from here, so the bars of a page that is
// loading sit where its content will, and a change to a column moves both.

// The editor's column: the title, the properties and the text. (The title row's `group/title` is the page's own.)
export const EDITOR_COLUMN = 'mx-auto w-full max-w-[720px] flex-1 px-5 pt-10 pb-24'
// The strip of tools above the text, in the same column as the text.
export const EDITOR_TOOLBAR_COLUMN = 'mx-auto max-w-[720px] px-3'

// The console's page beside its sidebar: one column for every page of it (a section's, a person's, an organisation's, in
// the site's scope or an organisation's), so the title, the tabs and the frame's edges stand in the same place from page to
// page. A page of a form keeps a readable width inside it (AdminPage, `narrow`), at the column's left edge.
export const ADMIN_MAIN = 'mx-auto w-full min-w-0 flex-1 px-4 py-5 md:px-8 md:py-7'
export const ADMIN_MAX = 'max-w-[1600px]'
// The header of an administration page (AdminPageHeader, and its skeleton): the title's row is 40 px with or without an
// action, and the line under it is always there (two lines high on a phone, where the text wraps and is cut at two; one
// on a tablet and a desktop, where it is cut at one), so the tabs stand at the same height on every page.
export const ADMIN_HEADER_ROW = 'h-10'
export const ADMIN_HEADER_LINE = 'mt-1 h-10 md:h-5'
// The readable width of the content of a page that is a form or a detail.
export const ADMIN_READABLE = 'max-w-6xl'
// The console's sidebar, open and folded.
export const ADMIN_RAIL_OPEN = 'w-[232px]'
export const ADMIN_RAIL_FOLDED = 'w-16'

// The body of a section of the settings dialog (and of its page on a phone).
export const SETTINGS_BODY = 'mx-auto w-full max-w-2xl px-4 py-5 md:px-8 md:py-7'

// The home page of a space.
export const HOME_COLUMN =
  'mx-auto grid w-full max-w-3xl grid-cols-1 flex-1 content-start gap-8 px-4 py-8 @min-[46rem]:px-8 @min-[46rem]:py-10'

// A page that lists (the tags, the folders, the spaces): one column under the top bar.
export const LIST_COLUMN = 'mx-auto w-full max-w-[760px] min-w-0 flex-1 px-4 py-6 @xl:px-5'
// The import page's form.
export const IMPORT_COLUMN = 'mx-auto w-full max-w-[640px] flex-1 px-4 py-6 @xl:px-5'
// A page of a narrow column with the bell's and the drop area's rows (notifications, the drop area).
export const NARROW_COLUMN = 'mx-auto w-full max-w-2xl flex-1 px-4 py-4'

// The settings dialog's size on a tablet and a desktop (a phone shows it as a screen of its own), and the width of its
// list of sections.
export const SETTINGS_DIALOG_SIZE = 'md:h-[min(46rem,calc(100dvh-4rem))] md:w-[min(64rem,calc(100vw-4rem))]'
export const SETTINGS_NAV_WIDTH = 'md:w-60'
