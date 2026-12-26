// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { useNotice, type Notice } from '@/lib/useNotice'
import { installDomShims } from '@/testing/harness'
import { dropCover, liftCover, raiseCover, useHoldCover } from '@/components/ui/cover'
import { useGoing, type Going } from './going'

// What the sign-in shows while something is on its way: the copy that lies over the app until it is there, the page
// that says where the browser is going, and the message of the last try. The clock is the test's own.

let root: Root
let host: HTMLElement
let ends: (() => void)[] = []
beforeAll(() => {
  installDomShims()
  exitGhostSwitch.off = false
  Object.assign(Element.prototype, {
    animate: () => {
      const a = { onfinish: null as (() => void) | null, cancel() {} }
      ends.push(() => a.onfinish?.())
      return a
    },
  })
})
afterAll(() => {
  exitGhostSwitch.off = true
  delete (Element.prototype as { animate?: unknown }).animate
})
beforeEach(() => {
  vi.useFakeTimers()
  ends = []
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
const end = () => ends.forEach((f) => f())
afterEach(async () => {
  end()
  dropCover()
  await act(async () => root.unmount())
  host.remove()
  vi.useRealTimers()
})
const show = (ui: ReactNode) => act(async () => root.render(ui))
const pass = (ms: number) => act(async () => vi.advanceTimersByTime(ms))
const cover = () => document.querySelector<HTMLElement>('body > [data-motion-ghost]')
const fading = () => cover()?.style.opacity === '0'

describe('the cover from the sign-in to the app', () => {
  const raise = async () => {
    await show(
      <form>
        <input id="p" name="password" type="password" defaultValue="hunter2" />
      </form>,
    )
    raiseCover(host.querySelector('form'))
  }

  it('is for the eye alone and keeps no password, only as many dots', async () => {
    await raise()
    expect(cover()!.hasAttribute('inert')).toBe(true)
    expect(cover()!.style.pointerEvents).toBe('none')
    expect(cover()!.querySelector('#p, [name], input[type="password"]')).toBeNull()
    expect(cover()!.querySelector('input')!.value).toBe('xxxxxxx')
  })

  it('has a solid ground of its own: a page whose own ground lets light through does not show the app', async () => {
    await raise()
    expect(cover()!.classList).toContain('bg-background')
    expect(cover()!.firstElementChild!.tagName).toBe('FORM')
  })

  it('has the menu button of the title row on it, which stands beside the screen', async () => {
    const strip = document.body.appendChild(document.createElement('div'))
    strip.dataset.slot = 'title-strip'
    strip.innerHTML = '<button data-titlebar-menu>menu</button>'
    await raise()
    strip.remove()
    expect(cover()!.querySelector('[data-slot="title-strip"] button')!.textContent).toBe('menu')
  })

  it('fades when the app is there, and is gone at the end', async () => {
    await raise()
    expect(fading()).toBe(false)
    liftCover()
    expect(fading()).toBe(true)
    end()
    expect(cover()).toBeNull()
  })

  it('fades by itself when the app takes long', async () => {
    await raise()
    await pass(500)
    expect(fading()).toBe(true)
  })

  it('stays while a placeholder is under it, no longer than its longest time', async () => {
    const Wait = ({ on }: { on: boolean }) => (useHoldCover(on), null)
    await raise()
    await show(<Wait on />)
    liftCover()
    expect(fading()).toBe(false)
    await show(<Wait on={false} />)
    expect(fading()).toBe(true)
    end()
    await raise()
    await show(<Wait on />)
    liftCover()
    await pass(500)
    expect(fading()).toBe(true)
  })
})

describe('on the way to another sign-in page', () => {
  let going: Going
  const returned = vi.fn()
  function Page() {
    going = useGoing(returned)
    return (
      <a href="#there" onClick={(e) => going.follow(e, 'acme', { name: 'Acme', icon: '' }, { provider: 'acme' })}>
        {going.to ? `to ${going.to.name}` : 'here'}
      </a>
    )
  }
  const press = (init: MouseEventInit = {}) =>
    act(async () => {
      const e = new MouseEvent('click', { bubbles: true, cancelable: true, ...init })
      host.querySelector('a')!.dispatchEvent(e)
      // The link goes by itself: the page only shows that it does.
      expect(e.defaultPrevented).toBe(false)
    })

  it('shows the press at once and says where it goes only when that takes a while', async () => {
    await show(<Page />)
    await press()
    expect(going.pressed).toBe('acme')
    expect(host.textContent).toBe('here')
    await pass(400)
    expect(host.textContent).toBe('to Acme')
  })

  it('a click that opens another tab leaves the page as it is', async () => {
    await show(<Page />)
    await press({ ctrlKey: true })
    await pass(1000)
    expect(going.pressed).toBe('')
    expect(host.textContent).toBe('here')
  })

  it('canceled, or come back to with the Back button, the page is as before', async () => {
    window.stop = vi.fn()
    await show(<Page />)
    await press()
    await act(async () => going.cancel())
    expect(window.stop).toHaveBeenCalled()
    await pass(1000)
    expect(host.textContent).toBe('here')
    await press()
    await pass(400)
    const back = Object.assign(new Event('pageshow'), { persisted: true })
    await act(async () => void window.dispatchEvent(back))
    expect(host.textContent).toBe('here')
    expect(returned).toHaveBeenCalledTimes(1)
  })
})

describe('the message of the last try', () => {
  let n: Notice
  const Form = () => ((n = useNotice()), null)
  const now = () => ({ text: n.text, attempt: n.attempt, stale: n.stale })

  it('stays, dimmed, while the next one runs; the same words again are a new message', async () => {
    await show(<Form />)
    await act(async () => n.hold())
    expect(now()).toEqual({ text: '', attempt: 0, stale: false })
    await act(async () => n.say('Wrong code'))
    await act(async () => n.hold())
    expect(now()).toEqual({ text: 'Wrong code', attempt: 1, stale: true })
    await act(async () => n.say('Wrong code'))
    expect(now()).toEqual({ text: 'Wrong code', attempt: 2, stale: false })
  })

  it('goes when the next try says nothing', async () => {
    await show(<Form />)
    await act(async () => n.say('Wrong code'))
    await act(async () => n.settle())
    expect(n.text).toBe('Wrong code')
    await act(async () => n.hold())
    await act(async () => n.settle())
    expect(n.text).toBe('')
  })
})
