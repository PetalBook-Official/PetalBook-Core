// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ApiError } from '@/api/client'
import type { SaveSnapshot } from '@/editor/saveController'
import { t } from '@/i18n'
import { click, installDomShims, settle } from '@/testing/harness'
import { NOBODY } from './mergeNews'
import { SaveIndicator, SaveNews } from './SaveIndicator'

beforeAll(installDomShims)

let root: Root | undefined
let host: HTMLElement | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  host?.remove()
  document.body.innerHTML = ''
  root = host = undefined
})

const failed = (e: Error): SaveSnapshot => ({ state: 'error', error: e })
const broken = failed(new ApiError(400, 'invalid', 'boom'))
const at = '2026-12-23T12:00:00Z'
const noop = () => undefined

const markup = (snapshot: SaveSnapshot, draftSafe: boolean, kept = true) =>
  renderToStaticMarkup(
    <SaveIndicator
      snapshot={snapshot}
      draftSafe={draftSafe}
      kept={kept}
      savedAt={at}
      onRetry={noop}
      onOpenConflict={noop}
    />,
  )

describe('SaveIndicator when the remote cannot be reached', () => {
  it('says the draft is safe on the server, not that saving failed', () => {
    const e = new ApiError(
      503,
      'unavailable',
      '暂时连不上',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      '远端仓库现在连不上',
    )
    const html = markup(failed(e), true)
    expect(html).toContain('已作为草稿保存在服务器上')
    expect(html).toContain('远端仓库现在连不上')
    expect(html).not.toContain('保存失败')
  })
  it('says the text is still on this device when the server has not got it', () => {
    expect(markup(failed(new ApiError(503, 'unavailable', 'x')), false)).toContain('暂存在此设备上')
  })
  it.each(['unavailable', 'network', 'quota_exceeded', 'file_too_large'] as const)(
    'text this device refused to keep is said to be on this page alone (%s)',
    (code) => {
      const html = markup(failed(new ApiError(0, code, 'x')), false, false)
      expect(html).toContain(t.editor.save.notKept)
      expect(html).toContain(t.editor.save.notKeptHint)
    },
  )
  it('other errors keep their words', () => {
    expect(markup(broken, true)).toContain('保存失败')
  })
})

async function show(snapshot: SaveSnapshot) {
  const onRetry = vi.fn()
  const onOpenConflict = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () =>
    root!.render(
      <>
        <textarea />
        <SaveIndicator
          snapshot={snapshot}
          draftSafe={false}
          kept
          savedAt={at}
          onRetry={onRetry}
          onOpenConflict={onOpenConflict}
        />
      </>,
    ),
  )
  const icon = host.querySelector<HTMLButtonElement>('button[data-slot="save-state"]')!
  return { icon, onRetry, onOpenConflict, text: host.querySelector('textarea')! }
}

const popover = () => document.querySelector<HTMLElement>('[data-slot="popover-content"]')
const opened = () => settle(() => popover() !== null, 'the sentence')
const action = () => popover()!.querySelector('button')

// A press of a finger: down and up, then a click that says it came from a pointer.
const tap = (el: HTMLElement) =>
  act(async () => {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'])
      el.dispatchEvent(
        Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true }), { pointerType: 'touch' }),
      )
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
  })

