// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { connection } from '@/api/exchange'
import { announce, clearDraft, draftRef, saveDraft, sharedDraftId, type DraftContent } from '@/editor/draftStore'
import { judge, unsentAfter, unsentToSend, textWaits, watchUnsent } from '@/editor/unsentTexts'
import { installDomShims } from '@/testing/harness'
import { UnsentMark } from './UnsentMark'

beforeAll(installDomShims)

const REF = draftRef('me', 's', 'p')
const text = (token: string, savedAt = Date.now()): DraftContent => ({
  baseRev: 'r',
  fields: { title: 'T', subtitle: '', source: [], tags: [] },
  bodyText: 'x\n',
  savedAt,
  token,
})
let root: Root
let host: HTMLElement
let stop: () => void
const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const mark = () => host.querySelector('[data-slot=unsent-mark]')
const kind = () => mark()?.getAttribute('data-kind')

beforeEach(async () => {
  vi.useFakeTimers()
  localStorage.clear()
  unsentAfter.ms = 10_000
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () => root.render(<UnsentMark space="s" page="p" />))
  stop = watchUnsent('me')
})
afterEach(async () => {
  stop()
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('the mark of a page with unsent text', () => {
  it('says nothing of a text on its way, and shows one that stays, until it is sent', async () => {
    await act(async () => saveDraft(REF, text('a')))
    await later(5_000)
    expect(mark()).toBeNull()
    // Typed on without a store: counted from the first of it.
    await act(async () => saveDraft(REF, text('b')))
    await later(5_100)
    expect(kind()).toBe('waiting')
    expect(mark()!.getAttribute('role')).toBe('img')
    expect(mark()!.getAttribute('aria-label')).toBe(mark()!.getAttribute('title'))
    await act(async () => clearDraft(REF))
    // It fades out, then it is gone.
    expect(mark()!.className).toContain('opacity-0')
    await later(200)
    expect(mark()).toBeNull()
  })

  it('does not come up while an editor goes on saving', async () => {
    for (let i = 0; i < 20; i++) {
      await act(async () => {
        saveDraft(REF, text(`t${i}`))
        announce(REF, 'r', `v${i}`)
      })
      await later(2_000)
      expect(mark()).toBeNull()
    }
  })

  it('is there at once while the server cannot be reached', async () => {
    vi.spyOn(connection, 'state').mockReturnValue('away')
    await act(async () => saveDraft(REF, text('a')))
    expect(kind()).toBe('waiting')
    expect(textWaits()).toBe(true)
  })

  it('asks for the person when it does not go by itself, until the text is another', async () => {
    await act(async () => saveDraft(REF, text('a')))
    await later(10_100)
    await act(async () => judge(REF, 'a', 'attention'))
    expect(kind()).toBe('attention')
    expect(unsentToSend()).toEqual([])
    expect(textWaits()).toBe(false)
    await act(async () => saveDraft(REF, text('b')))
    expect(kind()).toBe('waiting')
    expect(unsentToSend()).toEqual([REF])
  })

  it('counts a text put aside, which is never sent, and one that another window wrote', async () => {
    const aside = `${REF}/aside`
    await act(async () => saveDraft(aside, text('a', 0)))
    const raw = localStorage.getItem(`pb.draft.${aside}`)!
    await later(10_100)
    expect(kind()).toBe('attention')
    expect(unsentToSend()).toEqual([])
    const tell = (key: string, newValue: string | null) =>
      act(
        async () =>
          void window.dispatchEvent(new StorageEvent('storage', { key, newValue, storageArea: localStorage })),
      )
    await tell(`pb.draft.${aside}`, null)
    await later(200)
    expect(mark()).toBeNull()
    await tell(`pb.draft.${REF}`, raw.replace('/aside', ''))
    await later(10_100)
    expect(kind()).toBe('waiting')
  })

  it('shows nothing of another person, and nothing once nobody is signed in', async () => {
    await act(async () => saveDraft(draftRef('other', 's', 'p'), text('a', 0)))
    await later(20_000)
    expect(mark()).toBeNull()
    await act(async () => saveDraft(REF, text('a')))
    await later(10_100)
    expect(kind()).toBe('waiting')
    await act(async () => stop())
    await later(200)
    expect(mark()).toBeNull()
    expect(unsentToSend()).toEqual([])
  })

  it('never offers the text of a page shared on its own to the sender', async () => {
    await act(async () => saveDraft(draftRef('me', 's', sharedDraftId('p')), text('a')))
    await later(10_100)
    expect(unsentToSend()).toEqual([])
  })
})
