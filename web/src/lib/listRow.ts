// The row of a list: an icon, a title, a date and a menu, on one line, whichever list it is in. No rule between two rows
// and no box around them, at any width: a gap of 1 px, the icons in one column and the surface under the pointer or the
// finger set them apart. Whole class strings (Tailwind reads them from here).
//
// The surface reaches 8 px past the text on each side: a list whose column already keeps 16 px from the edge of the
// screen takes ROW_LIST_OUT, so its text stands on the line of everything else on the page.
//
// The element that has the height is `items-center`; text aligned on its baseline goes in a span inside it.

export const ROW_LIST = 'flex flex-col gap-px'
export const ROW_LIST_OUT = '-mx-2'
// 36 px for a mouse, 44 on a touch screen.
export const ROW_ONE = 'min-h-9 pointer-coarse:min-h-row'
// With a second line (lib/listDetails): 48 and 56, every row of the list, also one that has nothing to say there.
export const ROW_TWO = 'min-h-12 pointer-coarse:min-h-14'
// What a search found: the title and two lines of text.
export const ROW_FOUND = 'min-h-18'
// The surface alone, for a row that brings its own height.
export const ROW_FACE =
  'rounded-lg transition-colors duration-fast motion-reduce:transition-none hover:bg-muted/70 active:bg-muted keys:has-[a:focus-visible]:ring-2 keys:has-[a:focus-visible]:ring-ring/50'
export const ROW = `group/entry relative flex min-w-0 items-center gap-2.5 px-2 ${ROW_FACE}`
export const ROW_SELECTED = 'bg-primary/10 hover:bg-primary/15'
export const ROW_LINK = 'flex min-w-0 flex-1 items-center gap-2.5 self-stretch outline-none'
export const ROW_ICON = 'flex size-6 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-[1.125rem]'
// A picture or an emoji in the icon's place: as large as the icons.
export const ROW_MARK = 'size-[1.125rem]'
export const ROW_TITLE = 'min-w-0 truncate text-sm/5 font-medium pointer-coarse:text-[0.9375rem]/5'
// A page without a title shows its first line, lighter.
export const ROW_UNTITLED = 'min-w-0 truncate text-sm/5 text-muted-foreground pointer-coarse:text-[0.9375rem]/5'
// The same on two lines, in a row that a search found.
export const ROW_UNTITLED_TWO =
  'min-w-0 line-clamp-2 break-words text-sm/5 text-muted-foreground pointer-coarse:text-[0.9375rem]/5'
export const ROW_SECOND = 'min-w-0 truncate text-xs/4 text-muted-foreground'
// It gives way to the title where the text is so large that a line holds a few words (the width counts in rem).
export const ROW_DATE = 'shrink-0 text-xs/4 text-muted-foreground tabular-nums @max-[16rem]:hidden'
export const ROW_MENU = 'size-9 shrink-0 touch-hit'

// A label around a checkbox (a radio button, a switch) and its words, which may take several lines: the box stands on the
// first line, and the whole in the middle of the label's height. The control stays the label's own child.
export const CHECK_LABEL = 'grid grid-cols-[auto_minmax(0,1fr)] content-center items-start'
// The box in such a label: as tall as a line of 20 px with its margins.
export const CHECK_LINE = 'my-0.5 pointer-coarse:my-px'
