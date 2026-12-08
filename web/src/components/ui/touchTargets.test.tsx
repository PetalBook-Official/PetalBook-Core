// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { createRoot, type Root } from 'react-dom/client'
import { act, type ReactNode } from 'react'
import { installDomShims } from '@/testing/harness'

// jsdom cannot measure, so these check that the shared controls carry the classes that make them 44 px tall on a
// touch screen (the `pointer-coarse:` variant), and nothing for the mouse.

beforeAll(installDomShims)

let m: { container: HTMLElement; root: Root } | undefined
async function mount(ui: ReactNode) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => root.render(ui))
  m = { container, root }
  return m
}
afterEach(async () => {
  if (m) await act(async () => m!.root.unmount())
  m?.container.remove()
  m = undefined
})

const sizes = ['default', 'xs', 'sm', 'lg'] as const
const iconSizes = ['icon', 'icon-xs', 'icon-sm', 'icon-lg'] as const

describe('touch targets of the shared controls', () => {
  it('every Button size is 44 px tall on a touch screen, icon buttons 44 wide too', async () => {
    m = await mount(
      <div>
        {sizes.map((s) => (
          <Button key={s} size={s} data-size={s}>
            x
          </Button>
        ))}
        {iconSizes.map((s) => (
          <Button key={s} size={s} data-size={s} aria-label={s} />
        ))}
      </div>,
    )
    for (const s of sizes) {
      const b = m.container.querySelector(`[data-size="${s}"]`)!
      expect(b.className).toContain('pointer-coarse:min-h-11')
    }
    for (const s of iconSizes) {
      const b = m.container.querySelector(`[data-size="${s}"]`)!
      expect(b.className).toContain('pointer-coarse:min-h-11')
      expect(b.className).toContain('pointer-coarse:min-w-11')
    }
  })

  it('fields and the native select are 44 px tall on a touch screen', async () => {
    m = await mount(
      <div>
        <Input aria-label="i" />
        <Textarea aria-label="t" />
        <NativeSelect aria-label="s">
          <option>a</option>
        </NativeSelect>
      </div>,
    )
    for (const sel of ['input', 'textarea', 'select']) {
      expect(m.container.querySelector(sel)!.className).toContain('pointer-coarse:min-h-11')
    }
  })

  it('the switch keeps its look and gets an invisible 44 px tap box on a touch screen', async () => {
    m = await mount(<Switch aria-label="on" />)
    const cls = m.container.querySelector('[role="switch"]')!.className
    expect(cls).toContain('h-5 w-9')
    expect(cls).toContain('pointer-coarse:before:absolute')
    expect(cls).toContain('pointer-coarse:before:-inset-y-3')
    expect(cls).toContain('pointer-coarse:before:-inset-x-1')
  })

  it('menu rows are 44 px tall on a touch screen', async () => {
    m = await mount(
      <div>
        <DropdownMenu open>
          <DropdownMenuTrigger>o</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>one</DropdownMenuItem>
            <DropdownMenuCheckboxItem checked>two</DropdownMenuCheckboxItem>
            <DropdownMenuRadioGroup value="a">
              <DropdownMenuRadioItem value="a">three</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <ContextMenu>
          <ContextMenuTrigger>c</ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem>four</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      </div>,
    )
    const rows = [
      ...document.body.querySelectorAll('[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"]'),
    ]
    expect(rows.length).toBe(3)
    for (const r of rows) expect(r.className).toContain('pointer-coarse:min-h-11')
  })
})
