import type { HistoryItem } from '@/api/types'

// The versions of the pages of a history read so far, in order. A version may
// come again on a later page when commit dates do not strictly decrease (a
// clone's clock behind, or commits made in the same second); it is listed
// once, where it came first.
export function historyItems(pages: readonly { items: HistoryItem[] }[] | undefined): HistoryItem[] {
  const seen = new Set<string>()
  const out: HistoryItem[] = []
  for (const page of pages ?? []) {
    for (const item of page.items) {
      if (seen.has(item.commit)) continue
      seen.add(item.commit)
      out.push(item)
    }
  }
  return out
}
