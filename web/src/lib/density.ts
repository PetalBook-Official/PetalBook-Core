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

// Settings on a phone: a row's padding, the gap of a row that stacks its control under its words, the gap of a row that
// keeps a small control beside them (one or the other: together the smaller wins), and the gap under a section's heading.
export const SETTING_ROW = 'phone:py-2.5'
export const SETTING_ROW_STACKED = 'phone:@max-xl:gap-1.5'
export const SETTING_ROW_INLINE = 'pointer-coarse:gap-4'
export const SECTION_BODY = 'phone:gap-2'
// A row of the site's settings (components/admin/SettingsPanel).
export const SITE_SETTING_ROW = 'phone:gap-y-1.5 phone:py-2.5'
// One that is a switch has it on the line of its name (28 px), and the rule for the layers below across the row under them.
export const SITE_SWITCH_ROW = 'phone:grid-cols-[minmax(0,1fr)_auto]'
export const SITE_SWITCH = 'phone:flex phone:h-7 phone:items-center'
export const SITE_SWITCH_LABEL = 'phone:hidden'
export const SITE_SWITCH_WIDE = 'phone:col-span-2'
// The two lines of such a row in its loading shape: the name's, and the rule's with its label.
export const SITE_SWITCH_LINE = 'phone:h-7'
export const SITE_RULE_LINES = 'phone:h-14'
export const SITE_CELL = 'phone:gap-1'
// An organization's: the label and the switch that follows the layer above share a line, and a value that is a switch joins
// them, each switch beside its own words (ORG_FOLLOW); the line wraps, and whatever is wider takes a line of its own.
export const ORG_VALUE_CELL = 'phone:flex phone:flex-wrap phone:items-center phone:justify-between phone:gap-x-3'
export const ORG_FOLLOW = 'phone:order-first phone:mr-auto'
export const ORG_VALUE_PARTS = 'phone:contents phone:[&>:not(label,[data-inline])]:basis-full'
// The places of the captcha: the switch at the end of its name's line, the two fields of one that is on side by side.
export const CAPTCHA_PLACE = 'phone:grid-cols-[minmax(0,1fr)_5rem] phone:gap-x-2 phone:gap-y-0 phone:py-0'
export const CAPTCHA_PLACE_NAME = 'phone:col-span-2 phone:min-h-row phone:flex-row-reverse phone:justify-between'
export const CAPTCHA_PLACE_FIELD = 'phone:mb-2.5'
// A person's usage: who and what can be done on one line, the numbers on the next.
export const USAGE_ROW = 'phone:gap-y-1 phone:py-2'
export const USAGE_WHO = 'phone:basis-[calc(100%-8rem)]'
export const USAGE_NUMBERS = 'phone:order-2 phone:flex phone:flex-wrap'
// Values read, not edited: the name beside its value, in two columns.
export const VALUE_COLUMNS = 'phone:grid-cols-[auto_minmax(0,1fr)] phone:gap-x-4 phone:gap-y-2'

// The home page's greeting is smaller on a phone; its loading shape takes the same line.
export const GREETING = 'phone:text-[1.375rem] phone:leading-7'
export const GREETING_LINE = 'phone:h-7'
// The rows of the loading shape of a list of pages: a row of two lines and its rule.
export const ENTRY_SKELETON = 'pointer-coarse:h-[51px]'
