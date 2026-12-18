// The color each editor of a comparison is drawn in: the one the person's default avatar has (lib/avatar.ts: from
// their id, else from their name when the history carries no id), so the same person looks the same everywhere. Two
// editors of one comparison who would share a color are told apart: the later one, by name, takes the next free one.

import { AVATAR_COLORS, colorOf } from '../lib/avatar.ts'

export function editorColors(editors: { name: string; id?: string }[]): number[] {
  const out: number[] = editors.map((e) => colorOf(e.id ?? e.name))
  const order = editors.map((_e, i) => i).sort((a, b) => (editors[a].name < editors[b].name ? -1 : 1))
  const used = new Set<number>()
  for (const i of order) {
    let c = out[i]
    for (let n = 0; n < AVATAR_COLORS && used.has(c); n++) c = (c + 1) % AVATAR_COLORS
    out[i] = c
    used.add(c)
  }
  return out
}
