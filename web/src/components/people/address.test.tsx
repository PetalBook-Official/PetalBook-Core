// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { installDomShims, mount, type FxMounted } from '@/testing/harness'
import { Address, fitAddress } from './Address'

beforeAll(installDomShims)
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

// Every character is one wide.
const fit = (value: string, width: number) => fitAddress(value, width, (text) => text.length)

describe('an address that is cut', () => {
  it('stays whole where it fits', () => {
    expect(fit('zhang.wei@example.com', 21)).toBe('zhang.wei@example.com')
  })

  it('keeps its domain with the @, and takes all the room left for its start', () => {
    expect(fit('alexandra.konstantinopolous@example.edu', 24)).toBe('alexandra.k…@example.edu')
  })

  it('gives up more of the start before it cuts a domain that fits', () => {
    expect(fit('zhang.wei@example.com', 15)).toBe('zh…@example.com')
  })

  it('cuts the start of the domain only when the domain alone is too long', () => {
    const shown = fit('samantha@department-of-comparative-literature.example.edu', 24)
    expect(shown).toBe('sama…erature.example.edu')
    expect(shown).toHaveLength(24)
  })

  it('reads as the whole address', async () => {
    m = await mount(<Address value="sam@example.org" />, { fixtures: { mode: 'accounts' } })
    expect(m.host.querySelector('[title="sam@example.org"]')!.textContent).toBe('sam@example.org')
  })
})
