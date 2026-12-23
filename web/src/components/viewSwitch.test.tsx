// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { TopBar } from '@/components/layout/TopBar'
import { FOLD } from '@/components/layout/topBarFold'
import { ViewSwitch } from '@/components/PageListView'
import { t } from '@/i18n'
import { click, installDomShims, settle } from '@/testing/harness'
import { setWidth } from '@/testing/phoneApp'

vi.mock('@/components/notifications/NotificationBell', () => ({ NotificationBell: () => null }))
vi.mock('@/components/layout/SidebarToggle', () => ({ SidebarToggle: () => null }))

// While the list is busy (a view's change on its way) the views and the sort wait for it, but a new folder does not
// need the list: once the bar has folded "new folder" into the "…" menu, that menu still opens and the new folder in
// it still works, as the button standing on its own did.

beforeAll(() => installDomShims())

let root: Root | undefined
let host: HTMLElement | undefined
let restore: (() => void) | undefined
const realMedia = window.matchMedia
afterEach(async () => {
  window.matchMedia = realMedia
  vi.unstubAllGlobals()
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

// The layouts in one menu, on a phone from the start and elsewhere once the bar has folded: a pick closes it, and the
// layout already checked stays (picking it again is not a way to switch it off).
async function mountSwitch(width: number, step: number, props: Partial<ComponentProps<typeof ViewSwitch>> = {}) {
  setWidth(width)
  restore = foldTo(step)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () =>
    root!.render(
      <MemoryRouter>
        <TopBar
          actions={<ViewSwitch mode="list" onChange={() => {}} table={false} board={false} read={false} {...props} />}
        >
          title
        </TopBar>
      </MemoryRouter>,
    ),
  )
  return host
}

const triggers = () => [
  ...host!.querySelectorAll<HTMLButtonElement>('[data-slot="bar-actions"] button[aria-haspopup="menu"]'),
]
const named = (label: string) => triggers().filter((b) => b.getAttribute('aria-label') === label)
const radios = () => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
const item = (label: string) => radios().find((e) => e.textContent?.trim() === label)!
const open = async (trigger: HTMLElement) => {
  await click(trigger)
  await settle(() => document.querySelector('[role="menu"]') !== null, 'the menu')
}
const newPage = { label: 'New page', disabled: false, onSelect: () => {} }

describe('the views of a list on a phone', () => {
  it('are one button with the present view’s icon, and no segments', async () => {
    const bar = await mountSwitch(390, 0, { mode: 'cards' })
    expect(bar.querySelector('[role="group"]')).toBeNull()
    expect(bar.querySelectorAll('button[aria-pressed]')).toHaveLength(0)
    expect(named(t.view.label)).toHaveLength(1)
    expect(named(t.view.label)[0]!.querySelector('svg')!.getAttribute('class')).toContain('lucide-layout-grid')
  })

  it('open two choices with a tick at the present one, and a pick calls and closes', async () => {
    const changed = vi.fn()
    await mountSwitch(390, 0, { onChange: changed })
    await open(named(t.view.label)[0]!)
    expect(radios().map((r) => r.textContent?.trim())).toEqual([t.view.list, t.view.cards])
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false'])
    expect(radios().every((r) => r.querySelector('svg'))).toBe(true)
    await click(item(t.view.cards))
    expect(changed).toHaveBeenCalledWith('cards')
    await settle(() => document.querySelector('[role="menu"]') === null, 'the menu to close')
  })

  it('wait while the list is busy, the button still opening', async () => {
    await mountSwitch(390, 0, { disabled: true })
    await open(named(t.view.label)[0]!)
    expect(radios().every((r) => r.getAttribute('aria-disabled') === 'true')).toBe(true)
  })

  it('have "…" beside them for the rest, without the views in it', async () => {
    await mountSwitch(390, 0, { newPage })
    expect(named(t.view.label)).toHaveLength(1)
    await open(named(t.editor.more)[0]!)
    expect(radios()).toHaveLength(0)
  })

  it('are in the one menu on the bar’s last step', async () => {
    await mountSwitch(320, FOLD.secondary, { newPage })
    expect(triggers()).toHaveLength(2)
    // (jsdom has no styles: the one that leaves the bar at this step says so in its classes.)
    const shown = triggers().filter((b) => !b.className.split(' ').includes('fold-4:hidden'))
    expect(shown).toHaveLength(1)
    await open(shown[0]!)
    expect(radios()).toHaveLength(2)
    expect(document.querySelector('[role="menu"]')!.textContent).toContain('New page')
  })
})

describe('the views of a list from 768 px', () => {
  it('are one button each, the present one pressed', async () => {
    const bar = await mountSwitch(768, 0)
    const pressed = [...bar.querySelectorAll('[role="group"] button')].map((b) => b.getAttribute('aria-pressed'))
    expect(pressed).toEqual(['true', 'false'])
  })

  async function folded(mode: 'list' | 'table', onChange: (m: string) => void) {
    await mountSwitch(1024, FOLD.switches, { mode, onChange, table: true })
    await open(named(t.view.label)[0]!)
  }

  it('close their menu after a layout is picked', async () => {
    const changed = vi.fn()
    await folded('list', changed)
    await click(item(t.view.table))
    expect(changed).toHaveBeenCalledWith('table')
    await settle(() => document.querySelector('[role="menu"]') === null, 'the menu to close')
  })

  it('keep the checked layout when it is picked again', async () => {
    const changed = vi.fn()
    await folded('table', changed)
    expect(item(t.view.table).getAttribute('aria-checked')).toBe('true')
    await click(item(t.view.table))
    expect(changed).not.toHaveBeenCalled()
  })
})
