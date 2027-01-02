// Who made what between two versions of a page, for the comparison to be colored by editor (src/diff/attribute.ts).
// The versions in between are read one at a time with a little concurrency, from the cache the panel's other reads
// share, and each is parsed once for as long as the panel is open. Everything stops when the selection changes.

import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { spaceApi } from '@/api/client'
import { keys } from '@/api/hooks'
import type { HistoryItem } from '@/api/types'
import { markdownToDoc } from '@/markdown'
import { forReading } from '@/markdown/kept'
import type { VersionContent } from '@/diff'
import type { Node } from '@/diff/doc'
import { attributeRange, MAX_RANGE, type RangeResult, type RangeStep } from '@/diff/range'

export type AttributionState =
  // Nothing to say: one editor, or not a comparison across versions.
  | { status: 'off' }
  | { status: 'loading' }
  | { status: 'tooMany' }
  | { status: 'failed' }
  | { status: 'ready'; result: RangeResult }

// The key under which the pseudo-version "current content" is told apart from a commit.
export const CURRENT_EDITOR = '\u0000current'
// And the one of everybody without an account, whom no member's name may be taken for.
export const GUEST_EDITOR = '\u0000guest'
const editorOf = (v: HistoryItem) => (v.via === 'link' ? GUEST_EDITOR : v.author)

const EMPTY: Node = { type: 'doc', content: [{ type: 'paragraph' }] }

export interface AttributionInput {
  space: string
  pageId: string
  // The version compared from: its commit (null: before the first version) and content; undefined while it loads.
  base: { commit: string | null; content: VersionContent | null } | undefined
  // The versions after it up to the one compared with, oldest first.
  versions: HistoryItem[]
  // The content compared with when that is not a version (the page as it is now): one more step.
  current: VersionContent | null
}

// The versions that can have changed the content, and whether more than one person made them.
export function stepsOf(versions: HistoryItem[]): { steps: HistoryItem[]; several: boolean } {
  // A move changes the path alone.
  const steps = versions.filter((v) => v.change !== 'move')
  return { steps, several: new Set(steps.map(editorOf)).size > 1 }
}

export function useEditorAttribution(a: AttributionInput): AttributionState {
  const qc = useQueryClient()
  const docs = useRef(new Map<string, Node>())
  const { steps, several } = stepsOf(a.versions)
  const key = a.base ? `${a.base.commit ?? ''}|${steps.map((s) => s.commit).join(',')}|${a.current ? 'c' : ''}` : ''
  const run = several && !!a.base && steps.length <= MAX_RANGE
  const [done, setDone] = useState<{ key: string; state: AttributionState } | null>(null)

  // What the effect needs, read when it starts and not as a dependency: the key says whether it changed.
  const latest = useRef(a)
  useEffect(() => {
    latest.current = a
  })

  useEffect(() => {
    if (!run) return
    const { space, pageId, base, current } = latest.current
    if (!base) return
    const ctl = new AbortController()
    const cache = docs.current
    const parse = (id: string, content: VersionContent | null): Node => {
      let d = cache.get(id)
      if (!d) {
        d = content ? forReading(markdownToDoc(content.body)) : EMPTY
        cache.set(id, d)
      }
      return d
    }
    const load =
      (item: HistoryItem) =>
      async (signal: AbortSignal): Promise<Node> => {
        const hit = cache.get(item.commit)
        if (hit) return hit
        if (item.change === 'delete') return parse(item.commit, null)
        const k = keys.version(space, pageId, item.commit)
        let v = qc.getQueryData<{ meta: VersionContent['meta']; body: string }>(k)
        if (!v) {
          const got = await spaceApi(space).version(pageId, item.commit, signal)
          qc.setQueryData(k, got)
          v = got
        }
        return parse(item.commit, { meta: v.meta, body: v.body })
      }
    const list: RangeStep[] = stepsOf(latest.current.versions).steps.map((item) => ({
      editor: editorOf(item),
      at: item.time,
      load: load(item),
    }))
    if (current)
      list.push({
        editor: CURRENT_EDITOR,
        at: new Date().toISOString(),
        load: async () => parse('\u0000current', current),
      })
    const start = parse(base.commit ?? '\u0000none', base.content)
    attributeRange(start, list, ctl.signal).then(
      (result) => {
        if (!ctl.signal.aborted) setDone({ key, state: result ? { status: 'ready', result } : { status: 'failed' } })
      },
      (e: unknown) => {
        if (ctl.signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) return
        setDone({ key, state: { status: 'failed' } })
      },
    )
    return () => ctl.abort()
    // `key` stands for everything read from the input.
  }, [run, key, qc])

  if (!several || !a.base) return { status: 'off' }
  if (steps.length > MAX_RANGE) return { status: 'tooMany' }
  return done && done.key === key ? done.state : { status: 'loading' }
}
