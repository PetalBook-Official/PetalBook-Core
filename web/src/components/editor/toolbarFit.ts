// Which groups of the formatting toolbar fit in a row of a given width. A pure function: widths in, ids out, so the
// rule can be tested without a layout engine, and the component only measures and renders.
//
// The groups come in display order, which is also their priority: the first is the last to leave. A group leaves as
// a whole (a half group would be a row nobody can predict), the last one first, into the "More" menu. A pinned group
// never leaves (the text style menu, the `+`): when nothing else fits, those are what remains.

export interface FitGroup {
  id: string
  // The group drawn on its own, in pixels.
  width: number
  pinned?: boolean
}

export interface FitOptions {
  // What a divider and the gaps around it take between two groups.
  between: number
  // What the "More" button takes (with the gap before it), which is added to the row as soon as a group is in the
  // menu. It stands at the end of the row, with no divider.
  more: number
}

export interface Fit {
  visible: string[]
  hidden: string[]
}

const rowWidth = (groups: FitGroup[], between: number) =>
  groups.reduce((sum, g) => sum + g.width, 0) + Math.max(0, groups.length - 1) * between

export function fitGroups(groups: FitGroup[], available: number, { between, more }: FitOptions): Fit {
  if (rowWidth(groups, between) <= available) return { visible: groups.map((g) => g.id), hidden: [] }
  // Something has to leave, so the "More" button is in the row, after the last group.
  const keep = [...groups]
  const gone = new Set<string>()
  const fits = () => rowWidth(keep, between) + more <= available
  while (!fits()) {
    // The last group that is not pinned.
    let i = keep.length - 1
    while (i >= 0 && keep[i].pinned) i--
    if (i < 0) break
    gone.add(keep[i].id)
    keep.splice(i, 1)
  }
  return {
    visible: groups.filter((g) => !gone.has(g.id)).map((g) => g.id),
    hidden: groups.filter((g) => gone.has(g.id)).map((g) => g.id),
  }
}
