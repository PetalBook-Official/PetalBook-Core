import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest'
import { t } from '@/i18n'
import { TopBar } from '@/components/layout/TopBar'
import { click } from '../editor/pageTestKit'
import { SelectionBar } from './SelectionBar'
import { installDomShims } from '@/testing/harness'

vi.mock('@/components/notifications/NotificationBell', () => ({ NotificationBell: () => <i /> }))
vi.mock('@/components/layout/SidebarToggle', () => ({ SidebarToggle: () => null }))

// jsdom does no layout: the bar is made too narrow at every step but the last, or wide enough at the first.
function room(narrow: boolean) {
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'HEADER' ? (narrow && this.dataset.fold !== '4' ? 900 : 300) : 0
  })
  const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'HEADER' ? 400 : 0
  })
  return () => {
    scroll.mockRestore()
    client.mockRestore()
  }
}

const calls = { move: vi.fn(), del: vi.fn(), clear: vi.fn(), field: vi.fn(), tags: vi.fn() }
let host: HTMLElement | null = null
let root: Root | null = null
let restore: (() => void) | null = null
afterEach(async () => {
  restore?.()
  await act(async () => root?.unmount())
  host?.remove()
  document.body.querySelectorAll('[role="menu"], [data-base-ui-inert]').forEach((e) => e.remove())
  host = restore = root = null
  Object.values(calls).forEach((f) => f.mockClear())
})

async function mount(narrow: boolean, extras = true) {
  restore = room(narrow)
  host = document.createElement('div')
  document.body.append(host)
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await act(async () =>
    (root = createRoot(host!)).render(
      <MemoryRouter>
        <TopBar
          actions={
            <SelectionBar
              count={3}
              onMove={calls.move}
              onDelete={calls.del}
              onClear={calls.clear}
              onSetField={extras ? calls.field : undefined}
              onTags={extras ? calls.tags : undefined}
            />
          }
        >
          trail
        </TopBar>
      </MemoryRouter>,
    ),
  )
  return host.querySelector<HTMLElement>('header')!
}
const items = () => [...document.querySelectorAll('[role^="menuitem"]')].map((e) => e.textContent)

beforeAll(installDomShims)

describe('the selection bar on a narrow bar', () => {
  it('says how many are selected in words, at every width', async () => {
    for (const narrow of [false, true]) {
      const bar = await mount(narrow)
      expect(bar.querySelector('[role="toolbar"]')!.textContent).toContain(t.manage.selected(3))
      await act(async () => root?.unmount())
      restore?.()
      host?.remove()
    }
  })

  it('puts the move and the delete into the More menu once the bar is at its last step', async () => {
    const bar = await mount(true)
    expect(bar.dataset.fold).toBe('4')
    await click(bar.querySelector(`[aria-label="${t.editor.more}"]`)!)
    expect(items()).toEqual([t.manage.move, t.manage.setField, t.manage.editTags, t.manage.delete])
    await click([...document.querySelectorAll('[role^="menuitem"]')].find((e) => e.textContent === t.manage.delete)!)
    expect(calls.del).toHaveBeenCalledTimes(1)
  })

  it('keeps the menu to the actions that are not buttons while the bar has room', async () => {
    const bar = await mount(false)
    expect(bar.dataset.fold).toBe('0')
    await click(bar.querySelector(`[aria-label="${t.editor.more}"]`)!)
    expect(items()).toEqual([t.manage.setField, t.manage.editTags])
  })

  it('has a menu on the last step even with no field or tag actions (a trash and a move only)', async () => {
    const bar = await mount(true, false)
    await click(bar.querySelector(`[aria-label="${t.editor.more}"]`)!)
    expect(items()).toEqual([t.manage.move, t.manage.delete])
  })
})
