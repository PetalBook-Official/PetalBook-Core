// The density of lists, sections and pills on a touch screen: whole class strings (Tailwind reads them from here).
// `pointer-coarse:` is for rows, shared with tablets; `phone:` (index.css) is for the frames of a phone. Neither applies to
// a mouse, so the desktop is drawn as before. Values: the tokens of index.css.

// A row of a list: 44 px, the smallest pitch at which the tap areas of neighbors do not overlap.
export const LIST_ROW = 'pointer-coarse:min-h-row pointer-coarse:py-row-y'
// One card around the rows, divided by hairlines, in place of a card for each.
export const LIST_BOX =
  'pointer-coarse:gap-0 pointer-coarse:space-y-0 pointer-coarse:divide-y pointer-coarse:overflow-hidden pointer-coarse:rounded-lg pointer-coarse:border'
// A card that stands in such a box loses its own frame but the rule under it (`border-0` would beat `divide-y`).
export const LIST_BOX_ITEM =
  'pointer-coarse:rounded-none pointer-coarse:border-x-0 pointer-coarse:border-t-0 pointer-coarse:last:border-b-0'
// Between the sections of a page: 32 px, 24 on a phone.
export const SECTION_STACK = 'gap-8 phone:gap-section'
export const SECTION_STACK_Y = 'space-y-8 phone:space-y-section'
// A small pill that is a link or a button: 28 px drawn, its tap box 44 above and below; 16 between lines of them.
export const PILL = 'pointer-coarse:h-7 touch-hit-y'
export const PILL_GROUP = 'pointer-coarse:gap-x-2 pointer-coarse:gap-y-4'
// A link in a line of text: drawn as the text, tapped 44 px high. (An element that cuts its own overflow would cut the
// box too: the text is cut by a span inside.)
export const TEXT_LINK = 'touch-hit-y'

// Settings on a phone: a row's padding, the gap of a stacked row, and the gap under a section's heading.
export const SETTING_ROW = 'phone:py-2.5 phone:@max-xl:gap-1.5'
export const SECTION_BODY = 'phone:gap-2'
// A row of the site's settings (components/admin/SettingsPanel).
export const SITE_SETTING_ROW = 'phone:gap-y-1.5 phone:py-2.5'
// Values read, not edited: the name beside its value, in two columns.
export const VALUE_COLUMNS = 'phone:grid-cols-[auto_minmax(0,1fr)] phone:gap-x-4 phone:gap-y-2'

// The home page's greeting is smaller on a phone; its loading shape takes the same line.
export const GREETING = 'phone:text-[1.375rem] phone:leading-7'
export const GREETING_LINE = 'phone:h-7'
// The rows of the loading shape of a list of pages: a row of two lines and its rule.
export const ENTRY_SKELETON = 'pointer-coarse:h-[51px]'
