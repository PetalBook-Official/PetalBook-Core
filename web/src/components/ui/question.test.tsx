// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RouterProvider, useNavigate } from 'react-router'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { LeaveQuestion } from '@/components/layout/LeaveQuestion'
import { useQuestion } from '@/components/ui/question'
import { didNotLeave, mayLeave } from '@/lib/leaving'
import { createOrgRouter } from '@/lib/orgAddress'
import { t } from '@/i18n'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { click, installDomShims, press, settle } from '@/testing/harness'
import { answer, answerButton, asked, question } from '@/testing/question'

// The question before something is lost, over jsdom's own history with the app's router on it: what happens between the
// question and its answer.

const FORM = { title: 'Discard the form?', text: 'It has not been saved.' }
const PAGE = { title: 'Leave the page?', text: 'Its changes are lost.', discard: 'Leave', keep: 'Stay' }
const OTHER = { title: 'Discard the other?', text: 'It has not been saved.' }

let root: Root | undefined
let host: HTMLElement
let shell: FakeShell | undefined
let width = 390
let go: ReturnType<typeof useNavigate>
// What the page would lose, and how to set it from outside, as an upload that ends does.
let setLoss: (on: boolean) => void
let setEntered: (on: boolean) => void
let dropForm: () => void
let askOther: () => Promise<boolean>
const agreed = { current: false }
const closed = vi.fn()
const left = vi.fn()
// How often the page was asked what it would lose.
const looked = vi.fn()

function Form({ onClose }: { onClose: () => void }) {
  const [entered, set] = useState(true)
  const { ask, question } = useQuestion(entered)
  useEffect(() => void (setEntered = set), [])
  const close = async () => {
    if (entered && !(await ask(FORM))) return
    closed()
    onClose()
  }
  return (
    <Dialog open asks onOpenChange={(o) => !o && void close()}>
      {question}
      <DialogContent>
        <DialogTitle>form</DialogTitle>
        <input data-testid="field" defaultValue="typed" />
        <button onClick={() => void close()}>cancel</button>
      </DialogContent>
    </Dialog>
  )
}
function Page() {
  const [form, setForm] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [loss, set] = useState(false)
  const lost = useRef(false)
  const navigate = useNavigate()
  const other = useQuestion()
  useEffect(() => {
    lost.current = loss
  }, [loss])
  useEffect(() => {
    go = navigate
    setLoss = set
    dropForm = () => setForm(false)
    askOther = () => other.ask(OTHER)
  }, [navigate, other])
  return (
    <main data-page="a">
      <button onClick={() => setForm(true)}>open form</button>
      <button onClick={() => setSheet(true)}>open sheet</button>
      {form && <Form onClose={() => setForm(false)} />}
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent>
          <SheetTitle>sheet</SheetTitle>
          <button onClick={() => void navigate('/b')}>to b</button>
        </SheetContent>
      </Sheet>
      {other.question}
      <LeaveQuestion
        asks={loss}
        lost={() => {
          looked()
          return lost.current ? PAGE : null
        }}
        leaves={(from, to) => from.pathname !== to.pathname && to.pathname !== '/over'}
        agreed={agreed}
        onLeave={left}
      />
    </main>
  )
}

const still = () =>
  act(async () => {
    for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 5))
  })
const back = async () => {
  window.history.back()
  await still()
}
const page = () => document.querySelector('[data-page]')?.getAttribute('data-page')
const field = () => document.querySelector<HTMLInputElement>('[data-testid="field"]')
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)!

beforeAll(installDomShims)
beforeEach(() => {
  width = 390
  agreed.current = false
  closed.mockClear()
  left.mockClear()
  looked.mockClear()
  vi.stubGlobal('matchMedia', (q: string) => ({
    get matches() {
      const max = /max-width: (\d+)px/.exec(q)
      return !!max && width <= Number(max[1])
    },
    addEventListener() {},
    removeEventListener() {},
  }))
})
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  await still()
  expect(document.querySelector('[data-question]')).toBeNull()
  shell?.remove()
  shell = root = undefined
  host.remove()
  vi.unstubAllGlobals()
})

async function start(loss = false) {
  window.history.pushState(null, '', '/z')
  const router = createOrgRouter([
    { path: '/z', element: <main data-page="z" /> },
    { path: '/a', element: <Page /> },
    { path: '/over', element: <Page /> },
    { path: '/b', element: <main data-page="b" /> },
    { path: '/c', element: <main data-page="c" /> },
  ])
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<RouterProvider router={router} />))
  await act(async () => void router.navigate('/a'))
  await settle(() => page() === 'a', 'the page')
  if (loss) await act(async () => setLoss(true))
  await still()
}
async function openForm() {
  await act(async () => button('open form').focus())
  await click(button('open form'))
  await settle(() => field() !== null, 'the form')
  await still()
  await act(async () => field()!.focus())
}