describe('the save state’s button', () => {
  it('is an icon alone, named with its sentence, which a mouse sees as its title', async () => {
    const { icon } = await show(broken)
    expect(icon.textContent).toBe('')
    expect(icon.getAttribute('aria-label')).toContain(t.editor.save.failed)
    expect(icon.getAttribute('title')).toContain(t.editor.save.failed)
    expect(icon.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
    expect(icon.getAttribute('role')).toBeNull()
  })

  it('opens the sentence on a tap and does not retry; the button in it does', async () => {
    const { icon, onRetry } = await show(broken)
    await tap(icon)
    await opened()
    expect(popover()!.textContent).toContain(t.editor.save.failed)
    expect(popover()!.hasAttribute('data-editor-bar')).toBe(true)
    expect(onRetry).not.toHaveBeenCalled()
    expect(action()!.textContent).toBe(t.editor.save.retry)
    await click(action())
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('has no button where there is nothing to do', async () => {
    const { icon } = await show({ state: 'saved' })
    await tap(icon)
    await opened()
    expect(action()).toBeNull()
  })

  it('opens the dialog of a conflict from its button', async () => {
    const { icon, onOpenConflict } = await show({ state: 'conflict' })
    await tap(icon)
    await opened()
    expect(onOpenConflict).not.toHaveBeenCalled()
    await click(action())
    expect(onOpenConflict).toHaveBeenCalledTimes(1)
    await settle(() => popover() === null, 'the sentence gone')
  })

  it('leaves the focus in the text when it is touched', async () => {
    const { icon, text } = await show(broken)
    text.focus()
    await tap(icon)
    await opened()
    await act(async () => new Promise((r) => setTimeout(r, 50)))
    expect(document.activeElement).toBe(text)
  })

  it('takes the focus into the sentence when it is pressed from the keyboard', async () => {
    const { icon } = await show(broken)
    icon.focus()
    await click(icon)
    await opened()
    await settle(() => popover()!.contains(document.activeElement), 'the focus')
  })
})

describe('what a screen reader hears of saving', () => {
  let to: (s: SaveSnapshot) => Promise<void>
  async function listen() {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    let set!: (s: SaveSnapshot) => void
    function Probe() {
      const [snapshot, setSnapshot] = useState<SaveSnapshot>({ state: 'saved' })
      set = setSnapshot
      return <SaveNews snapshot={snapshot} draftSafe={false} kept savedAt={at} />
    }
    await act(async () => root!.render(<Probe />))
    to = (s) => act(async () => set(s))
  }
  const alert = () => host!.querySelector('[role="alert"]')!.textContent
  const status = () => host!.querySelector('[role="status"]')!.textContent

  it('is nothing for autosaves', async () => {
    await listen()
    for (const state of ['dirty', 'storing', 'drafted', 'dirty', 'saved'] as const) {
      await to({ state })
      expect([alert(), status()]).toEqual(['', ''])
    }
  })

  it('is a failure once, and the save after it', async () => {
    await listen()
    await to(broken)
    const said = alert()
    expect(said).toContain(t.editor.save.failed)
    const node = host!.querySelector('[role="alert"]')!.firstChild
    await to(failed(new ApiError(400, 'invalid', 'boom again')))
    expect(alert()).toBe(said)
    expect(host!.querySelector('[role="alert"]')!.firstChild).toBe(node)
    await to({ state: 'drafted' })
    expect(alert()).toBe('')
    expect(status()).not.toBe('')
    await to({ state: 'dirty' })
    expect(status()).toBe('')
  })

  it('is another kind of failure again', async () => {
    await listen()
    await to(broken)
    await to({ state: 'conflict' })
    expect(alert()).toContain(t.editor.save.conflicted)
  })

  it('is the save after “Save version”', async () => {
    await listen()
    await to({ state: 'committing' })
    await to({ state: 'saved' })
    expect(status()).not.toBe('')
  })
})

// The indicator, to be shown again with other props.
async function live(snapshot: SaveSnapshot) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  const onRetry = vi.fn()
  const to = (snapshot: SaveSnapshot, retrying = false) =>
    act(async () =>
      root!.render(
        <>
          <SaveNews snapshot={snapshot} draftSafe={false} kept savedAt={at} retrying={retrying} />
          <SaveIndicator
            snapshot={snapshot}
            draftSafe={false}
            kept
            savedAt={at}
            retrying={retrying}
            onRetry={onRetry}
            onOpenConflict={noop}
          />
        </>,
      ),
    )
  await to(snapshot)
  return { to, onRetry, icon: host.querySelector<HTMLButtonElement>('button[data-slot="save-state"]')! }
}
const heard = (role: 'alert' | 'status') => host!.querySelector(`[role="${role}"]`)!.textContent

describe('a retry that is running', () => {
  it('says so, with a button that stays and does nothing', async () => {
    const w = await live(broken)
    await tap(w.icon)
    await opened()
    await w.to(broken, true)
    expect(popover()!.textContent).toContain(t.editor.save.retrying)
    expect(action()!.getAttribute('aria-disabled')).toBe('true')
    expect(action()!.disabled).toBe(false)
    await click(action()!)
    expect(w.onRetry).not.toHaveBeenCalled()
    expect(heard('status')).toBe(t.editor.save.retrying)
  })

  it('keeps the button that was pressed, with the focus on it', async () => {
    const w = await live(broken)
    await tap(w.icon)
    await opened()
    const button = action()!
    await act(async () => button.focus())
    await w.to(broken, true)
    await w.to({ ...broken })
    expect(action()).toBe(button)
    expect(document.activeElement).toBe(button)
    // As wide as the longest of its words, whichever it shows.
    const words = [...button.querySelectorAll('[data-words]')].map((el) => el.getAttribute('data-words'))
    expect(words).toEqual(expect.arrayContaining([t.editor.save.retrying, t.editor.save.retryNow, t.editor.save.retry]))
  })

  it('says its failure again, though it is the same one', async () => {
    const w = await live({ state: 'saved' })
    await w.to(broken)
    const first = heard('alert')
    expect(first).not.toBe('')
    await w.to(broken, true)
    expect(heard('alert')).toBe('')
    await w.to({ ...broken })
    expect(heard('alert')).toBe(first)
  })

  it('leaves the focus in the popover when it works and the button goes', async () => {
    const w = await live(broken)
    await tap(w.icon)
    await opened()
    await act(async () => action()!.focus())
    await w.to({ state: 'drafted' })
    expect(popover()!.querySelector('button')).toBeNull()
    expect(popover()!.contains(document.activeElement)).toBe(true)
  })
})

describe('the name of a saved page’s button', () => {
  it('has no time, which would go stale; the sentence has it', async () => {
    const w = await live({ state: 'saved' })
    expect(w.icon.getAttribute('aria-label')).toBe(t.fmt.labeled(t.editor.save.label, t.editor.save.upToDateName))
    expect(w.icon.getAttribute('title')).toBe(t.editor.save.upToDateName)
    await tap(w.icon)
    await opened()
    expect(popover()!.textContent).not.toBe(t.editor.save.upToDateName)
  })
})

describe('a failure that is tried again by itself', () => {
  const again = (code: 'internal' | 'network', a: SaveSnapshot['again']): SaveSnapshot => ({
    ...failed(new ApiError(code === 'network' ? 0 : 500, code, 'x')),
    again: a,
  })

  it('offers to try now', async () => {
    const w = await live(again('internal', 'later'))
    await tap(w.icon)
    await opened()
    expect(popover()!.textContent).toContain(t.editor.save.waiting)
    expect(action()!.textContent).toBe(t.editor.save.retryNow)
    await click(action())
    expect(w.onRetry).toHaveBeenCalledTimes(1)
  })

  it('is heard once, whatever the server answers meanwhile, and again when it is saved', async () => {
    const w = await live({ state: 'saved' })
    await w.to(again('internal', 'later'))
    expect(heard('alert')).toBe(t.editor.save.waiting)
    const node = host!.querySelector('[role="alert"]')!.firstChild
    await w.to(again('network', 'later'))
    expect(host!.querySelector('[role="alert"]')!.firstChild).toBe(node)
    await w.to(again('network', 'offline'))
    expect(heard('alert')).toBe(t.editor.save.noNetwork)
    await w.to({ state: 'drafted' })
    expect(heard('alert')).toBe('')
    expect(heard('status')).not.toBe('')
  })
})

describe('others’ changes merged into the text', () => {
  async function withMerge() {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    const onReading = vi.fn()
    const to = (snapshot: SaveSnapshot, nth = 1) =>
      act(async () => {
        const state = { snapshot, draftSafe: true, kept: true, savedAt: at, merge: { nth, who } }
        root!.render(
          <>
            <SaveNews {...state} />
            <SaveIndicator {...state} onRetry={noop} onOpenConflict={noop} onReading={onReading} />
          </>,
        )
      })
    const who = () => Promise.resolve(NOBODY)
    const icon = () => host!.querySelector<HTMLButtonElement>('[data-slot="save-state"]')!
    await to({ state: 'saved' })
    return { to, onReading, icon, said: () => host!.querySelector('[data-slot="merge-news"]')!.firstChild }
  }

  it('are heard once, also with a failure in between that is seen first', async () => {
    const w = await withMerge()
    const node = w.said()
    expect(node?.textContent).toBe(t.editor.save.merged)
    expect(w.icon().dataset.icon).toBe('merged')
    await w.to(broken)
    expect(w.icon().dataset.icon).not.toBe('merged')
    await w.to({ state: 'saved' })
    expect(w.icon().dataset.icon).toBe('merged')
    expect(w.said()).toBe(node)
  })

  it('are heard again when there are more', async () => {
    const w = await withMerge()
    const node = w.said()
    await w.to({ state: 'saved' }, 2)
    expect(w.said()).not.toBe(node)
    expect(w.said()?.textContent).toBe(t.editor.save.merged)
  })

  it('are read when they were shown', async () => {
    const w = await withMerge()
    await tap(w.icon())
    await opened()
    expect(w.onReading).toHaveBeenLastCalledWith(true, 1)
    await tap(w.icon())
    await vi.waitFor(() => expect(w.onReading).toHaveBeenLastCalledWith(false, 1))
  })

  it('are not read while a failure is what is shown', async () => {
    const w = await withMerge()
    await w.to(broken)
    await tap(w.icon())
    await opened()
    expect(popover()!.textContent).not.toContain(t.editor.save.mergedText)
    await tap(w.icon())
    await vi.waitFor(() => expect(popover()).toBeNull())
    expect(w.onReading).not.toHaveBeenCalled()
  })

  it('that come under a failure while the first are open are not read with them', async () => {
    const w = await withMerge()
    await tap(w.icon())
    await opened()
    await w.to(broken, 2)
    await tap(w.icon())
    await vi.waitFor(() => expect(w.onReading).toHaveBeenLastCalledWith(false, 1))
  })
})
