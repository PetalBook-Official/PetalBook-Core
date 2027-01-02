// @vitest-environment jsdom
import { moveKey } from '@/testing/drag'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Favorite, FavoriteKind } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { HomeFavorites } from '@/components/home/HomeFavorites'
import { t } from '@/i18n'
import { byLabel, click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { sender } from '@/testing/listKit'
import { SidebarFavorites } from './SidebarFavorites'

// A server that is later than this app may keep favorites of a kind that it does not know.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const later = (target: string, name: string): Favorite => ({
  kind: 'somethingLater' as FavoriteKind,
  target,
  name,
  missing: false,
  created: '2026-12-01T00:00:00Z',
})

const shell = (
  <SidebarProvider>
    <SidebarFavorites />
    <HomeFavorites />
  </SidebarProvider>
)

const side = () => [...document.querySelectorAll<HTMLElement>('[data-slot="sidebar-favorites"] [data-favorite]')]
const keys = () => side().map((r) => r.getAttribute('data-favorite'))

describe('a favorite of a kind that is not known', () => {
  it('is a plain row if it has a title, is left out if not, and stays in the list when the rest are ordered', async () => {
    m = await mount(shell, {
      entries: (server) => {
        const send = sender(server)
        send('POST', '/folders', { path: '诗' })
        send('POST', '/folders', { path: '词' })
        send('POST', '/favorites', { kind: 'folder', target: '诗' })
        send('POST', '/favorites', { kind: 'folder', target: '词' })
        return ['/s/default']
      },
      fixtures: { mode: 'single', data: (d) => d.spaces[0].favorites.push(later('n', ''), later('x', 'A later one')) },
    })
    await settle(() => side().length > 0, 'the group')
    expect(keys()).toEqual(['somethingLater:x', 'folder:诗', 'folder:词'])
    const row = side()[0]
    expect(row.textContent).toContain('A later one')
    expect(row.textContent).not.toContain(t.fav.missing)
    expect(row.querySelector('a, [role="link"]')).toBeNull()
    expect(document.querySelectorAll('[data-favorite="somethingLater:x"]')).toHaveLength(2)

    await click(moveKey(side()[2], -1))
    await settle(() => keys()[1] === 'folder:词', 'moved')
    const put = m.requests.find((r) => r.method === 'PUT')!
    expect(JSON.parse(put.body!).items.map((i: { target: string }) => i.target)).toEqual(['n', 'x', '词', '诗'])
  })

  it('one that leads nowhere is not said to be gone, and can be taken off', async () => {
    const view: Favorite = { ...later('book:abc#v1', 'My view'), kind: 'view', of: 'abc' }
    m = await mount(shell, {
      entries: ['/s/default'],
      fixtures: { mode: 'single', data: (d) => d.spaces[0].favorites.push(view, later('x', 'A later one')) },
    })
    await settle(() => side().length === 2, 'the group')
    for (const key of ['view:book:abc#v1', 'somethingLater:x']) {
      const rows = [...document.querySelectorAll<HTMLElement>(`[data-favorite="${key}"]`)]
      expect(rows).toHaveLength(2)
      for (const row of rows) {
        expect(row.textContent).not.toContain(t.fav.missing)
        expect(row.querySelector(`[title="${t.fav.missingHelp}"], [aria-disabled]:not([data-sort-move])`)).toBeNull()
        expect(row.querySelector('[data-fav-action="clear"]')!.getAttribute('title')).toBe(t.fav.remove)
      }
    }
    await click(byLabel(t.fav.removeLabel('A later one')))
    await settle(() => side().length === 1, 'removed')
    const del = m.requests.find((r) => r.method === 'DELETE')!
    expect(decodeURIComponent(del.url)).toContain('kind=somethingLater&target=x')
  })

  it('that is gone is shown so that it can be cleared, and one without a title field is left out', async () => {
    const gone = { ...later('g', ''), missing: true }
    const bare = { ...later('b', ''), name: undefined as unknown as string }
    m = await mount(shell, {
      entries: ['/s/default'],
      fixtures: { mode: 'single', data: (d) => d.spaces[0].favorites.push(gone, bare) },
    })
    await settle(() => side().length > 0, 'the group')
    expect(keys()).toEqual(['somethingLater:g'])
    expect(side()[0].querySelector('[data-fav-action="clear"]')).not.toBeNull()
  })
})
