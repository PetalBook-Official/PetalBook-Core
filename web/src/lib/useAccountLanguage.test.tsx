// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const adopt = vi.fn()
vi.mock('@/i18n', () => ({ adoptAccountLanguage: (l: string | undefined, who: string) => adopt(l, who) }))

import { useAdoptAccountLanguage } from './useAccountLanguage'

function Probe(p: { loaded: boolean; user: string | null; lang?: string }) {
  useAdoptAccountLanguage(p.loaded, p.user, p.lang)
  return null
}

let root: Root
let host: HTMLElement
const show = (p: Parameters<typeof Probe>[0]) => act(async () => root.render(<Probe {...p} />))

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  adopt.mockClear()
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(() => act(async () => root.unmount()))

describe('adopting the account language', () => {
  it('waits for the session, then takes it on the first load with someone signed in', async () => {
    await show({ loaded: false, user: null })
    expect(adopt).not.toHaveBeenCalled()
    await show({ loaded: true, user: 'u1', lang: 'en-US' })
    expect(adopt).toHaveBeenCalledExactlyOnceWith('en-US', 'u1')
  })

  it('takes it on the way from signed out to signed in', async () => {
    await show({ loaded: true, user: null })
    expect(adopt).not.toHaveBeenCalled()
    await show({ loaded: true, user: 'u1', lang: 'zh-CN' })
    expect(adopt).toHaveBeenCalledExactlyOnceWith('zh-CN', 'u1')
    await show({ loaded: true, user: null })
    await show({ loaded: true, user: 'u2', lang: 'en-US' })
    expect(adopt).toHaveBeenCalledTimes(2)
  })

  it('never moves the page mid-session when the account language changes elsewhere', async () => {
    await show({ loaded: true, user: 'u1', lang: 'en-US' })
    adopt.mockClear()
    await show({ loaded: true, user: 'u1', lang: 'zh-CN' })
    await show({ loaded: true, user: 'u1', lang: 'en-GB' })
    expect(adopt).not.toHaveBeenCalled()
  })
})
