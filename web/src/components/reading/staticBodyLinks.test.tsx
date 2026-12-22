// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { StaticBody } from './StaticBody'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A link to a file the browser can only save is saved from where the person is; a new window for it opens empty.
it('saves a file that cannot be shown without opening a window', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const markdown = [
    '[rtf](/assets/P/rich-ff7d176d.rtf)',
    '[pdf](/assets/P/manual-0123abcd.pdf#page=3)',
    '[picture](photo.PNG)',
    '[web](https://example.com/a.zip)',
  ].join('\n\n')
  await act(async () => root.render(<StaticBody markdown={markdown} space="s" folder="f" />))
  const link = (text: string) => [...host.querySelectorAll('a')].find((a) => a.textContent === text)!
  expect(link('rtf').getAttribute('href')).toBe('/api/spaces/s/files/assets/P/rich-ff7d176d.rtf')
  expect(link('rtf').getAttribute('target')).toBeNull()
  // Empty: the name is the one the server sends.
  expect(link('rtf').getAttribute('download')).toBe('')
  for (const shown of ['pdf', 'picture', 'web']) {
    expect(link(shown).getAttribute('target'), shown).toBe('_blank')
    expect(link(shown).getAttribute('download'), shown).toBeNull()
  }
  await act(async () => root.unmount())
})
