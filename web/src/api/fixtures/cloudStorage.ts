// What an account's spaces take on the server, for the tests and the mock dev server (MOCK_CLOUD): invented sizes.

import type { AccountUsage, UsageSpace, UsageSpaces } from '../types.ts'

const MB = 1024 * 1024
export const CLOUD_SCENES = ['limit', 'none', 'near', 'over', 'many'] as const
export type CloudScene = (typeof CLOUD_SCENES)[number]

const LONG = 'Archive of the quarterly reports, the supplier correspondence and the minutes of the board'

/**
 * `own` are the person's spaces (their first few get the sizes). `limit`: a third of 5 GB; `none`: no limit; `near`: 91 %;
 * `over`: above it, and so read only; `many`: 300 spaces with long names.
 */
export function cloudStorage(
  scene: CloudScene,
  own: readonly { id: string; name: string }[],
): { usage: AccountUsage; spaces: UsageSpaces } {
  const names = [
    '研究资料与历年会议纪要归档（含扫描件和附件）',
    'Team handbook',
    '读书笔记',
    'Travel',
    'Recipes',
    'Website',
    '草稿',
  ]
  const count = scene === 'many' ? 300 : 8
  const items: UsageSpace[] = Array.from({ length: count }, (_, i) => {
    const bytes = Math.round((900 * MB) / (i + 1) ** 1.3)
    return {
      space: own[i]?.id ?? `01MOCKCLOUD${String(i).padStart(3, '0')}`,
      name: own[i]?.name ?? names[i - own.length] ?? `${LONG} ${i + 1}`,
      bytes,
      assets: i % 3 === 2 ? 0 : Math.round(bytes * 0.7),
      pages: Math.round(900 / (i + 1)) + 3,
      location: 'server',
    }
  })
  // The last ones: one in a repository of the person's own, which takes nothing, and one that was just made.
  Object.assign(items[count - 2], { bytes: 0, assets: 0, location: 'own' })
  Object.assign(items[count - 1], { bytes: null, assets: 0, pages: 0 })
  const sum = (of: (x: UsageSpace) => number) => items.reduce((n, x) => n + of(x), 0)
  const used = sum((x) => x.bytes ?? 0)
  const limit = {
    limit: 5120 * MB,
    none: null,
    near: Math.round(used / 0.91),
    over: Math.round(used / 1.08),
    many: 10240 * MB,
  }
  return {
    usage: {
      spaces: { used: count, limit: scene === 'none' ? null : scene === 'many' ? 500 : 20 },
      bytes: { used, assets: sum((x) => x.assets), limit: limit[scene] },
      pages: { used: sum((x) => x.pages), limit: scene === 'none' ? null : 20_000 },
      measuredAt: '2026-12-27T09:40:00Z',
      notices: scene === 'over' ? [{ quota: 'bytes', scope: 'person', limit: limit.over, used }] : [],
    },
    spaces: { items, more: false },
  }
}
