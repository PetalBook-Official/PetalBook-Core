// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { tt } from '@/i18n/tenants'
import { click, installDomShims, type } from '@/testing/harness'
import { RuleDialog } from './RuleDialog'

// The rule form of a tenant or a plan: a size that is no size is refused, not replaced by the bytes it had.

beforeAll(installDomShims)
let root: Root | undefined
let host: HTMLElement | undefined
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = host = undefined
})

function draw() {
  const onSubmit = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <QueryClientProvider client={new QueryClient()}>
        <RuleDialog
          setting={{ key: 'files.maxBytes', kind: 'limit' }}
          rule={{ value: 1073741824 }}
          start={null}
          windows={false}
          pending={false}
          error=""
          onSubmit={onSubmit}
          onClose={() => undefined}
        />
      </QueryClientProvider>,
    ),
  )
  return onSubmit
}
const field = () => document.querySelector<HTMLInputElement>('#rule-value')!
const submit = () => click(document.querySelector('button[type="submit"]'))

describe('the size in a rule', () => {
  it('is sent as the bytes of its number and unit', async () => {
    const onSubmit = draw()
    expect(field().value).toBe('1')
    await type(field(), '2')
    await submit()
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ value: 2147483648 }))
  })

  it('is refused, with the words for a value that is none, when the text is no size', async () => {
    for (const bad of ['1,5', 'abc', '-1']) {
      const onSubmit = draw()
      await type(field(), bad)
      expect(field().getAttribute('aria-invalid'), bad).toBe('true')
      await submit()
      expect(onSubmit, bad).not.toHaveBeenCalled()
      expect(document.body.textContent, bad).toContain(tt.rules.invalidValue)
      act(() => root!.unmount())
      host!.remove()
    }
  })

  it('is refused when the maximum of the restriction is no size', async () => {
    const onSubmit = draw()
    const restrict = document.querySelector<HTMLElement>('[data-slot="segmented"] [data-value="restrict"]')!
    await click(restrict)
    const max = [...document.querySelectorAll<HTMLInputElement>('[data-slot="size-input"] input')].find((i) =>
      i.getAttribute('aria-label')!.includes(tt.settings.maxLabel),
    )!
    await type(max, 'abc')
    await submit()
    expect(onSubmit).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain(tt.rules.invalidValue)
  })
})
