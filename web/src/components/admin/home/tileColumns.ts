import { BLOCK_GAP } from '@/lib/density'

// Columns by the width of the page, for n tiles, so that no row is left with holes: two on a phone (an odd last tile
// takes the whole row), three (or n, if fewer) on a tablet, all of them in one row where it is wide.
const MID = [0, 1, 2, 3, 2, 3, 3]
const WIDE = ['', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4', 'grid-cols-5', 'grid-cols-6']
const MIDC = ['', '@min-[40rem]:grid-cols-1', '@min-[40rem]:grid-cols-2', '@min-[40rem]:grid-cols-3']
export function columns(n: number): string {
  const wide = WIDE[Math.min(n, 6)]
  return [
    'grid-cols-2 [&>:last-child:nth-child(odd)]:col-span-2',
    '@min-[40rem]:[&>:last-child:nth-child(odd)]:col-span-1',
    MIDC[MID[Math.min(n, 6)]],
    `@min-[64rem]:${wide}`,
  ].join(' ')
}

// Between the blocks of the home, and between its tiles.
export const HOME_GAP = `gap-4 ${BLOCK_GAP}`
// The cards under the chart: two columns of equal width where each has 28rem, the cards of a row equally high, and the
// last of an odd number across both.
export const CARD_PAIRS =
  'grid-cols-1 @min-[57.5rem]:grid-cols-2 @min-[57.5rem]:[&>:last-child:nth-child(odd)]:col-span-2'
