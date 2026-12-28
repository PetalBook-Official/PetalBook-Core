// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isLooser } from '@/api/strictness'
import { LeftOut } from '@/components/import/LeftOut'
import { whyHeld } from '@/components/device/reasons'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { tt } from '@/i18n/tenants'
import { click, type } from '@/testing/harness'
import { setWidth } from '@/testing/phoneApp'
import { typeWords } from '@/lib/typeWords'
import { AttachmentTypesDialog } from './AttachmentTypes'

const ts = tt.settings.types
let ui: Root | undefined
const render = async (node: ReactNode) => {
  setWidth(1200)
  ui = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => ui!.render(<MemoryRouter>{node}</MemoryRouter>))
}
const show = async (value: string[], floor?: string[]) => {
  const onDone = vi.fn()
  const onOpenChange = vi.fn()
  await render(
    <AttachmentTypesDialog
      open
      onOpenChange={onOpenChange}
      value={value}
      looser={floor && ((v) => isLooser('subset', 'list', undefined, v, floor))}
      onDone={onDone}
    />,
  )
  return { onDone, onOpenChange }
}
const text = () => document.querySelector('textarea')!
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLButtonElement
const done = () => button(ts.done)
const alert = () => document.querySelector('[role="alert"]')?.textContent

afterEach(async () => {
  await act(async () => ui?.unmount())
  document.body.innerHTML = ''
})

describe('the dialog of the own list', () => {
  it('holds 100 entries and refuses one more', async () => {
    const many = Array.from({ length: 99 }, (_, i) => `x${i}`)
    const { onDone } = await show(['@shown', ...many])
    await click(done())
    expect(onDone.mock.calls[0][0]).toHaveLength(100)
    await type(text(), [...many, 'y1', 'y2'].join(' '))
    expect(alert()).toBe(ts.tooMany(100))
    expect(done().disabled).toBe(true)
  })

  it('names what is more than the layer above allows', async () => {
    await show(['@shown'], ['@shown'])
    await type(text(), 'docx')
    expect(alert()).toBe(ts.looser('docx'))
    expect(done().disabled).toBe(true)
  })

  it('changes nothing on cancel', async () => {
    const { onDone, onOpenChange } = await show(['@shown'])
    await type(text(), 'docx')
    await click(button(ts.cancel))
    expect(onDone).not.toHaveBeenCalled()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

describe('what an import leaves out', () => {
  it('counts by type and offers the files', async () => {
    await render(<LeftOut names={['a/x.docx', 'a/y.docx', 'z.zip']} rule={['@shown']} mayChange={false} />)
    expect(document.body.textContent).toContain(t.import.leftOut.some(2, 'docx'))
    expect(document.body.textContent).toContain(t.import.leftOut.some(1, 'zip'))
  })
})

describe('a file held on a device for its type', () => {
  it('says the type and what may be added', () => {
    const item = { held: 'type_not_allowed', kind: 'attachment', path: 'assets/p/a.docx', allowed: ['png'] }
    expect(whyHeld(item as unknown as Parameters<typeof whyHeld>[0])).toBe(
      tk.why.typeNotAllowed('docx', typeWords(['png'])),
    )
  })
})
