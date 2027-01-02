import { createContext } from 'react'

// How a top bar gives up room. It has steps, 0 (everything shown) to FOLD_MAX (only what cannot be missing); each
// control says from which step it folds away. The bar takes the smallest step at which it fits, by measuring itself,
// so the choice follows what is really in it (a long title, a translation with longer words) and not a guess at the
// width of the screen.
//
// The order is the same in every bar, so a person finds the same things in the menu in every place:
//   1  the words on buttons and statuses give way to their icons, and the sort choice goes into the menu;
//   2  the controls used least (the links, the reminder, the history, a new folder) go into the "..." menu;
//   3  a group of switches (the views, the editing modes) becomes one button that opens the same choices;
//   4  the remaining secondary buttons (save a version) go into the menu, and the title keeps only its last
//      part. The primary action (icon only by now), the way back, a page's star, the "..." and the bell are
//      never folded.

export const FOLD_MAX = 4

/** The step a bar takes: the smallest one at which `fits` says yes, else the last. `fits(step)` lays the bar out at
 *  that step and says whether nothing runs over; a bar that fits at one step fits at every later one. `from`: the step
 *  it is likely to be, looked at first, for each look is a layout. */
export function pickFold(fits: (step: number) => boolean, max: number = FOLD_MAX, from = 0): number {
  const below = from > 0 && fits(from - 1)
  for (let step = below ? 0 : from; step < (below ? from - 1 : max); step++) if (fits(step)) return step
  return below ? from - 1 : max
}

/** The names of the steps, for the places that decide in code what the menu holds. */
export const FOLD = { words: 1, sort: 1, extras: 2, create: 2, switches: 3, secondary: 4 } as const

/** Hides from step n on (class names whole, so they are found in the source). */
export const hideFrom = {
  1: 'fold-1:hidden',
  2: 'fold-2:hidden',
  3: 'fold-3:hidden',
  4: 'fold-4:hidden',
} as const

/** From the step its words are hidden at, a button is its icon alone, and a square as the others are. */
export const squareFrom = {
  1: 'fold-1:w-9 fold-1:px-0',
  4: 'fold-4:w-9 fold-4:px-0',
} as const
/** The same for a small button (size="sm"), which is lower where there is a mouse. */
export const smallSquareFrom = {
  1: 'fold-1:w-7 pointer-coarse:fold-1:w-9 fold-1:px-0',
} as const

/** Hides before step n: for what shows only once the bar has folded that far (the button that opens the menu). */
export const hideBefore = {
  1: 'calm-1:hidden',
  2: 'calm-2:hidden',
  3: 'calm-3:hidden',
  4: 'calm-4:hidden',
} as const

/** Counts again what each group of the bar shows (TopBar), for a part of one that comes or goes. */
export const BarRecount = createContext<() => void>(() => {})

// How many buttons each group of the bar shows at this step: one alone is a circle, and none is nothing (bars.css).
export function countGroups(bar: HTMLElement) {
  for (const group of bar.querySelectorAll<HTMLElement>('[data-slot="bar-group"]')) {
    const shown = [...group.children].filter((el) => {
      const { display, position } = getComputedStyle(el)
      // (A menu that is open puts guards for the focus beside its button, out of the flow.)
      return display !== 'none' && position !== 'fixed' && position !== 'absolute'
    })
    // A choice counts as the buttons in it: two of them are no circle.
    group.dataset.n = String(
      shown.reduce((n, el) => n + (el.matches('.bar-choice') ? el.querySelectorAll(':scope > button').length : 1), 0),
    )
  }
}
