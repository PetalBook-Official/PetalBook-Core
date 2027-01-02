// A setting's category is the first word of its key. Lists that name many settings at once go by category, in the order
// an administrator reaches for them; any other prefix follows, by name.
export const CATEGORY_ORDER = [
  'features',
  'thirdParty',
  'tokens',
  'quota',
  'rate',
  'limits',
  'outbound',
  'signin',
  'sessions',
  'apps',
  'captcha',
  'storage',
  'cache',
  'files',
  'attachments',
  'drop',
  'registration',
  'orgCreation',
  'tenants',
  'groups',
  'connections',
  'sharing',
  'people',
  'publishing',
  'legal',
  'moderation',
  'admin',
  'daily',
  'usage',
  'language',
  'mail',
  'feedback',
  'todos',
  'recycle',
  'audit',
  'exports',
  'jobs',
  'users',
  'accounts',
]

export const categoryOf = (key: string) => key.split('.')[0]

export function categoryRank(category: string): number {
  const i = CATEGORY_ORDER.indexOf(category)
  return i < 0 ? CATEGORY_ORDER.length : i
}

// Settings by category, in the order of the page; inside one they keep the order they came in.
export function byCategory<T>(items: readonly T[], keyOf: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>()
  for (const it of items) {
    const id = categoryOf(keyOf(it))
    groups.set(id, [...(groups.get(id) ?? []), it])
  }
  return [...groups].sort(([a], [b]) => categoryRank(a) - categoryRank(b) || a.localeCompare(b))
}
