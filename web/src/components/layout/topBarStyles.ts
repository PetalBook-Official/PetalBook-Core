// The look every control in the top bar shares, so the pages cannot drift apart: a bordered, rounded button (icon
// only, or with a label), and the segmented group that holds a few views or modes side by side. 36 px for a mouse
// (the owner asked for a little smaller) and on a touch screen alike, with a 44 px tap area there (touch-hit). The bar is 56 px tall. Kept apart from TopBar so the bell can use it too.
const base =
  'relative inline-flex shrink-0 items-center justify-center rounded-lg border border-input bg-background text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-60 aria-pressed:bg-muted data-popup-open:bg-accent'

/** The bar itself: 56 px under the safe area at the top (and the banner of a view as a person, in its tab), with room
 *  at the sides for a notch in landscape, and for the window's controls at the left (titlebar.css): `--bar-l` is how far
 *  from the window's left edge the bar begins. */
export const topBarFrame =
  'sticky top-0 z-30 flex h-(--topbar-h) shrink-0 items-center gap-2 border-b bg-background/85 pt-(--app-top) pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left),calc(var(--row-l,0px)-var(--bar-l,0px)))] backdrop-blur'

/** The head of a side panel: as tall as the bar, inside the panel, with nothing of the window's top to clear. */
export const topBarPanelFrame = 'flex h-14 shrink-0 items-center gap-2 border-b bg-background px-2'

/** A square icon button: 36 px, a 44 px tap area on touch. On a phone it has no border: three or four boxes side by side fill
 *  the bar and crowd the page's name, and the icon alone says as much (the tap area stays). */
export const topBarButton = `${base} size-9 touch-hit max-sm:border-transparent`
/** A button with a label (and usually an icon): 36 px tall, a 44 px tap area on touch. */
export const topBarTextButton = `${base} h-9 touch-hit gap-1.5 px-3 text-sm font-medium`
/** The bordered group of a segmented switch; add `flex` or a container-query `display` to show it. */
export const topBarGroup = 'items-center rounded-lg border border-input p-0.5'
/** One item of the group (30 px tall and 44 px wide to touch, so the group is as tall as a button: the tap area is 44 px tall by touch-hit-y, and as wide as the item); the chosen one is filled. */
export const topBarGroupItem = (on: boolean) =>
  `flex size-[30px] pointer-coarse:w-11 touch-hit-y items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60 ${on ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'}`
/** A status in the bar (not a button): the same line as the buttons, plain text, no border. */
export const topBarStatus = 'inline-flex h-9 items-center gap-1 text-xs text-muted-foreground'
