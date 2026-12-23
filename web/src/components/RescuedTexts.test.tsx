// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { keys } from '@/api/hooks'
import { dismissRescued, rescuedTexts, rescueText } from '@/lib/rescuedText'
import { t } from '@/i18n'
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
  it('keeps one entry per page: the newest text wins, other pages stay', async () => {
    rescueText({ ref: 'u/s/p', title: 'A', text: 'first' })
    rescueText({ ref: 'u/s/q', title: 'B', text: 'other page' })
    rescueText({ ref: 'u/s/p', title: 'A', text: 'second' })
    expect(rescuedTexts().map((x) => x.text)).toEqual(['other page', 'second'])
    await show()
    expect([...el.querySelectorAll('textarea')].map((x) => x.value)).toEqual(['other page', 'second'])
  })
  it('says so when the clipboard is refused', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: async () => Promise.reject(new Error('no')) } })
    rescueText({ ref: 'u/s/q', title: '', text: 'x' })
    await show()
    await act(async () => button(t.modes.rescued.copy).click())
    expect(el.textContent).toContain(t.modes.rescued.copyFailed)
  })
})
