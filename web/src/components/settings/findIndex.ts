// The index of the person's settings: the sections that are listed for them, and what is kept of each page
// (findAnchors). Read at the first use of the search.

import { search } from '@/components/find/match'
import { once, type Entry } from '@/components/find/types'
import { both, here } from '@/components/find/words'
import { SETTINGS_ANCHORS, type SettingsContext } from './findAnchors'
import { groupTitle, settingsPath, type SectionDef } from './sections'

export interface PersonalIndexContext extends SettingsContext {
  listed: readonly SectionDef[]
  space: string | undefined
  spaceName: string | undefined
}

export function build(c: PersonalIndexContext): Entry[] {
  const now = here()
  const sections: Entry[] = []
  const parts: Entry[] = []
  for (const s of c.listed) {
    const title = now.t.settingsUi.sections[s.id]
    const group = groupTitle(s.group)
    const where = s.group === 'space' && c.spaceName ? `${group} · ${c.spaceName}` : group
    const path = settingsPath(s.id, s.group === 'space' ? c.space : undefined)
    sections.push({
      id: s.id,
      title,
      where,
      to: path,
      titles: both((w) => w.t.settingsUi.sections[s.id]),
      words: both((w) => w.find.words[s.id]),
      descriptions: [],
    })
    SETTINGS_ANCHORS[s.id].forEach((a, i) => {
      if (a.when && !a.when(c)) return
      const text = a.at(now)
      parts.push({
        id: `${s.id}:${i}`,
        title: text,
        where: `${where}${now.find.sep}${title}`,
        to: a.query ? `${path}${path.includes('?') ? '&' : '?'}${a.query}` : path,
        spot: { text },
        titles: both(a.at),
        words: [],
        descriptions: a.help ? both(a.help) : [],
      })
    })
  }
  // A section before a setting that is found as well.
  return once(sections, parts)
}

export { search }
export { showSpot } from '@/components/find/spot'
