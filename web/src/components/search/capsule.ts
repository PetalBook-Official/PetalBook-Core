// The parts of the search on a phone: capsules on the muted ground, with no line round them or between them
// (docs/design/editor-and-frontend.md, §8.8).

/** The quiet words on the muted ground: a little darker than the muted text, which is under 4.5:1 there. */
export const QUIET = 'text-[color-mix(in_oklab,var(--muted-foreground),var(--foreground)_15%)]'
export const QUIET_PLACEHOLDER = 'placeholder:text-[color-mix(in_oklab,var(--muted-foreground),var(--foreground)_15%)]'
/** With the system's own colors a ring and a ground are not drawn: the focus is an outline. */
export const FORCED_FOCUS = 'forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-solid'
/** ...and so is the edge of what has none. */
export const FORCED_EDGE = 'forced-colors:outline-1 forced-colors:-outline-offset-1 forced-colors:outline-solid'
