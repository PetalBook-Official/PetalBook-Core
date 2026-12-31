// The administrators' words of the word filter (docs/api.md, "The filter"): the site's, and each organization's.

import type { ModerationWords, ModerationWordsChange, ModerationWordsChanged, WordList } from '../../types.ts'
import { BUILTIN_COUNT, type WordLists } from '../data/words.ts'
import { Refusal, type Ctx, type Route } from '../kit.ts'
import { HOME_ID } from '../places.ts'

export const WORDS_MAX = 1000

const normal = (w: string) => w.normalize('NFKC').toLowerCase()

function listsOf(c: Ctx): WordLists {
  const tenant = c.params.tenant
  const all = c.data.admin.filter
  if (!tenant) return all.site
  return (all.tenants[tenant] ??= { refuse: [], flag: [], allow: [] })
}

function answer(c: Ctx): ModerationWords {
  const l = listsOf(c)
  const sorted = (words: string[]) => [...words].sort((a, b) => (normal(a) < normal(b) ? -1 : 1))
  const base = { refuse: sorted(l.refuse), flag: sorted(l.flag), limit: WORDS_MAX, builtin: BUILTIN_COUNT }
  const site = c.data.admin.filter.site
  return c.params.tenant
    ? { ...base, site: { refuse: site.refuse.length, flag: site.flag.length } }
    : { ...base, allow: sorted(l.allow) }
}

function change(c: Ctx): ModerationWordsChanged {
  const tenant = c.params.tenant
  if (tenant === HOME_ID) throw new Refusal(409, 'default_follows_site', 'The default organization follows the site.')
  const { list, add = [], remove = [] } = c.body as unknown as ModerationWordsChange
  const all: WordList[] = tenant ? ['refuse', 'flag'] : ['refuse', 'flag', 'allow']
  if (!all.includes(list) || add.length > WORDS_MAX || remove.length > WORDS_MAX)
    throw new Refusal(400, 'invalid', 'That is not a change of a list.')
  const now = listsOf(c)
  const next: WordLists = { refuse: [...now.refuse], flag: [...now.flag], allow: [...now.allow] }
  const changed: ModerationWordsChanged['changed'] = {
    added: 0,
    present: 0,
    moved: 0,
    removed: 0,
    skipped: [],
    skippedCount: 0,
  }
  const skip = (word: string, reason: 'short' | 'long' | 'characters') => {
    changed.skippedCount++
    if (changed.skipped.length < 20) changed.skipped.push({ word, reason })
  }
  // By the normal form, so that a thousand words are not each looked for through a thousand.
  const held = new Map(all.flatMap((name) => next[name].map((w) => [normal(w), name] as const)))
  const gone = new Set<string>()
  for (const raw of add) {
    const word = String(raw).trim().replace(/\s+/g, ' ')
    const key = normal(word)
    if ([...word].length < 2) skip(word, 'short')
    else if ([...word].length > 64) skip(word, 'long')
    else if (!/[\p{L}\p{N}]/u.test(word)) skip(word, 'characters')
    else if (held.get(key) === list) changed.present++
    else {
      if (held.has(key)) {
        gone.add(`${held.get(key)} ${key}`)
        changed.moved++
      } else changed.added++
      held.set(key, list)
      next[list].push(word)
    }
  }
  for (const word of remove) {
    if (held.get(normal(word)) !== list) continue
    gone.add(`${list} ${normal(word)}`)
    held.delete(normal(word))
    changed.removed++
  }
  for (const name of all) next[name] = next[name].filter((w) => !gone.has(`${name} ${normal(w)}`))
  if (next[list].length > WORDS_MAX)
    throw new Refusal(409, 'words_full', 'A list holds at most 1000 words.', { limit: WORDS_MAX })
  Object.assign(now, next)
  return { ...answer(c), changed }
}

export const wordRoutes: Route[] = [
  ['GET', '/api/admin/moderation/words', (c): ModerationWords => answer(c)],
  ['PATCH', '/api/admin/moderation/words', (c): ModerationWordsChanged => change(c)],
  ['GET', '/api/admin/tenants/:tenant/moderation/words', (c): ModerationWords => answer(c)],
  ['PATCH', '/api/admin/tenants/:tenant/moderation/words', (c): ModerationWordsChanged => change(c)],
]
