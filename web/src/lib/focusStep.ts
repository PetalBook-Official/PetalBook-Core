// The ref of a step that takes the place of another in a dialog: what had the focus left with the old step, so the new
// one takes it, and a screen reader and Tab go on from there. (A step is given tabIndex -1.)
export const focusStep = (el: HTMLElement | null) => el?.focus({ preventScroll: true })
