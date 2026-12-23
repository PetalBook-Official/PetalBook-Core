// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { StaticBody } from './StaticBody'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const roots: Root[] = []
afterEach(() => act(async () => roots.splice(0).forEach((root) => root.unmount())))

async function draw(markdown: string) {
  const host = document.createElement('div')
  const root = createRoot(host)
  roots.push(root)
  await act(async () => root.render(<StaticBody markdown={markdown} space="s" folder="f" />))
  return host
}

describe('a link round something that is not text, in the reading view', () => {
  it('can be followed from an image', async () => {
    const a = (await draw('[![x](y.png)](https://example.com "t")')).querySelector('a')
    expect(a?.getAttribute('href')).toBe('https://example.com')
    expect(a?.getAttribute('title')).toBe('t')
    expect(a?.querySelector('img')).not.toBeNull()
  })

  it('can be followed from raw HTML and a formula', async () => {
    const el = await draw('[<img src="y.png">](https://example.com) [$x$](https://example.com)')
    expect(el.querySelector('a code[data-raw-inline]')).not.toBeNull()
    expect(el.querySelector('a .pb-math-inline')).not.toBeNull()
  })

  it('is not made of an unsafe address', async () => {
    const el = await draw('[![x](y.png)](javascript:alert)')
    expect(el.querySelector('img')).not.toBeNull()
    expect(el.querySelector('a')).toBeNull()
  })
})
