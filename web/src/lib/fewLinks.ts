// How many links stand in a menu or a page before the others wait behind one more entry. One more than fits is shown rather
// than put behind an entry of its own.
export function fewLinks<T>(links: readonly T[], most: number): { first: readonly T[]; rest: readonly T[] } {
  return links.length <= most + 1
    ? { first: links, rest: [] }
    : { first: links.slice(0, most), rest: links.slice(most) }
}
