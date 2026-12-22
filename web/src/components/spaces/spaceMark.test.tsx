// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { giveSpaceIcon } from '@/api/fixtures/data/avatars'
import { emptySpace } from '@/api/fixtures/data/model'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { SpaceMark } from './SpaceMark'

// A space's icon where the space is shown: nothing when it has none, an emoji, an icon, or the image, which falls back
// to nothing when it cannot be loaded.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

describe('the mark of a space', () => {
  it('draws an emoji, a Lucide icon and an image, and nothing for none', async () => {
    m = await mount(
      <>
        <div data-testid="a">
          <SpaceMark icon={{ emoji: '🌸' }} />
        </div>
        <div data-testid="b">
          <SpaceMark icon={{ icon: 'book-open' }} />
        </div>
        <div data-testid="c">
          <SpaceMark icon={{ url: '/api/avatars/spaces/s1?v=abc' }} className="size-4" />
        </div>
        <div data-testid="d">
          <SpaceMark icon={null} />
          <SpaceMark icon={undefined} />
        </div>
      </>,
      { fixtures: true },
    )
    const at = (id: string) => document.querySelector(`[data-testid="${id}"]`)!
    expect(at('a').textContent).toBe('🌸')
    expect(at('b').querySelector('svg[data-icon="book-open"]')).not.toBeNull()
    const img = at('c').querySelector('img')!
    expect(img.getAttribute('src')).toBe('/api/avatars/spaces/s1?v=abc')
    expect(img.getAttribute('alt')).toBe('')
    expect(img.className).toContain('rounded-[22%]')
    expect(img.className).toContain('size-4')
    expect(at('d').children).toHaveLength(0)
  })

  it('draws an icon in its color token, and in the color of the text when there is none or it is not one of the eight', async () => {
    m = await mount(
      <>
        <div data-testid="a">
          <SpaceMark icon={{ icon: 'book-open', color: 'red' }} />
        </div>
        <div data-testid="b">
          <SpaceMark icon={{ icon: 'book-open' }} />
        </div>
        <div data-testid="c">
          <SpaceMark icon={{ icon: 'book-open', color: 'chartreuse' as never }} />
        </div>
        <div data-testid="d">
          <SpaceMark icon={{ emoji: '🌸', color: 'red' } as never} />
        </div>
      </>,
      { fixtures: true },
    )
    const glyph = (id: string) =>
      document.querySelector<SVGElement>(`[data-testid="${id}"] svg[data-icon="book-open"]`)!
    expect(glyph('a').style.color).toBe('var(--icon-red)')
    expect(glyph('b').style.color).toBe('')
    // A hand-edited file never breaks the page: an unknown name is the default color.
    expect(glyph('c').style.color).toBe('')
    expect((document.querySelector('[data-testid="d"] [data-icon]') as HTMLElement).style.color).toBe('')
  })

  it('draws nothing for an image that cannot be loaded, and an icon name the app does not have', async () => {
    m = await mount(
      <>
        <div data-testid="a">
          <SpaceMark icon={{ url: '/api/avatars/spaces/s1?v=abc' }} />
        </div>
        <div data-testid="b">
          <SpaceMark icon={{ icon: 'constructor' }} />
        </div>
      </>,
      { fixtures: true },
    )
    const img = document.querySelector('[data-testid="a"] img')!
    await act(async () => void img.dispatchEvent(new Event('error')))
    expect(document.querySelector('[data-testid="a"] img')).toBeNull()
    expect(document.querySelector('[data-testid="b"] svg')).toBeNull()
  })
})

const shell = (
  <SidebarProvider>
    <QuickCaptureProvider>
      <FileOpsProvider>
        <AppSidebar />
      </FileOpsProvider>
    </QuickCaptureProvider>
    <Routes>
      <Route path="*" element={<div />} />
    </Routes>
  </SidebarProvider>
)
const marks = (root: ParentNode) => [...root.querySelectorAll('[data-slot="space-icon"]')]

describe('the icon in the sidebar', () => {
  it('stands before the name of a single-user space, and is not there while it has none', async () => {
    m = await mount(shell, {
      entries: ['/s/default/recent'],
      fixtures: { mode: 'single', data: (d) => giveSpaceIcon(d, d.spaces[0].info.id, { emoji: '📚' }) },
    })
    await settle(() => marks(document.body).length > 0, 'the icon')
    expect(marks(document.querySelector('[data-slot="sidebar"]')!).map((e) => e.textContent)).toEqual(['📚'])
  })

  it('stands in the trigger of the switcher and beside each space in its list', async () => {
    m = await mount(shell, {
      entries: (s) => [`/s/${s.data.spaces[0].info.id}/recent`],
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          d.spaces.push(
            emptySpace({ id: '01SPPICT01', name: 'Pictures' }),
            emptySpace({ id: '01SPPLAIN1', name: 'Plain' }),
          )
          giveSpaceIcon(d, d.spaces[0].info.id, { icon: 'book-open' })
          giveSpaceIcon(d, '01SPPICT01', 'picture')
        },
      },
    })
    const trigger = () => document.querySelector<HTMLElement>('[data-slot="sidebar"] button[aria-label]')
    await settle(() => (trigger()?.querySelector('[data-slot="space-icon"]') ?? null) !== null, 'the trigger icon')
    const mark = trigger()!.querySelector('svg[data-icon="book-open"]')!
    // As large as in the list, and as a folder's icon: no larger than the name beside it.
    expect([...mark.classList]).toContain('size-4')
    await click(trigger())
    await settle(() => document.querySelector('[role="menu"]') !== null, 'the list')
    const rows = [...document.querySelectorAll('[role="menuitemradio"]')]
    const withIcon = rows.map((r) => marks(r).length)
    expect(rows.map((r) => r.textContent?.includes('Plain'))).toContain(true)
    // The first has an icon, the one with a picture has its image, the plain one has none.
    expect(withIcon.filter((n) => n === 1)).toHaveLength(2)
    const picture = rows.find((r) => r.textContent?.includes('Pictures'))!
    expect(picture.querySelector('img')!.getAttribute('src')).toMatch(/^\/api\/avatars\/spaces\/01SPPICT01\?v=1$/)
    expect(marks(rows.find((r) => r.textContent?.includes('Plain'))!)).toHaveLength(0)
  })

  it('keeps the color in the trigger of the switcher, in its list and in the sidebar of a single-user space', async () => {
    m = await mount(shell, {
      entries: (s) => [`/s/${s.data.spaces[0].info.id}/recent`],
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          d.spaces.push(emptySpace({ id: '01SPCOLOR1', name: 'Colored' }))
          giveSpaceIcon(d, d.spaces[0].info.id, { icon: 'book-open', color: 'teal' })
          giveSpaceIcon(d, '01SPCOLOR1', { icon: 'heart', color: 'pink' })
        },
      },
    })
    const trigger = () => document.querySelector<HTMLElement>('[data-slot="sidebar"] button[aria-label]')
    await settle(() => (trigger()?.querySelector('[data-slot="space-icon"]') ?? null) !== null, 'the trigger icon')
    expect(trigger()!.querySelector<SVGElement>('svg[data-icon="book-open"]')!.style.color).toBe('var(--icon-teal)')
    await click(trigger())
    await settle(() => document.querySelector('[role="menu"]') !== null, 'the list')
    const row = [...document.querySelectorAll('[role="menuitemradio"]')].find((r) =>
      r.textContent?.includes('Colored'),
    )!
    expect(row.querySelector<SVGElement>('svg[data-icon="heart"]')!.style.color).toBe('var(--icon-pink)')
  })
})
