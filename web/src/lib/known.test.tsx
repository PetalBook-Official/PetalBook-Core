// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { ApiError } from '@/api/client'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { Feature, useFeature, useToldFeature } from './features'
import { isKnown, isOn, known, recall, remember, usePresence, useWhileClosed } from './known'
import { nobodyIsIn, signingOut, somebodyIsIn, staysHere } from './leftBehind'

// What depends on a switch, a role or an ability is unknown, on or off; the last answer is used until the next one is in.

const viewing = vi.hoisted(() => ({ id: null as string | null }))
vi.mock('./viewAs', async (real) => ({ ...(await real<object>()), viewAsId: () => viewing.id }))

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  viewing.id = null
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const stored = () => Object.keys(localStorage).filter((k) => k.startsWith('pb.known.'))

describe('the three states', () => {
  it('no answer is neither on nor off', () => {
    expect([known(undefined), known(true), known(false)]).toEqual(['unknown', 'on', 'off'])
    expect((['unknown', 'on', 'off'] as const).map(isOn)).toEqual([false, true, false])
    expect((['unknown', 'on', 'off'] as const).map(isKnown)).toEqual([false, true, true])
  })
})

describe('what is remembered', () => {
  it('is by person and by place', () => {
    remember('ana', 'org1', { a: true, b: false })
    expect(recall('ana', 'org1')).toEqual({ a: true, b: false })
    expect(recall('ana', 'org2')).toEqual({})
    expect(recall('ben', 'org1')).toEqual({})
  })

  it('an answer changes its own question alone, and one that is not there changes nothing', () => {
    remember('ana', 'org1', { a: true, b: false })
    remember('ana', 'org1', { a: false, b: undefined })
    expect(recall('ana', 'org1')).toEqual({ a: false, b: false })
  })

  it('another person’s goes when somebody else’s is written', () => {
    remember('ana', 'org1', { a: true })
    remember('ben', 'org1', { a: true })
    expect(stored()).toEqual(['pb.known.ben'])
  })

  it('goes at a sign-out, and is not written again while one is under way', () => {
    remember('ana', 'org1', { a: true })
    expect(staysHere('pb.known.ana', localStorage.getItem('pb.known.ana'))).toBe(false)
    signingOut('ana')
    nobodyIsIn()
    expect(stored()).toEqual([])
    remember('ana', 'org1', { a: true })
    expect(stored()).toEqual([])
    somebodyIsIn('ana')
  })

  it('a view as another person neither reads nor writes it', () => {
    remember('ana', 'org1', { a: true })
    viewing.id = 'ana'
    expect(recall('ana', 'org1')).toEqual({})
    remember('ana', 'org1', { a: false })
    viewing.id = null
    expect(recall('ana', 'org1')).toEqual({ a: true })
  })

  it('what does not read is nothing, and only switches are taken from it', () => {
    localStorage.setItem('pb.known.ana', '{oh')
    expect(recall('ana', 'org1')).toEqual({})
    localStorage.setItem('pb.known.ana', JSON.stringify({ org1: { a: true, b: 'name' } }))
    expect(recall('ana', 'org1')).toEqual({ a: true })
  })

  it('holds no more than some places: the one written longest ago goes', () => {
    for (let i = 0; i < 70; i++) remember('ana', `org${i}`, { a: true })
    expect(recall('ana', 'org0')).toEqual({})
    expect(recall('ana', 'org69')).toEqual({ a: true })
  })
})

function Probe() {
  const on = useFeature('features.feedback')
  const told = useToldFeature('features.feedback')
  return (
    <p data-testid="probe">
      {on}/{told}
      <Feature name="features.feedback" fallback="|off">
        |shown
      </Feature>
    </p>
  )
}
const probe = () => document.querySelector('[data-testid="probe"]')?.textContent

describe('a feature', () => {
  const open = (off: boolean, delay?: (method: string, url: string) => number | Promise<unknown>) =>
    mount(<Probe />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void (d.features['features.feedback'] = !off) },
      delay,
    })
  const hold = (_: string, url: string) => (url.startsWith('/api/settings') ? Infinity : 0)

  it('is unknown at the first visit, and as it was at the next while the server is asked', async () => {
    m = await open(false, hold)
    await settle(() => m!.requests.some((r) => r.url.startsWith('/api/settings')), 'the question')
    expect(probe()).toBe('unknown/unknown')
    await m.unmount()
    m = await open(false)
    await settle(() => probe() === 'on/on|shown', 'the answer')
    await m.unmount()
    m = await open(false, hold)
    await settle(() => probe() === 'on/unknown|shown', 'what is remembered')
    await m.unmount()
    // The server's new answer wins, and is remembered from then on.
    m = await open(true)
    await settle(() => probe() === 'off/off|off', 'the new answer')
    await m.unmount()
    m = await open(true, hold)
    await settle(() => probe() === 'off/unknown|off', 'what is remembered now')
  })
})

describe('an answer that could not be had', () => {
  function Lost({ error }: { error?: unknown }) {
    return <p data-testid="probe">{usePresence('x', undefined, 'org1', error)}</p>
  }
  it('lost on the way it says nothing; refused, the server decides', async () => {
    const lost = Object.assign(new ApiError(0, 'network', 'x'), { lost: 'read' })
    m = await mount(<Lost error={lost} />, { signIn: true, fixtures: { mode: 'accounts' } })
    await settle(() => probe() === 'unknown', 'nothing')
    await m.unmount()
    m = await mount(<Lost error={new ApiError(403, 'forbidden', 'x')} />, {
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await settle(() => probe() === 'on', 'the server’s to decide')
  })
})

describe('an open menu', () => {
  function Menu() {
    const [open, setOpen] = useState(false)
    const [value, setValue] = useState('a')
    return (
      <>
        <button onClick={() => setOpen(!open)}>open</button>
        <button onClick={() => setValue('b')}>answer</button>
        <p data-testid="probe">{useWhileClosed(open, value)}</p>
      </>
    )
  }
  it('keeps what it offered when it opened', async () => {
    m = await mount(<Menu />, { fixtures: { mode: 'accounts' } })
    const [press, answer] = [...m.host.querySelectorAll('button')]
    await click(press!)
    await click(answer!)
    expect(probe()).toBe('a')
    await click(press!)
    expect(probe()).toBe('b')
  })
})
