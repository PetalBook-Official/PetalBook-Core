// The categories of the settings page: the first word of a setting's key. They come in the order an administrator reaches
// for them; any other prefix follows, by name.
export const CATEGORY_ORDER = [
  'features',
  'quota',
  'rate',
  'limits',
  'outbound',
  'signin',
  'sessions',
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
  'publishing',
  'legal',
  'admin',
  'daily',
  'mail',
  'feedback',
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
