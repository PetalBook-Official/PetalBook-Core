// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { MS } from '@/lib/motion'
import { appNotices, ORDER, type NoticeKind } from '@/lib/notices'
import { installDomShims } from '@/testing/harness'
import { Notice, NoticeArea, NoticeHost } from './Notice'

// The one notice at the top of a page. jsdom lays nothing out: what is where is the screenshots' to show.

beforeAll(() => {
  installDomShims()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
})

let root: Root | undefined
let box: HTMLElement
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  box.remove()
  exitGhostSwitch.off = true
  vi.useRealTimers()
  vi.unstubAllGlobals()
  delete (Element.prototype as { animate?: unknown }).animate
})

async function draw(ui: ReactNode) {
  if (!root) {
    box = document.body.appendChild(document.createElement('div'))
    root = createRoot(box)
  }
  await act(async () => root!.render(ui))
}

const say = (kind: NoticeKind, text: string, open = true) => (
  <Notice key={kind} kind={kind} open={open} tone="quiet" icon={null} slot={`n-${kind}`} text={text} />
)
const cards = () => [...document.querySelectorAll<HTMLElement>('[data-notice-row]')]
const shown = () => cards().map((c) => c.textContent)

describe('the notices of a page', () => {
  it('shows one at a time, the most important, whatever the order they came in', async () => {
    const all = [say('open-space', 'open'), say('offline', 'away'), say('lost', 'gone'), say('view-as', 'viewing')]
    await draw(
      <>
        <NoticeHost />
        {all}
      </>,
    )
    expect(shown()).toEqual(['viewing'])
    await draw(
      <>
        <NoticeHost />
        {all.slice(0, 3)}
      </>,
    )
    expect(shown()).toEqual(['gone'])
    await draw(
      <>
        <NoticeHost />
        {all.slice(0, 2)}
      </>,
    )
    expect(shown()).toEqual(['away'])
    expect(document.documentElement.hasAttribute('data-notice')).toBe(true)
  })

  it('has the order the letter of the design asks for', () => {
    const at = (k: NoticeKind) => ORDER.indexOf(k)
    expect(at('view-as')).toBe(0)
    expect(at('guest-texts')).toBe(at('settings') + 1)
    expect(at('urgent')).toBeLessThan(at('lost'))
    expect(at('lost')).toBeLessThan(at('announcement'))
    expect(at('announcement')).toBeLessThan(at('offline'))
    expect(ORDER.slice(-3)).toEqual(['managing', 'scoped', 'open-space'])
  })

  it('has one that came with the page in the first frame, with no motion', () => {
    const played = vi.fn()
    Object.assign(Element.prototype, { animate: played })
    box = document.body.appendChild(document.createElement('div'))
    root = createRoot(box)
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false })
    flushSync(() =>
      root!.render(
        <>
          <NoticeHost />
          {say('kept', 'as kept')}
        </>,
      ),
    )
    expect(shown()).toEqual(['as kept'])
    expect(played).not.toHaveBeenCalled()
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  })

  it('keeps what it said while it leaves', async () => {
    exitGhostSwitch.off = false
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    Object.assign(Element.prototype, { animate: () => ({ cancel() {} }) })
    const page = (open: boolean) => (
      <>
        <NoticeHost />
        {say('device', 'not sent', open)}
      </>
    )
    await draw(page(true))
    vi.useFakeTimers()
    await draw(page(false))
    expect(shown()).toEqual(['not sent'])
    expect(document.querySelector('[data-top-row]')!.hasAttribute('inert')).toBe(true)
    expect(document.documentElement.hasAttribute('data-notice')).toBe(false)
    await act(async () => void vi.advanceTimersByTime(MS.page))
    expect(cards()).toHaveLength(0)
  })

  it('leaves nothing behind when its page is gone', async () => {
    await draw(
      <>
        <NoticeHost />
        {say('settings', 'broken')}
      </>,
    )
    await draw(<NoticeHost />)
    expect(appNotices.get().top).toBeNull()
    expect(cards()).toHaveLength(0)
  })

  it('tells what a panel over the page says at the top of the panel', async () => {
    await draw(
      <>
        <NoticeHost />
        <section data-testid="panel">
          <NoticeArea>{say('lost', 'gone')}</NoticeArea>
        </section>
        {say('open-space', 'open')}
      </>,
    )
    const panel = document.querySelector('[data-testid="panel"]')!
    expect(panel.querySelector('[data-notice-row]')!.textContent).toBe('gone')
    expect(document.querySelector('[data-top-row]')!.textContent).toBe('open')
    expect(cards()).toHaveLength(2)
  })

  it('says how high its words are, for the stylesheet to size the row by', async () => {
    const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 40 })
    await draw(
      <>
        <NoticeHost />
        {say('kept', 'two lines of words')}
      </>,
    )
    expect(document.documentElement.style.getPropertyValue('--notice-text')).toBe('40px')
    expect(document.querySelector('[data-top-row]')!.classList).toContain('window-banner')
    await draw(<NoticeHost />)
    expect(document.documentElement.style.getPropertyValue('--notice-text')).toBe('')
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', real)
  })

  it('sends the focus back where it was when it is put away', async () => {
    const page = (open: boolean) => (
      <>
        <NoticeHost />
        <textarea />
        <Notice
          open={open}
          kind="settings"
          tone="warning"
          icon={null}
          slot="n"
          text="broken"
          close={{ label: 'Dismiss', onClose: () => void draw(page(false)) }}
        />
      </>
    )
    await draw(page(true))
    const field = document.querySelector('textarea')!
    const cross = document.querySelector<HTMLButtonElement>('[aria-label="Dismiss"]')!
    await act(async () => field.focus())
    await act(async () => cross.focus())
    await act(async () => cross.click())
    expect(document.activeElement).toBe(field)
  })
})
