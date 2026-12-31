// The parts of the search on a phone: capsules on a ground of their own (--dialog-capsule, bars.css), with no line
// round them or between them (docs/design/editor-and-frontend.md, §8.8).

/** The quiet words on that ground: a little darker than the muted text, which is under 4.5:1 there. */
export const QUIET = 'text-[color-mix(in_oklab,var(--muted-foreground),var(--foreground)_15%)]'
export const QUIET_PLACEHOLDER = 'placeholder:text-[color-mix(in_oklab,var(--muted-foreground),var(--foreground)_15%)]'
/** With the system's own colors a ring and a ground are not drawn: the focus is an outline. */
export const FORCED_FOCUS = 'forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-solid'
/** ...and so is the edge of what has none. */
export const FORCED_EDGE = 'forced-colors:outline-1 forced-colors:-outline-offset-1 forced-colors:outline-solid'
/** A filter that is on: the ground and the color of what is chosen in a bar (--bar-pill, bars.css), or the system's. */
export const ON =
  'bg-(--bar-pill) text-foreground forced-colors:forced-color-adjust-none forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]'
/** Its icons, and its focus with the system's own colors: inside, where the outline is seen on that ground. */
export const ON_PART =
  '[&>svg]:text-primary forced-colors:[&>svg]:text-[HighlightText] forced-colors:focus-visible:-outline-offset-4 forced-colors:focus-visible:outline-[HighlightText]'
