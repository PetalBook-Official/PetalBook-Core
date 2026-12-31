// The categories of the settings page: the first word of a setting's key. They come in the order an administrator reaches
// for them; any other prefix follows, by name.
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

// The groups the settings page is split into: each is a tab of its own. Every category lands in exactly one (a test fails
// for one that does not); a category that is in none (a new prefix) is shown last, in the group "records", so that no
// setting is ever out of reach. The order of the categories inside a group is CATEGORY_ORDER's.
export const SETTING_GROUPS = [
  {
    id: 'features',
    categories: [
      'features',
      'thirdParty',
      'tokens',
      'sharing',
      'publishing',
      'groups',
      'feedback',
      'todos',
      'connections',
    ],
  },
  { id: 'limits', categories: ['quota', 'rate', 'limits', 'outbound', 'jobs'] },
  { id: 'login', categories: ['signin', 'sessions', 'apps', 'captcha', 'accounts'] },
  { id: 'storage', categories: ['storage', 'files', 'attachments', 'drop', 'exports'] },
  {
    id: 'people',
    categories: ['registration', 'orgCreation', 'tenants', 'domains', 'users', 'people', 'admin', 'language'],
  },
  { id: 'records', categories: ['audit', 'recycle', 'legal', 'moderation', 'mail', 'daily', 'usage'] },
] as const

export type SettingGroupId = (typeof SETTING_GROUPS)[number]['id']
export const GROUP_IDS: readonly SettingGroupId[] = SETTING_GROUPS.map((g) => g.id)
const LAST: SettingGroupId = 'records'

export function groupOfCategory(category: string): SettingGroupId {
  return SETTING_GROUPS.find((g) => (g.categories as readonly string[]).includes(category))?.id ?? LAST
}
export const groupOfKey = (key: string) => groupOfCategory(categoryOf(key))
export const isGroupId = (id: string | undefined): id is SettingGroupId => GROUP_IDS.includes(id as SettingGroupId)
