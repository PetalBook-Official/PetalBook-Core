// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { toast } from 'sonner'
import { adoptCurrentPersonId, setShownWhileUnknown } from './currentPerson'
import { useOwnToast } from './ownToast'

let root: Root | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  adoptCurrentPersonId(null)
  setShownWhileUnknown(() => null)
  vi.restoreAllMocks()
})

async function made() {
  let own!: ReturnType<typeof useOwnToast>
  function Part() {
    const t = useOwnToast()
    own = t
    return null
  }
  root = createRoot(document.createElement('div'))
  await act(async () => root!.render(<Part />))
  return own
}

describe('a notice about what was sent', () => {
  it('is that of the person the page shows while nobody is known here, and not told to the next', async () => {
    const said = vi.spyOn(toast, 'success')
    setShownWhileUnknown(() => 'ann')
    const own = await made()
    own.success('saved')
    expect(said).toHaveBeenCalledTimes(1)
    adoptCurrentPersonId('bob')
    own.success('saved')
    expect(said).toHaveBeenCalledTimes(1)
  })

  it('is not told on a page that shows another, though nobody is known to be signed in', async () => {
    const said = vi.spyOn(toast, 'error')
    adoptCurrentPersonId('ann')
    const own = await made()
    adoptCurrentPersonId(null)
    setShownWhileUnknown(() => 'bob')
    own.error('not saved')
    expect(said).not.toHaveBeenCalled()
  })
})
