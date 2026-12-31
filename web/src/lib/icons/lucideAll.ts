// The whole Lucide set and its tags, as one chunk of its own: nothing imports this module statically, so it is
// fetched (from this server, never from the web) only when an icon outside the core set has to be drawn or the picker
// opens. The tags are Lucide's own (lucide-static's `tags.json` at the version of lucide-react, built by scripts/lucide-tags.mjs into iconTags.json).
import { icons } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import tags from './iconTags.json'
import { aliasesZhCN } from './zhAliases/zh-CN'
import { kebab } from './check'

export const ALL_ICONS: Record<string, LucideIcon> = Object.fromEntries(
  Object.entries(icons).map(([name, icon]) => [kebab(name), icon]),
)
export const ALL_NAMES: string[] = Object.keys(ALL_ICONS).sort()
// What a name is searched by: itself (with the dashes as spaces), Lucide's tags and the Chinese aliases.
export const SEARCH_TEXT: Record<string, string> = Object.fromEntries(
  ALL_NAMES.map((n) => [
    n,
    `${n.replace(/-/g, ' ')} ${(tags as Record<string, string>)[n] ?? ''} ${aliasesZhCN[n] ?? ''}`.toLowerCase(),
  ]),
)

// The words of another language, for those who read it (useIcons).
export function addAliases(aliases: Record<string, string>) {
  for (const n of ALL_NAMES) if (aliases[n]) SEARCH_TEXT[n] += ` ${aliases[n]}`
}
