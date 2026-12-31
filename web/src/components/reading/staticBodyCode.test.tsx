// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { StaticBody } from './StaticBody'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('has a gap between two pieces of code that touch, and nowhere else', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const markdown = '*~~**`a`**~~`b`* `c` **`d`**，`e`\n\n**`f`**\n\n`g`[`h`](https://example.com)'
  await act(async () => root.render(<StaticBody markdown={markdown} space="s" folder="f" />))
  expect([...host.querySelectorAll('code.pb-code-gap')].map((e) => e.textContent)).toEqual(['a', 'g'])
  expect(host.querySelector('p')!.textContent).toBe('ab c d，e')
  await act(async () => root.unmount())
})
