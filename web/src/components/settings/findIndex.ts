// The index of the person's settings: the sections that are listed for them, and what is kept of each page
// (findAnchors). Read at the first use of the search.

import { search } from '@/components/find/match'
import { once, type Entry } from '@/components/find/types'
import { texts } from '@/components/find/texts'
import { synonyms } from '@/components/find/words'
import { t } from '@/i18n'
import { tfd } from '@/i18n/find'
import { SETTINGS_ANCHORS, type SettingsContext } from './findAnchors'
import { groupTitle, settingsPath, type SectionDef } from './sections'

export interface PersonalIndexContext extends SettingsContext {
  listed: readonly SectionDef[]
  space: string | undefined
  spaceName: string | undefined
}

export function build(c: PersonalIndexContext): Entry[] {
  const sections: Entry[] = []
  const parts: Entry[] = []
  for (const s of c.listed) {
    const title = t.settingsUi.sections[s.id]
    const group = groupTitle(s.group)
    const where = s.group === 'space' && c.spaceName ? `${group} · ${c.spaceName}` : group
    const path = settingsPath(s.id, s.group === 'space' ? c.space : undefined)
    sections.push({
      id: s.id,
      title,
      where,
      to: path,
      titles: [title],
      words: synonyms(s.id),
      descriptions: [],
    })
    SETTINGS_ANCHORS[s.id].forEach((a, i) => {
      if (a.when && !a.when(c)) return
      const [text, help] = texts.settings[s.id]![i]!
      parts.push({
        id: `${s.id}:${i}`,
        title: text,
        where: `${where}${tfd.sep}${title}`,
        to: a.query ? `${path}${path.includes('?') ? '&' : '?'}${a.query}` : path,
        spot: { text },
        titles: [text],
        words: a.words ? synonyms(a.words) : [],
        descriptions: help ? [help] : [],
      })
    })
  }
  // A section before a setting that is found as well.
  return once(sections, parts)
}

export { search }
export { showSpot } from '@/components/find/spot'
