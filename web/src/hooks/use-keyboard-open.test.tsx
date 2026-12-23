import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { useKeyboardOpen } from './use-keyboard-open'
import { installFakeShell } from '@/testing/fakeShell'
import { installDomShims, mount } from '@/testing/harness'

function Probe() {
  return <p>{useKeyboardOpen() ? 'up' : 'away'}</p>
}

describe('whether the keyboard is up, where a shell tells', () => {
  let shell: ReturnType<typeof installFakeShell> | undefined
  let m: Awaited<ReturnType<typeof mount>> | undefined
  const tell = (bottom: number) => act(async () => shell!.emit('keyboard.frame', { bottom, duration: 0 }))
  const said = () => m!.host.querySelector('p')!.textContent

  beforeEach(() => {
    installDomShims()
    shell = undefined
  })
  afterEach(async () => {
    await m?.unmount()
    shell?.remove()
  })

  it('goes by the shell, where the view was never seen without a keyboard at this width', async () => {
    shell = installFakeShell({ platform: 'android', events: ['keyboard.frame'] })
    m = await mount(<Probe />, { fixtures: {} })
    expect(said()).toBe('away')
    await tell(280)
    expect(said()).toBe('up')
    await tell(0)
    expect(said()).toBe('away')
  })

  it('knows a keyboard that was up before it asked, and forgets it when nothing asks any more', async () => {
    shell = installFakeShell({ platform: 'android', events: ['keyboard.frame'] })
    shell.emit('keyboard.frame', { bottom: 280, duration: 0 })
    m = await mount(<Probe />, { fixtures: {} })
    expect(said()).toBe('up')
    await m.unmount()
    shell.remove()
    shell = undefined
    m = await mount(<Probe />, { fixtures: {} })
    expect(said()).toBe('away')
  })

  it('takes a small height for no keyboard, and hears nothing from a shell that does not list the event', async () => {
    shell = installFakeShell({ platform: 'android', events: ['keyboard.frame'] })
    m = await mount(<Probe />, { fixtures: {} })
    await tell(60)
    expect(said()).toBe('away')
    await m.unmount()
    shell.remove()
    shell = installFakeShell({ platform: 'ios', events: [] })
    m = await mount(<Probe />, { fixtures: {} })
    await tell(280)
    expect(said()).toBe('away')
  })
})