describe('a dialog that asks before it closes', () => {
  it.each([390, 1280])('keeps all as it was after a no, and closes after a yes, at %i px', async (w) => {
    width = w
    await start()
    await openForm()
    await press(field()!, 'Escape')
    await asked(FORM)
    // Said by the buttons, the one that keeps first in focus.
    expect([answerButton('keep').textContent, answerButton('discard').textContent]).toEqual([
      t.question.keep,
      t.question.discard,
    ])
    await settle(() => document.activeElement === answerButton('keep'), 'the focus on what keeps')
    await answer(FORM, 'keep')
    expect(closed).not.toHaveBeenCalled()
    expect(field()!.value).toBe('typed')
    await settle(() => document.activeElement === field(), 'the focus where it was')
    await still()
    await click(button('cancel'))
    await answer(FORM, 'discard')
    expect(closed).toHaveBeenCalledTimes(1)
    await settle(() => field() === null, 'the form to go')
    await settle(() => document.activeElement === button('open form'), 'the focus on what opened the form')
    await still()
    // Nothing is left behind of the lock on the page, nor a step in the history.
    expect(document.documentElement.style.overflow + document.body.style.overflow).not.toContain('hidden')
    expect((window.history.state as { layer?: number }).layer ?? 0).toBe(0)
  })

  it('Escape answers no to the question alone; the key that asked, still down, does not', async () => {
    await start()
    await openForm()
    await press(field()!, 'Escape')
    await asked(FORM)
    await press(document.activeElement!, 'Escape', { repeat: true })
    expect(question()).not.toBeNull()
    await press(document.activeElement!, 'Escape')
    await settle(() => document.querySelector('[data-question]') === null, 'the question to go')
    await still()
    expect(question()).toBeNull()
    expect(field()).not.toBeNull()
  })

  it('back asks, back again is a no, and asks nothing by itself', async () => {
    await start()
    await openForm()
    await back()
    await asked(FORM)
    await back()
    expect(question()).toBeNull()
    expect(field()).not.toBeNull()
    expect(page()).toBe('a')
    await back()
    await answer(FORM, 'discard')
    await still()
    expect(field()).toBeNull()
    expect(page()).toBe('a')
  })

  it('a back that jumps over the steps of the question and of the form answers no, and asks nothing again', async () => {
    await start()
    await openForm()
    await back()
    await asked(FORM)
    window.history.go(-2)
    await still()
    expect(question()).toBeNull()
    expect(field()).not.toBeNull()
  })

  it('an app that goes back itself closes the question first', async () => {
    shell = installFakeShell({ platform: 'ios', calls: ['nav.layers', 'nav.back.state'], events: ['nav.back'] })
    await start()
    await openForm()
    const nav = async () => {
      await act(async () => shell!.emit('nav.back', {}))
      await still()
    }
    await nav()
    await asked(FORM)
    await nav()
    expect(question()).toBeNull()
    expect(field()).not.toBeNull()
    await nav()
    await answer(FORM, 'discard')
    expect(field()).toBeNull()
  })

  it('asked twice shows one question, and nothing after its answer', async () => {
    await start()
    await openForm()
    await act(async () => {
      button('cancel').click()
      button('cancel').click()
    })
    await answer(FORM, 'keep')
    await still()
    expect(question()).toBeNull()
  })

  it('takes the question with it, and takes it away once there is nothing to lose', async () => {
    await start()
    await openForm()
    await click(button('cancel'))
    await asked(FORM)
    await act(async () => setEntered(false))
    await settle(() => document.querySelector('[data-question]') === null, 'the question to go')
    expect(field()).not.toBeNull()
    expect(closed).not.toHaveBeenCalled()
    await act(async () => setEntered(true))
    await click(button('cancel'))
    await asked(FORM)
    await act(async () => dropForm())
    await still()
    expect(question()).toBeNull()
    expect(closed).not.toHaveBeenCalled()
  })

  it('a question of another part waits for its turn', async () => {
    await start()
    await openForm()
    await click(button('cancel'))
    await asked(FORM)
    let said: boolean | undefined
    await act(async () => void askOther().then((yes) => (said = yes)))
    await asked(FORM)
    await click(answerButton('discard'))
    await asked(OTHER)
    expect(closed).toHaveBeenCalledTimes(1)
    expect(said).toBeUndefined()
    await answer(OTHER, 'discard')
    expect(said).toBe(true)
  })
})

