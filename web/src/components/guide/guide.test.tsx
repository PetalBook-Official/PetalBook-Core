// @vitest-environment jsdom
import { installFakeShell } from '@/testing/fakeShell'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from 'sonner'
import { tgd } from '@/i18n/guide'
import { click, installDomShims, settle } from '@/testing/harness'
import { Guide, GuideSwitch, type GuideStepDef } from './Guide'

// The shared setup guide: numbered steps, the current one open, back and next, values to copy, links that open in a
// new tab, a final test, and the way out to the plain form.

beforeAll(installDomShims)
let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  document.body.innerHTML = ''
})
const written: string[] = []
beforeEach(() => {
  written.length = 0
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: (s: string) => (written.push(s), Promise.resolve()) },
  })
})

function show(node: React.ReactNode) {
  const host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  act(() =>
    root!.render(
      <>
        {node}
        <Toaster />
      </>,
    ),
  )
  return host
}
const buttons = () => [...document.querySelectorAll('button')]
const button = (label: string) => buttons().find((b) => b.textContent?.trim() === label)
const steps: GuideStepDef[] = [
  {
    id: 'one',
    title: 'Make a repository',
    body: 'Open GitHub and make one.',
    links: [{ label: 'New repository', href: 'https://github.com/new' }],
  },
  {
    id: 'two',
    title: 'Paste the address',
    body: 'Paste this where it asks.',
    copy: [{ label: 'Callback URL', value: 'https://pb.example/callback' }],
  },
  { id: 'three', title: 'Finish', body: 'That is all.' },
]
const current = () => document.querySelector('li[aria-current="step"]')

describe('the setup guide', () => {
  it('shows one step open, goes next and back, and says where the person is', async () => {
    show(<Guide title="Set up" steps={steps} />)
    expect(document.body.textContent).toContain(tgd.stepOf(1, 3))
    expect(current()!.textContent).toContain('Open GitHub and make one.')
    expect(document.body.textContent).not.toContain('Paste this where it asks.')
    expect(button(tgd.back)).toBeUndefined()
    await click(button(tgd.next))
    expect(document.body.textContent).toContain(tgd.stepOf(2, 3))
    expect(current()!.textContent).toContain('Paste this where it asks.')
    // The step that is past is a title the person can go back to.
    await click(button('Make a repository'))
    expect(current()!.textContent).toContain('Open GitHub and make one.')
    await click(button(tgd.next))
    await click(button(tgd.next))
    expect(current()!.textContent).toContain('That is all.')
    expect(button(tgd.next)).toBeUndefined()
    await click(button(tgd.back))
    expect(current()!.textContent).toContain('Paste this where it asks.')
  })

  it('opens links in a new tab and copies the values to paste elsewhere', async () => {
    show(<Guide title="Set up" steps={steps} />)
    const a = current()!.querySelector<HTMLAnchorElement>('a[href="https://github.com/new"]')!
    expect(a.target).toBe('_blank')
    expect(a.rel).toContain('noopener')
    expect(a.textContent).toContain(tgd.newTab)
    await click(button(tgd.next))
    expect(current()!.textContent).toContain('https://pb.example/callback')
    await click(document.querySelector('[aria-label="' + tgd.copyOf('Callback URL') + '"]'))
    expect(written).toEqual(['https://pb.example/callback'])
    await settle(() => document.body.textContent!.includes(tgd.copied), 'the toast')
  })

  it('holds the next step back until this one is done', async () => {
    const gated: GuideStepDef[] = [{ ...steps[0], ready: false, hint: 'Fill it in first.' }, steps[1]]
    show(<Guide title="Set up" steps={gated} />)
    expect(button(tgd.next)!.disabled).toBe(true)
    expect(current()!.textContent).toContain('Fill it in first.')
  })

  it('ends with a test of the connection, and says what came of it', async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, message: 'No such repository.' })
      .mockResolvedValueOnce({ ok: true })
    show(<Guide title="Set up" steps={[{ ...steps[2], test: { run } }]} />)
    await click(button(tgd.test))
    await settle(() => document.body.textContent!.includes('No such repository.'), 'the failure')
    expect(document.querySelector('[role="alert"]')!.textContent).toContain(tgd.testFailed)
    await click(button(tgd.test))
    await settle(() => document.body.textContent!.includes(tgd.testOk), 'the success')
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('finishes with the action of the last step', async () => {
    const finish = vi.fn()
    show(<Guide title="Set up" steps={[steps[2]]} finish={{ label: 'Save', onClick: finish }} />)
    await click(button('Save'))
    expect(finish).toHaveBeenCalledOnce()
  })
})

describe('the way out to the plain form', () => {
  it('starts on the guide, goes to the form and back', async () => {
    show(<GuideSwitch initial="guide" guide={<Guide title="Set up" steps={steps} />} form={<p>the form</p>} />)
    expect(document.body.textContent).not.toContain('the form')
    await click(button(tgd.advanced))
    expect(document.body.textContent).toContain('the form')
    expect(document.querySelector('li[aria-current="step"]')).toBeNull()
    await click(button(tgd.useGuide))
    expect(document.querySelector('li[aria-current="step"]')).not.toBeNull()
  })

  it('can start on the form for what is set up already', () => {
    show(<GuideSwitch initial="form" guide={<Guide title="Set up" steps={steps} />} form={<p>the form</p>} />)
    expect(document.body.textContent).toContain('the form')
  })
})

describe('the links of the guide in an app', () => {
  const linked = (href: string) => document.querySelector(`a[href="${href}"]`)!.textContent

  it('says that an address elsewhere opens outside the app, and nothing of one of its own', async () => {
    const own: GuideStepDef = { ...steps[0]!, links: [...steps[0]!.links!, { label: 'Settings', href: '/settings' }] }
    for (const platform of ['desktop', 'ios'] as const) {
      const shell = installFakeShell({ platform })
      try {
        document.body.innerHTML = ''
        show(<Guide title="Set up" steps={[own]} />)
        expect(linked('https://github.com/new')).toBe(`New repository${tgd.newTabInApp}`)
        expect(linked('/settings')).toBe('Settings')
      } finally {
        act(() => root!.unmount())
        root = undefined
        shell.remove()
      }
    }
  })
})

describe('the way to the guide and the way to the form', () => {
  it('are a pair: at the end of their row, each with a mark', async () => {
    show(<GuideSwitch initial="guide" guide={<Guide title="Set up" steps={steps} />} form={<p>plain</p>} />)
    expect(button(tgd.advanced)!.querySelector('svg')).not.toBeNull()
    await click(button(tgd.advanced)!)
    const back = button(tgd.useGuide)!
    expect(back.querySelector('svg')).not.toBeNull()
    expect(back.parentElement!.className).toContain('justify-end')
  })
})
