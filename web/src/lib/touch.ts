// Tap areas on touch screens (the owner's rule: at least 44 px). A small control keeps its look and gets a bigger area
// to hit, by a transparent box around it that exists only on a phone-width screen or a coarse pointer, so the desktop
// does not change. The Tailwind classes are written out in full here so the build finds them.

// Grows the area by 10 px on every side (a 24 px control becomes 44 px).
export const touchHit =
  'relative max-md:before:absolute max-md:before:-inset-2.5 pointer-coarse:before:absolute pointer-coarse:before:-inset-2.5'

// For controls that sit side by side, where growing sideways would overlap the next one: 44 px wide by layout, and
// 10 px more above and below.
export const touchHitTall =
  'relative max-md:w-11 pointer-coarse:w-11 max-md:before:absolute max-md:before:inset-x-0 max-md:before:-inset-y-2.5 pointer-coarse:before:absolute pointer-coarse:before:inset-x-0 pointer-coarse:before:-inset-y-2.5'

// Controls that are 36 px for a mouse on a desktop and 44 px tall on a touch screen and on any screen under 1024 px
// wide (a tablet held either way, where the pointer may still report itself as fine).
export const touchHeight = 'h-9 max-lg:h-11 pointer-coarse:h-11'
export const touchMinHeight = 'min-h-9 max-lg:min-h-11 pointer-coarse:min-h-11'
