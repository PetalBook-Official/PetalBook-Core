// The colour each editor of a comparison is drawn in: the one the person's default avatar has (lib/avatar.ts: from
// their id, else from their name when the history carries no id), so the same person looks the same everywhere. Two
// editors of one comparison who would share a colour are told apart: the later one, by name, takes the next free one.

import { AVATAR_COLOURS, colourOf } from '../lib/avatar.ts'

export function editorColours(editors: { name: string; id?: string }[]): number[] {
  const out: number[] = editors.map((e) => colourOf(e.id ?? e.name))
  const order = editors.map((_e, i) => i).sort((a, b) => (editors[a].name < editors[b].name ? -1 : 1))
  const used = new Set<number>()
  for (const i of order) {
    let c = out[i]
    for (let n = 0; n < AVATAR_COLOURS && used.has(c); n++) c = (c + 1) % AVATAR_COLOURS
    out[i] = c
    used.add(c)
  }
  return out
}
