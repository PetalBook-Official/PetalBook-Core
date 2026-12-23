// The look every control in the top bar shares, so the pages cannot drift apart: a bordered, rounded button (icon
// only, or with a label), and the segmented group that holds a few views or modes side by side. 36 px for a mouse
// (the owner asked for a little smaller) and on a touch screen alike, with a 44 px tap area there (touch-hit). On a touch
// screen none of them is a box: one that stands alone floats as a circle (`bar-button`), and those that belong together
// share one capsule (BarGroup; bars.css). The bar is 56 px tall. Kept apart from TopBar so the bell can use it too.
const base =
  'bar-button relative inline-flex shrink-0 items-center justify-center rounded-lg border border-input bg-background text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-60 aria-pressed:bg-muted data-popup-open:bg-accent'

/** The bar itself: 56 px under the safe area at the top (and the banner of a view as a person, in its tab), with room
 *  at the sides for a notch in landscape and for the round corners of the screen (12 px is the least), and for the window's controls at the left (titlebar.css): `--bar-l` is how far
 *  from the window's left edge the bar begins. Where the system's status shares the row, the bar ends before it (edges.css). On a touch screen the icon of every button in it is 20 px, whatever the
 *  button says (bar-icons, index.css). */
export const topBarFrame =
  'bar-icons bar-line bar-strip sticky top-0 z-30 flex h-(--topbar-h) shrink-0 items-center gap-2 border-b bg-background/85 pt-(--app-top) pr-[max(0.75rem,calc(max(var(--safe-right),var(--corner))-var(--main-r)),var(--row-end))] pb-(--topbar-under) pl-[max(0.75rem,calc(var(--safe-left)-var(--main-l)),calc(var(--row-l,0px)-var(--bar-l,0px)-var(--main-l)))] backdrop-blur'

/** The head of a side panel: as tall as the bar, inside the panel, with nothing of the window's top to clear. */
export const topBarPanelFrame =
  'bar-icons bar-strip relative z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background pl-2 pr-[max(0.5rem,var(--corner))]'

/** A square icon button: 36 px, a 44 px tap area on touch. On a phone it has no border: three or four boxes side by side fill
 *  the bar and crowd the page's name, and the icon alone says as much (the tap area stays). */
export const topBarButton = `${base} size-9 touch-hit max-sm:border-transparent`
/** A button with a label (and usually an icon): 36 px tall, a 44 px tap area on touch. Where its label folds away it also
 *  takes `squareFrom` (topBarFold). */
export const topBarTextButton = `${base} h-9 touch-hit gap-1.5 px-3 text-sm font-medium`
/** The bordered group of a segmented switch; add `flex` or a container-query `display` to show it. */
export const topBarGroup = 'bar-segments items-center rounded-lg border border-input p-0.5'
const SEGMENT =
  'pointer-coarse:isolate pointer-coarse:before:absolute pointer-coarse:before:inset-0 pointer-coarse:before:-z-1 pointer-coarse:before:m-auto pointer-coarse:before:size-7.5 pointer-coarse:before:rounded-md pointer-coarse:before:transition-colors'
/** One item of the group (30 px tall and 44 px wide to touch, so the group is as tall as a button: the tap area is 44 px tall by touch-hit-y, and as wide as the item);
 *  the chosen one is filled, on a touch screen as a square of 30 px in the middle of its 44 (::before, as ::after is the tap
 *  area), and there it grows with the text, as its icon does. */
export const topBarGroupItem = (on: boolean) =>
  `flex size-[30px] pointer-coarse:h-7.5 pointer-coarse:w-11 touch-hit-y items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60 ${SEGMENT} ${on ? 'bg-muted text-foreground pointer-coarse:bg-transparent pointer-coarse:before:bg-muted' : 'text-muted-foreground hover:text-foreground'}`
/** A status in the bar (not a button): the same line as the buttons, plain text, no border. */
export const topBarStatus = 'inline-flex h-9 items-center gap-1 text-xs text-muted-foreground'
/** The way back of a page: the arrow alone, 36 px (44 to touch), with a ground only under a pointer or a press; on a touch
 *  screen a circle as the others are (bars.css), with an icon of 20 px. Else its icon is 24. */
export const topBarBack =
  'bar-button relative inline-flex size-9 shrink-0 touch-hit items-center justify-center rounded-lg max-md:rounded-full text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-accent'
/** A phone's bar whose page has no Back: the title in the middle of the whole bar. Three columns, the sides as wide as
 *  what stands in them and equal while there is room, so that a title that fits is exactly in the middle; a longer one
 *  takes the free room, moves off the middle and is then cut. Columns cannot overlap: it is never over a button. (The
 *  least widths still overflow a bar that is too narrow, which is what folds it: TopBar. The middle one is small: a
 *  wider one would push a short title off the middle beside three buttons.) */
export const topBarCentered =
  'grid! grid-rows-1 grid-cols-[minmax(max-content,1fr)_minmax(4rem,auto)_minmax(max-content,1fr)]'
