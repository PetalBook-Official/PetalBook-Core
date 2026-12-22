// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { Input } from './input'

// iOS draws a field for a date or a time as a button of its own, wider and taller than the place it is given, unless
// its appearance is taken off. The shared Input does that, so every such field has to be one.

const sources = import.meta.glob(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const classOf = async (type: string) => {
  const host = document.createElement('div')
  const root = createRoot(host)
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await act(async () => root.render(<Input type={type} />))
  const cls = host.querySelector('input')!.className.split(' ')
  await act(async () => root.unmount())
  return cls
}

describe('a field for a date or a time', () => {
  it.each(['date', 'time', 'datetime-local'])('of type %s is drawn by the page', async (type) => {
    expect(await classOf(type)).toContain('appearance-none')
  })

  it('leaves the other fields as they are', async () => {
    expect(await classOf('text')).not.toContain('appearance-none')
  })

  it('is the shared Input wherever there is one', () => {
    const raw: string[] = []
    let shared = 0
    for (const [file, text] of Object.entries(sources)) {
      for (const [, tag] of text.matchAll(
        /<(input|Input)\b(?:(?!\/>)[\s\S])*?type=(?:"|\{[^}]*')(?:date|time|datetime-local)['"]/g,
      ))
        if (tag === 'input') raw.push(file)
        else shared++
    }
    expect(raw).toEqual([])
    expect(shared).toBeGreaterThan(8)
  })
})
