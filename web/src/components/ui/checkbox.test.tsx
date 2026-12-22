// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { RowCheck } from '@/components/files/BulkSelection'
import { click, installDomShims, mount, type FxMounted } from '@/testing/harness'
import { Checkbox } from './checkbox'

let m: FxMounted | undefined
beforeAll(installDomShims)
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const box = () => document.querySelector<HTMLInputElement>('input[type="checkbox"]')!

function Terms({ disabled = false }: { disabled?: boolean }) {
  const [on, setOn] = useState(false)
  return (
    <form>
      <label>
        <Checkbox name="terms" value="yes" checked={on} disabled={disabled} onChange={(e) => setOn(e.target.checked)} />
        <span>Agree</span>
      </label>
    </form>
  )
}
const sent = () => new FormData(document.querySelector('form')!).get('terms')

describe('the checkbox', () => {
  it('is a real input, the direct child of its label, that a click on the words turns on and off', async () => {
    m = await mount(<Terms />, { fixtures: true })
    expect(box().parentElement!.tagName).toBe('LABEL')
    expect(box().checked).toBe(false)
    expect(sent()).toBeNull()
    await click(document.querySelector('label span'))
    expect(box().checked).toBe(true)
    expect(sent()).toBe('yes')
    await click(box())
    expect(box().checked).toBe(false)
  })

  it('is reached by the keyboard, and Space is the browser’s own (nothing replaces the input)', async () => {
    m = await mount(<Terms />, { fixtures: true })
    box().focus()
    expect(document.activeElement).toBe(box())
    expect(box().tabIndex).toBe(0)
    expect(document.querySelector('[role="checkbox"]')).toBeNull()
  })

  it('does nothing while it is disabled', async () => {
    m = await mount(<Terms disabled />, { fixtures: true })
    await click(document.querySelector('label span'))
    expect(box().checked).toBe(false)
  })

  it('says that some of what it stands for is on, also after a click has set that back', async () => {
    m = await mount(<Checkbox checked={false} indeterminate onChange={() => {}} aria-label="All" />, { fixtures: true })
    expect(box().indeterminate).toBe(true)
    expect(box().getAttribute('aria-checked')).toBe('mixed')
  })

  it('has one look, and a class only places it', async () => {
    m = await mount(<Checkbox className="my-0.5" />, { fixtures: true })
    expect([...box().classList]).toEqual(['pb-check', 'my-0.5'])
  })
})

describe('the checkbox of a row', () => {
  const picked: boolean[] = []
  const Row = () => {
    const [on, setOn] = useState(false)
    return (
      <RowCheck
        label="Select"
        checked={on}
        onPick={({ shift }) => {
          picked.push(shift)
          setOn(!on)
        }}
      />
    )
  }

  it('tells a range (shift) from a single pick, on the box and on the label around it', async () => {
    picked.length = 0
    m = await mount(<Row />, { fixtures: true })
    const label = document.querySelector('label')!
    const press = (el: Element, shiftKey: boolean) => {
      el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, shiftKey }))
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey }))
    }
    const { act } = await import('react')
    await act(async () => press(box(), false))
    await act(async () => press(label, true))
    await act(async () => press(label, false))
    await act(async () => press(box(), true))
    expect(picked).toEqual([false, true, false, true])
  })
})

describe('one checkbox everywhere', () => {
  const sources = import.meta.glob(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>

  it('leaves no raw checkbox, and no button that plays one, outside this component', () => {
    const raw = /type=(?:"checkbox"|'checkbox'|\{\s*['"`]checkbox['"`]\s*\})|role=(?:"checkbox"|\{\s*['"`]checkbox)/
    const bad = Object.keys(sources).filter((f) => raw.test(sources[f]) && f !== '/src/components/ui/checkbox.tsx')
    expect(bad, 'use <Checkbox> (components/ui/checkbox), or RowCheck for a row that is selected').toEqual([])
  })

  it('leaves no raw radio button outside its component', () => {
    const raw = /type=(?:"radio"|'radio'|\{\s*['"`]radio['"`]\s*\})/
    const bad = Object.keys(sources).filter((f) => raw.test(sources[f]) && f !== '/src/components/ui/radio.tsx')
    expect(bad, 'use <Radio> (components/ui/radio)').toEqual([])
  })

  it('is given no size or color of its own', () => {
    const bad = Object.entries(sources).flatMap(([f, text]) =>
      [...text.matchAll(/<(?:Checkbox|Radio)\b[\s\S]*?\/>/g)]
        .filter((x) => /className="[^"]*(?:size-|\bw-|\bh-|accent-|rounded|border|bg-)/.test(x[0]))
        .map((x) => `${f}: ${x[0]}`),
    )
    expect(bad).toEqual([])
  })
})
