// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { TopBar } from '@/components/layout/TopBar'
import { FOLD } from '@/components/layout/topBarFold'
import { ViewSwitch } from '@/components/PageListView'
import { t } from '@/i18n'
import { click, installDomShims, settle } from '@/testing/harness'

vi.mock('@/components/notifications/NotificationBell', () => ({ NotificationBell: () => null }))
vi.mock('@/components/layout/SidebarToggle', () => ({ SidebarToggle: () => null }))

// While the list is busy (a view's change on its way) the views and the sort wait for it, but a new folder does not
// need the list: once the bar has folded "new folder" into the "…" menu, that menu still opens and the new folder in
// it still works, as the button standing on its own did.

beforeAll(() => installDomShims())

let root: Root | undefined
let host: HTMLElement | undefined
let restore: (() => void) | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  host?.remove()
  restore?.()
  root = host = restore = undefined
})

// The bar folds to `step`: jsdom lays nothing out, so the header says it fits from that step on.
function foldTo(step: number) {
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'HEADER' && Number(this.dataset.fold ?? 0) < step ? 2 : 1
  })
  const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'HEADER' ? 1 : 0
  })
  return () => {
    scroll.mockRestore()
    client.mockRestore()
  }
}

describe('the view menu while the list is busy', () => {
  it('opens, and its new folder works, while the views and the sort wait', async () => {
    restore = foldTo(FOLD.create)
    const made = vi.fn()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () =>
      root!.render(
        <MemoryRouter>
          <TopBar
            actions={
              <ViewSwitch
                mode="list"
                onChange={() => {}}
                table
                board={false}
                read={false}
                disabled
                sort={{
                  value: '',
                  onChange: () => {},
                  choices: [
                    ['', 'Newest'],
                    ['title', 'Title'],
                  ],
                }}
                create={{ label: t.manage.newFolder, onSelect: made }}
              />
            }
          >
            title
          </TopBar>
        </MemoryRouter>,
      ),
    )
    expect(host.querySelector('header')!.dataset.fold).toBe(String(FOLD.create))
    const trigger = host.querySelector<HTMLButtonElement>(`button[aria-label="${t.editor.more}"]`)!
    expect(trigger.disabled).toBe(false)
    expect(trigger.getAttribute('aria-disabled')).not.toBe('true')
    await click(trigger)
    await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the menu')
    const folder = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (e) => e.textContent?.trim() === t.manage.newFolder,
    )!
    expect(folder.getAttribute('aria-disabled')).not.toBe('true')
    // The sort needs the list: its choices wait.
    const sorts = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
    expect(sorts.length).toBeGreaterThan(0)
    expect(sorts.every((e) => e.getAttribute('aria-disabled') === 'true')).toBe(true)
    await click(folder)
    expect(made).toHaveBeenCalledTimes(1)
  })
})

// On a phone the bar has folded to one button, and the layouts are its menu: a pick closes it, and the layout already
// checked stays (picking it again is not a way to switch it off).
describe('the layout menu', () => {
  async function open(mode: 'list' | 'table', onChange: (m: string) => void) {
    restore = foldTo(FOLD.switches)
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () =>
      root!.render(
        <MemoryRouter>
          <TopBar actions={<ViewSwitch mode={mode} onChange={onChange} table board={false} read={false} />}>
            title
          </TopBar>
        </MemoryRouter>,
      ),
    )
    const trigger = host.querySelector<HTMLButtonElement>(`button[aria-label="${t.view.label}"][aria-haspopup="menu"]`)!
    await click(trigger)
    await settle(() => document.querySelectorAll('[role="menuitemradio"]').length > 0, 'the layouts')
  }
  const item = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((e) => e.textContent?.trim() === label)!

  it('closes after a layout is picked', async () => {
    const changed = vi.fn()
    await open('list', changed)
    await click(item(t.view.table))
    expect(changed).toHaveBeenCalledWith('table')
    await settle(() => document.querySelector('[role="menu"]') === null, 'the menu to close')
  })

  it('keeps the checked layout when it is picked again', async () => {
    const changed = vi.fn()
    await open('table', changed)
    expect(item(t.view.table).getAttribute('aria-checked')).toBe('true')
    await click(item(t.view.table))
    expect(changed).not.toHaveBeenCalled()
  })
})
