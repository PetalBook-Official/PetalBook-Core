// The layout of the rows of the settings page, shared by the rows (SettingsPanel) and the shape that stands for them while
// they are read (skeletons), so the one cannot drift from the other.

// The columns: the name with its words, the value, and the rule for the layers below, side by side from 46 rem of room.
export const SETTING_COLS = '@min-[46rem]:grid-cols-[minmax(0,1fr)_minmax(12rem,0.6fr)_21rem]'
// --ctl is the height of one line of controls: the rule's segmented control (36px; 44px under 1024px; 48px on touch).
export const SETTING_CTL = '[--ctl:2.25rem] max-lg:[--ctl:2.75rem] pointer-coarse:[--ctl:3rem]'
// The padding and gaps of a row. Where its parts are under one another the name comes first, in a line of 28 px with 4
// above the letters: 8 and those are the 12 that are under the last part.
export const SETTING_ROW_SPACE = 'gap-x-6 gap-y-3 px-4 pt-2 pb-3 @min-[46rem]:pt-3'
// The head of the columns, where they are side by side.
export const SETTING_HEAD = 'hidden gap-x-6 border-b bg-muted/40 px-4 py-1.5 text-xs font-medium text-muted-foreground'
