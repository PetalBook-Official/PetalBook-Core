// @vitest-environment jsdom
import { ours } from '@/testing/ours'
import { afterEach, expect, it, vi } from 'vitest'
import { act, createRef, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useSourceView } from './useSourceView'
import type { SourceHandle } from './SourceEditor'
import { LiveDraft } from '@/editor/liveDraft'
import { fieldsOf, type SaveController } from '@/editor/saveController'
import type { Page } from '@/api/types'
import { markSignedIn, spaceApi } from '@/api/client'
import { dismissRescued, rescuedTexts } from '@/lib/rescuedText'

// Whether the header is part of the text is known to everything that reads the text in the same commit that changes
// it, children's effects included (the source view reads its first text when it is made, before its parent's effects).

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
})

const page = { id: 'P', rev: 'r1', meta: { id: 'P', title: 'T' }, body: 'body\n' } as unknown as Page
const controller = { page, shownBody: page.body, markDirty() {} } as unknown as SaveController
const live = new LiveDraft(fieldsOf(page.meta), () => '')

function Reader({ read, seen }: { read: () => string; seen: string[] }) {
  useEffect(() => {
    seen.push(read())
  })
  return null
}

function Host({ withHeader, seen }: { withHeader: boolean; seen: string[] }) {
  const sv = useSourceView({
    id: 'P',
    mode: 'source',
    live,
    controller,
    editor: null,
    setFields: () => {},
    richScroller: createRef<HTMLElement>(),
    source: createRef<SourceHandle>(),
    draftRef: 'test/P',
    withHeader,
  })
  return <Reader read={sv.currentText} seen={seen} />
}

it('reads the header into the text in the very commit that asks for it', async () => {
  const seen: string[] = []
  const el = document.createElement('div')
  root = createRoot(el)
  await act(async () => root!.render(<Host withHeader={false} seen={seen} />))
  expect(seen.at(-1)).toBe('body\n')
  await act(async () => root!.render(<Host withHeader seen={seen} />))
  expect(seen.at(-1)).toMatch(/^---\n[\s\S]*title: T[\s\S]*---\nbody\n$/)
  await act(async () => root!.render(<Host withHeader={false} seen={seen} />))
  expect(seen.at(-1)).toBe('body\n')
})

// The session ends while the header of the source text does not read, and the browser cannot keep the text: the text
// is kept in memory (lib/rescuedText), for the sign-in page that replaces the editor.
function Capture({ svRef }: { svRef: { current: ReturnType<typeof useSourceView> | null } }) {
  const sv = useSourceView({
    id: 'P',
    mode: 'source',
    live,
    controller,
    editor: null,
    setFields: () => {},
    richScroller: createRef<HTMLElement>(),
    source: createRef<SourceHandle>(),
    draftRef: 'test/rescue',
    withHeader: true,
  })
  useEffect(() => {
    svRef.current = sv
  })
  return null
}
async function sessionEnds() {
  vi.stubGlobal('fetch', async () =>
    ours(JSON.stringify({ error: { code: 'unauthenticated', message: 'signed out' } }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    }),
  )
  await spaceApi('default')
    .tags()
    .catch(() => undefined)
}

for (const blocked of [true, false]) {
  it(`session ends with unreadable source text: ${blocked ? 'kept in memory when the browser cannot store it' : 'left to the browser when it can'}`, async () => {
    markSignedIn()
    window.localStorage.clear()
    const real = Storage.prototype.setItem
    if (blocked)
      Storage.prototype.setItem = () => {
        throw new DOMException('blocked', 'SecurityError')
      }
    try {
      const svRef: { current: ReturnType<typeof useSourceView> | null } = { current: null }
      root = createRoot(document.createElement('div'))
      await act(async () => root!.render(<Capture svRef={svRef} />))
      await act(async () => svRef.current!.onSourceChange('no header here\nthe body I typed'))
      await act(async () => sessionEnds())
      const kept = rescuedTexts().filter((x) => x.ref === 'test/rescue')
      if (blocked) expect(kept.map((x) => x.text)).toEqual(['no header here\nthe body I typed'])
      else expect(kept).toEqual([])
    } finally {
      Storage.prototype.setItem = real
      rescuedTexts().forEach(dismissRescued)
      markSignedIn()
      vi.unstubAllGlobals()
    }
  })
}
