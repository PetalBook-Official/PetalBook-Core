// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { keys } from '@/api/hooks'
import { dismissRescued, rescuedTexts, rescueText } from '@/lib/rescuedText'
import { t } from '@/i18n'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { RescuedTexts } from './RescuedTexts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root | undefined
let el: HTMLElement
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  rescuedTexts().forEach(dismissRescued)
  vi.unstubAllGlobals()
})
const button = (label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === label)!
// The card asks the session whose text it may show.
function signedInAs(id: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  qc.setQueryData(keys.session, { mode: 'accounts', user: { id } })
  return (
    <QueryClientProvider client={qc}>
      <RescuedTexts />
    </QueryClientProvider>
  )
}
async function show() {
  el = document.createElement('div')
  document.body.append(el)
  root = createRoot(el)
  await act(async () => root!.render(signedInAs('u')))
}

describe('text kept in memory when the session ended', () => {
  it('shows nothing when there is none', async () => {
    await show()
    expect(el.textContent).toBe('')
  })
  it('shows the text, copies it, and lets it go; the same text is kept once', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    rescueText({ ref: 'u/s/p', title: '标题', text: 'raw text' })
    rescueText({ ref: 'u/s/p', title: '标题', text: 'raw text' })
    await show()
    expect(el.querySelectorAll('textarea')).toHaveLength(1)
    expect(el.querySelector('textarea')!.value).toBe('raw text')
    await act(async () => button(t.modes.rescued.copy).click())
    expect(writeText).toHaveBeenCalledWith('raw text')
    expect(el.textContent).toContain(t.modes.rescued.copied)
    await act(async () => button(t.modes.rescued.dismiss).click())
    expect(el.textContent).toBe('')
  })
  it('keeps both texts of a page rescued twice, unless one holds the other', async () => {
    const texts = () => rescuedTexts().map((x) => x.text)
    rescueText({ ref: 'u/s/p', title: 'A', text: 'first\n' })
    rescueText({ ref: 'u/s/q', title: 'B', text: 'other page' })
    rescueText({ ref: 'u/s/p', title: 'A', text: 'second' })
    expect(texts()).toEqual(['first\n', 'other page', 'second'])
    // Typed on: the longer one has it all.
    rescueText({ ref: 'u/s/p', title: 'A', text: 'first, and more\n' })
    expect(texts()).toEqual(['other page', 'second', 'first, and more\n'])
    rescueText({ ref: 'u/s/p', title: 'A', text: 'first' })
    expect(texts()).toEqual(['other page', 'second', 'first, and more\n'])
    // The same body under another title is another text.
    rescueText({ ref: 'u/s/p', title: 'C', text: 'second' })
    expect(
      rescuedTexts()
        .filter((x) => x.text === 'second')
        .map((x) => x.title),
    ).toEqual(['A', 'C'])
    expect(new Set(rescuedTexts().map((x) => x.at)).size).toBe(4)
    await show()
    expect(el.querySelectorAll('textarea')).toHaveLength(4)
  })
  it('lets each one go with a fade, the last one too', async () => {
    exitGhostSwitch.off = false
    const animate = vi.fn(() => ({ finished: new Promise<void>(() => {}), cancel: () => {} }))
    Object.assign(Element.prototype, { animate })
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const rect = { left: 0, top: 0, right: 300, bottom: 100, width: 300, height: 100 } as DOMRect
    const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect)
    try {
      rescueText({ ref: 'u/s/p', title: 'A', text: 'first' })
      rescueText({ ref: 'u/s/q', title: 'B', text: 'second' })
      await show()
      for (const left of [1, 0]) {
        await act(async () => button(t.modes.rescued.dismiss).click())
        // What is gone is a copy for the eye alone; the page itself already has one text less.
        expect(el.querySelectorAll('[data-motion-ghost] section')).toHaveLength(1)
        expect(el.querySelectorAll('section:not([data-motion-ghost] section)')).toHaveLength(left)
      }
    } finally {
      measure.mockRestore()
      delete (Element.prototype as { animate?: unknown }).animate
      exitGhostSwitch.off = true
    }
  })
  it('says so when the clipboard is refused', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: async () => Promise.reject(new Error('no')) } })
    rescueText({ ref: 'u/s/q', title: '', text: 'x' })
    await show()
    await act(async () => button(t.modes.rescued.copy).click())
    expect(el.textContent).toContain(t.modes.rescued.copyFailed)
  })
})
