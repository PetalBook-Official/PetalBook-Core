// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { HistoryItem } from '@/api/types'
import { t } from '@/i18n'
import { installDomShims, mount, type FxMounted } from '@/testing/harness'
import { VersionList } from './VersionList'

beforeAll(() => installDomShims())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const item = (commit: string, via?: HistoryItem['via'], path = 'a.md'): HistoryItem => ({
  commit,
  time: '2026-12-01T08:00:00Z',
  author: 'Ana',
  path,
  change: 'edit',
  via,
})

describe('how a version was made', () => {
  it('is said in the row’s second line, beside a path change; nothing for the app or offline', async () => {
    m = await mount(
      <VersionList
        items={[item('1', 'mcp', 'b.md'), item('2', 'token'), item('3', 'offline'), item('4')]}
        selected={null}
        onSelect={() => {}}
        hasMore={false}
        loadingMore={false}
        onLoadMore={() => {}}
        onRefresh={() => {}}
        refreshing={false}
      />,
      { fixtures: true },
    )
    const rows = [...document.querySelectorAll('button[title]')]
      .filter((b) => b.querySelector('time'))
      .map((b) => b.textContent ?? '')
    expect(rows[0]).toContain('a.md → b.md')
    expect(rows[0]).toContain(t.history.viaMcp)
    expect(rows[1]).toContain(t.history.viaApi)
    for (const r of rows.slice(2)) expect(r.endsWith('Ana')).toBe(true)
  })
})
