// @vitest-environment jsdom
import { useRef, useState } from 'react'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { ClearText } from '@/components/ui/clear-text'
import { Textarea } from '@/components/ui/textarea'
import { t } from '@/i18n'
import { click, installDomShims, mount, type, type FxMounted } from '@/testing/harness'

beforeAll(installDomShims)
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

function Note() {
  const [text, setText] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  return (
    <>
      <Textarea ref={field} value={text} onChange={(e) => setText(e.target.value)} />
      <ClearText value={text} onChange={setText} field={field} />
      <button id="saved" onClick={() => setText('')} />
    </>
  )
}
const box = () => document.querySelector('textarea')!
const button = () => [...document.querySelectorAll('button')].find((b) => !b.hasAttribute('data-keyboard-away'))!
const shown = () => !button().className.split(' ').includes('invisible')

it('clears a text of many lines, and brings it back until something is written', async () => {
  m = await mount(<Note />, { fixtures: { mode: 'single' } })
  expect(shown()).toBe(false)
  await type(box(), 'one\ntwo\nthree')
  expect([shown(), button().textContent]).toEqual([true, t.capture.clear])

  await click(button())
  expect([box().value, shown(), button().textContent]).toEqual(['', true, t.capture.undoClear])
  await click(button())
  expect([box().value, button().textContent]).toEqual(['one\ntwo\nthree', t.capture.clear])

  await click(button())
  await type(box(), 'new')
  expect(button().textContent).toBe(t.capture.clear)
  // Saved, the field is empty, and what was cleared before is not offered.
  await click(document.querySelector('#saved')!)
  expect(shown()).toBe(false)
})

it('leaves the focus with the field', async () => {
  m = await mount(<Note />, { fixtures: { mode: 'single' } })
  for (const name of ['pointerdown', 'mousedown'])
    expect(button().dispatchEvent(new MouseEvent(name, { bubbles: true, cancelable: true }))).toBe(false)
})