describe('a page that asks before it is left', () => {
  // It may put something in safety when it is asked.
  it('is asked what it would lose only when it is being left', async () => {
    await start(true)
    await act(async () => setLoss(false))
    await still()
    expect(looked).not.toHaveBeenCalled()
  })

  it('goes on after a yes to where the person was going, and stays after a no', async () => {
    await start(true)
    await act(async () => void go('/b'))
    await answer(PAGE, 'keep')
    await still()
    expect([page(), window.location.pathname]).toEqual(['a', '/a'])
    expect(left).not.toHaveBeenCalled()
    await act(async () => void go('/b'))
    await answer(PAGE, 'discard')
    await settle(() => page() === 'b', 'the other page')
    expect(left).toHaveBeenCalledTimes(1)
    await back()
    expect(page()).toBe('a')
  })

  it.each([390, 1280])('asks on back too, and goes back after a yes, at %i px', async (w) => {
    width = w
    await start(true)
    await back()
    await answer(PAGE, 'keep')
    await still()
    expect([page(), window.location.pathname]).toEqual(['a', '/a'])
    await back()
    await answer(PAGE, 'discard')
    await settle(() => page() === 'z', 'the page before')
    await still()
    expect(window.location.pathname).toBe('/z')
  })

  it('goes on with the last navigation when a second one comes while it asks', async () => {
    await start(true)
    await act(async () => void go('/b'))
    await asked(PAGE)
    await act(async () => void go('/c'))
    await still()
    await answer(PAGE, 'discard')
    await settle(() => page() === 'c', 'the last one')
    await still()
    expect(question()).toBeNull()
  })

  it('a back with a mouse while it asks is one more navigation, not one more question', async () => {
    width = 1280
    await start(true)
    await act(async () => void go('/b'))
    await asked(PAGE)
    await back()
    await asked(PAGE)
    await answer(PAGE, 'keep')
    await still()
    expect([page(), window.location.pathname]).toEqual(['a', '/a'])
  })

  it('asks over an open sheet, which is still there after a no, and one back is one answer', async () => {
    await start(true)
    await click(button('open sheet'))
    await still()
    await click(button('to b'))
    await asked(PAGE)
    await back()
    expect(question()).toBeNull()
    expect(button('to b')).toBeDefined()
    expect(page()).toBe('a')
    await click(button('to b'))
    await asked(PAGE)
    await press(document.activeElement!, 'Escape')
    await still()
    expect(question()).toBeNull()
    expect(button('to b')).toBeDefined()
    await click(button('to b'))
    await answer(PAGE, 'discard')
    await settle(() => page() === 'b', 'the other page')
  })

  it('stays, with the question gone, when what would be lost is done meanwhile', async () => {
    await start(true)
    await act(async () => void go('/b'))
    await asked(PAGE)
    await act(async () => setLoss(false))
    await settle(() => document.querySelector('[data-question]') === null, 'the question to go')
    await still()
    expect(page()).toBe('a')
    await act(async () => void go('/b'))
    await settle(() => page() === 'b', 'the other page')
  })

  it('what ends the page without a navigation waits for the answer, and is not begun twice', async () => {
    await start(true)
    const said: boolean[] = []
    await act(async () => void mayLeave().then((yes) => said.push(yes)))
    await asked(PAGE)
    await act(async () => void mayLeave().then((yes) => said.push(yes)))
    expect(said).toEqual([false])
    await answer(PAGE, 'discard')
    expect(said).toEqual([false, true])
    expect(agreed.current).toBe(true)
    didNotLeave()
    expect(agreed.current).toBe(false)
    await act(async () => void mayLeave().then((yes) => said.push(yes)))
    await answer(PAGE, 'keep')
    expect(said).toEqual([false, true, false])
  })

  // The browser's own question at the end of the page would ask what the app has just found not to need asking.
  it('with nothing to lose counts as agreed, until that is taken back', async () => {
    await start()
    let said: boolean | undefined
    await act(async () => void mayLeave().then((yes) => (said = yes)))
    expect([said, agreed.current]).toEqual([true, true])
    expect(question()).toBeNull()
    didNotLeave()
    expect(agreed.current).toBe(false)
  })

  it('is taken back by what asked it, which may ask again at once', async () => {
    await start(true)
    const said: string[] = []
    const first = new AbortController()
    await act(async () => void mayLeave(first.signal).then((yes) => said.push(`first ${yes}`)))
    await asked(PAGE)
    await act(async () => {
      first.abort()
      void mayLeave().then((yes) => said.push(`second ${yes}`))
    })
    expect(said).toEqual(['first false'])
    await answer(PAGE, 'discard')
    expect(said).toEqual(['first false', 'second true'])
    expect(agreed.current).toBe(true)
  })

  it('stays when what is taken back is not what it was asked for', async () => {
    await start(true)
    await act(async () => void go('/b'))
    await asked(PAGE)
    const other = new AbortController()
    await act(async () => void mayLeave(other.signal))
    await act(async () => other.abort())
    await answer(PAGE, 'discard')
    await settle(() => page() === 'b', 'the other page')
  })

  it('answers no when the page is taken away while it asks', async () => {
    await start(true)
    let said: boolean | undefined
    await act(async () => void mayLeave().then((yes) => (said = yes)))
    await asked(PAGE)
    await act(async () => root!.render(null))
    await still()
    expect(said).toBe(false)
    expect(question()).toBeNull()
  })
})
