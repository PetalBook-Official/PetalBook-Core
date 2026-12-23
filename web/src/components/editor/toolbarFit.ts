// Which tools of the format bar fit in a row of a given width, and which of them are worded. A pure function: widths
// in, ids out, so the rule can be tested without a layout engine, and the component only measures and renders.
//
// Tools leave one at a time, the least used first (`leaves`), and go into the "…" menu; what stays keeps its place.
// Only while all of them are in the row do some of them say what they are beside their icon, a step of `words` at a
// time. A wider row never has less in it, so a width has one answer however it was come to.

export interface FitOptions {
  // The order in which tools leave. A tool that is not named never leaves.
  leaves: readonly string[]
  // The tools that get words, in steps: the first ones are worded first.
  words: readonly (readonly string[])[]
  // A tool drawn on its own, in pixels, without words and with them.
  size: Readonly<Record<string, number>>
  worded: Readonly<Record<string, number>>
  // What a divider and the gaps around it take between two groups, and the gap between two tools of one.
  between: number
  gap: number
  // What stands at the end of the row (the "…" button with the gap before it), which is always there.
  end: number
  available: number
}

export interface Fit {
  shown: string[]
  gone: string[]
  worded: string[]
}

export function fitTools(groups: readonly (readonly string[])[], options: FitOptions): Fit {
  const { leaves, words, size, worded, between, gap, end, available } = options
  const all = groups.flat()
  const gone = new Set<string>()
  const said = new Set<string>()
  const fits = () => {
    let total = end
    let drawn = 0
    for (const group of groups) {
      const left = group.filter((id) => !gone.has(id))
      if (left.length === 0) continue
      total += left.reduce((sum, id) => sum + ((said.has(id) ? worded[id] : size[id]) ?? 0), (left.length - 1) * gap)
      if (drawn++ > 0) total += between
    }
    return total <= available
  }
  if (fits()) {
    for (const step of words) {
      const more = step.filter((id) => all.includes(id))
      for (const id of more) said.add(id)
      if (!fits()) {
        for (const id of more) said.delete(id)
        break
      }
    }
  } else {
    for (const id of leaves) {
      if (!all.includes(id)) continue
      gone.add(id)
      if (fits()) break
    }
  }
  return {
    shown: all.filter((id) => !gone.has(id)),
    gone: all.filter((id) => gone.has(id)),
    worded: all.filter((id) => said.has(id)),
  }
}
