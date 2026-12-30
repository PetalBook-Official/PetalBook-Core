export interface Bar {
  top: number
  height: number
  kind: string
  // The classes of the color of who made it.
  by: string
  // What is said of the block.
  tip?: string
}

// (A cell has its own outline, and a rule is a line itself.)
const BLOCKS = '[data-diff]:not(ins, del, span, td, th, hr)'
const kindOf = (el: HTMLElement) => (el.hasAttribute('data-diff-move') ? 'move' : el.dataset.diff!)

// From the layout and not from the screen, where a window that is opening is still smaller.
function topIn(root: HTMLElement, el: HTMLElement): number {
  let top = 0
  for (let at: HTMLElement | null = el; at && at !== root; at = at.offsetParent as HTMLElement | null)
    top += at.offsetTop
  return top
}

// A line ends before its block does, so that two blocks one under the other have two lines. (Places are rounded: with 3 at
// each end 5 are left between them, and never less than 4.)
const END = 3
// The shortest piece of a line that is drawn beside what is not of a line further in.
const LEAST = 8

// Where a block stands in another that changed in another way, the line of the outer one makes room for its own.
function add(bars: Bar[], bar: Bar): Bar[] {
  const end = bar.top + bar.height
  const parts = bars.flatMap((b) => {
    if (b.top + b.height - bar.top <= 1 || end - b.top <= 1) return [b]
    return [
      { ...b, height: bar.top - b.top },
      { ...b, top: end, height: b.top + b.height - end },
    ].filter((x) => x.height >= LEAST + 2 * END)
  })
  return [...parts, bar]
}

/** The lines beside the blocks in `root` that changed as a whole (ChangeBars). */
export function barsOf(root: HTMLElement, only: number | null): Bar[] {
  let bars: Bar[] = []
  for (const el of root.querySelectorAll<HTMLElement>(BLOCKS)) {
    const kind = kindOf(el)
    const around = el.parentElement?.closest<HTMLElement>(BLOCKS)
    const dimmed = only !== null && el.dataset.editor !== undefined && el.dataset.editor !== String(only)
    if (dimmed || (around && root.contains(around) && kindOf(around) === kind)) continue
    const by = [...el.classList].filter((c) => /^pb-ed-\d+$/.test(c)).join(' ')
    bars = add(bars, { top: topIn(root, el), height: el.offsetHeight, kind, by, tip: el.dataset.tip })
  }
  return bars.map((b) => ({ ...b, top: b.top + END, height: Math.max(0, b.height - 2 * END) }))
}
