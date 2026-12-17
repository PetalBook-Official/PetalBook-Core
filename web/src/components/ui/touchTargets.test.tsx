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
import { expectCompactHit } from '@/testing/touch'

// jsdom cannot measure, so these check that the shared controls carry the classes that give them a 44 px tap area on a
// touch screen (the owner's rule), and nothing for the mouse. A compact control (a button, a switch, a chip) keeps its
// look and has the `touch-hit` box; a field, a menu row and a list row are 44 px tall by their own size.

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
  it('every Button size keeps its compact look and has the tap box of touch-hit, icon buttons too', async () => {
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
    for (const s of [...sizes, ...iconSizes]) {
      const b = m.container.querySelector(`[data-size="${s}"]`)!
      expectCompactHit(b, s)
      // Nothing that makes the box itself 44 px, not on a touch screen and not at a width.
      expect(b.className, s).not.toMatch(/(min-h|min-w|h|w|size)-11/)
    }
    // The default and the large size are one step taller to touch, the others are as for a mouse.
    expect(m.container.querySelector('[data-size="default"]')!.className).toContain('pointer-coarse:h-9')
    expect(m.container.querySelector('[data-size="lg"]')!.className).toContain('pointer-coarse:h-10')
    for (const s of ['xs', 'sm', ...iconSizes])
      expect(m.container.querySelector(`[data-size="${s}"]`)!.className).not.toContain('pointer-coarse:h-')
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
    expectCompactHit(m.container.querySelector('[role="switch"]'))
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
