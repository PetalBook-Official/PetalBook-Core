// Tap areas on touch screens (the owner's rule: at least 44 px, and the look stays compact). A small control keeps the
// size it has for a mouse and gets a bigger area to hit, by a transparent box around it that exists only with a coarse
// pointer, so a desktop does not change. The boxes are the `touch-hit` and `touch-hit-y` utilities (index.css); the
// classes are written out in full here so the build finds them.

// Grows the area to 44 px on both axes (a 24 px control gets 10 px on every side; a control that is 44 already gets none).
export const touchHit = 'touch-hit'

// For controls that sit side by side, where growing sideways would cover the next one: 44 px wide by layout, and the
// box grows above and below only.
export const touchHitTall = 'touch-hit-y pointer-coarse:w-11'

// A square icon button in a dense row (the editor's toolbars: no room between them): 36 px on a touch screen, with a tap
// area as tall as 44 px and as wide as the row's pitch (a wider box would sit on the next button).
export const touchDense = 'pointer-coarse:size-9 touch-hit-y'

// The height of a raw (not Button) control that stands beside buttons: a button's own, 32 px for a mouse and 36 on a touch
// screen, the tap area being the invisible box of the control itself, not its height. A Button needs none of this.
export const touchHeight = 'h-8 pointer-coarse:h-9'
export const touchMinHeight = 'min-h-8 pointer-coarse:min-h-9'

// A raw input: a default button's height, 32 px for a mouse and 36 on a touch screen, so a row of it and buttons is one
// height. Never for a Button (it has its own sizes). The text stays 16 px on a touch screen by the field's own text-base.
export const touchField = 'h-8 pointer-coarse:h-9'
