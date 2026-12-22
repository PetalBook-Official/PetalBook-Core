// The drop area's queries and changes (docs/api.md, "Drop area"), and its live stream: what the page reads, and the
// events that tell it another device changed something.

import { useEffect, useState } from 'react'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { API_BASE, api } from './client'
import { connection } from './exchange'
import { keys } from './hooks'
import { again } from '@/lib/connectionWatch'
import type { DropExpiryDays, DropInput, DropList } from './types'

// The list a page at a time, pinned first and then newest first. While the live stream is not there the list asks again
// now and then (`poll`), and always when the person comes back to the tab.
export function useDropList(enabled: boolean, poll: number | false) {
  return useInfiniteQuery({
    queryKey: keys.drop,
    queryFn: ({ pageParam, signal }): Promise<DropList> => api.drop(pageParam || undefined, signal),
    initialPageParam: '',
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 10_000,
    refetchInterval: poll,
    refetchOnWindowFocus: 'always',
  })
}

// Every change of the list is read again from the server: the order, the room used and the expiry are its.
function useChanged() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: keys.drop })
}

export function useDropAdd() {
  const changed = useChanged()
  return useMutation({ mutationFn: (input: DropInput) => api.dropAdd(input), onSuccess: changed })
}
export function useDropUpload() {
  const changed = useChanged()
  return useMutation({
    mutationFn: (v: {
      file: Blob
      name: string
      signal?: AbortSignal
      onProgress?: (loaded: number, total: number) => void
    }) => api.dropUpload(v.file, v.name, v.signal, v.onProgress),
    onSuccess: changed,
  })
}
export function useDropPin() {
  const changed = useChanged()
  return useMutation({
    mutationFn: (v: { id: string; pinned: boolean }) => api.dropPin(v.id, v.pinned),
    onSuccess: changed,
  })
}
export function useDropDelete() {
  const changed = useChanged()
  return useMutation({ mutationFn: (id: string) => api.dropDelete(id), onSuccess: changed })
}
export function useDropExpiry() {
  const changed = useChanged()
  return useMutation({ mutationFn: (days: DropExpiryDays) => api.dropExpiry(days), onSuccess: changed })
}
export function useDropToInbox() {
  const changed = useChanged()
  return useMutation({ mutationFn: (id: string) => api.dropToInbox(id), onSuccess: changed })
}

const RETRY_FIRST = 3_000
const RETRY_MAX = 60_000
// How long opening may take, and how long an open stream may be silent: the server says `alive` every 25 seconds.
const OPENING = 15_000
const SILENT = 60_000

// The live stream: while the page is open and the tab is in front, the list is read again whenever the server says
// another device changed something. Where the browser has no EventSource, or the stream keeps failing, `live` is false
// and the caller polls. The stream ends by itself after ten minutes, and with every restart of the server: it is opened
// again after 1 to 5 seconds, so that not all of them come at once. That an open stream ends says nothing of the
// connection; one that does not open does (lib/connection), and none is opened while PetalBook is away. When the server ends it
// with `evicted` (the person has more tabs open than it keeps streams for, and this one is the oldest) the tab stays
// without one, and polls, until it is shown again or gets focus: reconnecting at once would only evict another tab.
export function useDropLive(enabled: boolean): boolean {
  const changed = useChanged()
  const supported = typeof EventSource !== 'undefined'
  // Down: the stream failed again and again, so the caller polls until one opens.
  const [down, setDown] = useState(false)
  useEffect(() => {
    if (!enabled || !supported) return
    let source: EventSource | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let delay = RETRY_FIRST
    let failures = 0
    let evicted = false
    let silence: ReturnType<typeof setTimeout> | undefined
    const close = () => {
      source?.close()
      source = null
      clearTimeout(timer)
      clearTimeout(silence)
    }
    const soon = () => {
      const [least, most] = again.stream
      clearTimeout(timer)
      timer = setTimeout(open, least + Math.random() * (most - least))
    }
    const open = () => {
      close()
      evicted = false
      if (document.visibilityState === 'hidden') return
      if (connection.state() === 'away') return setDown(true)
      let opened = false
      const ended = () => {
        if (evicted || source !== es) return
        // The browser retries by itself only while the connection was open; a refusal or an end is ours to handle.
        close()
        if (opened) return soon()
        connection.failedOne(false)
        failures++
        if (failures >= 3) setDown(true)
        timer = setTimeout(open, delay)
        delay = Math.min(delay * 2, RETRY_MAX)
      }
      const hear = () => {
        clearTimeout(silence)
        silence = setTimeout(ended, opened ? SILENT : OPENING)
      }
      const es = new EventSource(`${API_BASE}/drop/events`)
      source = es
      hear()
      es.onopen = () => {
        opened = true
        hear()
        delay = RETRY_FIRST
        failures = 0
        setDown(false)
        // What changed while the stream was not there.
        void changed()
      }
      for (const ev of ['added', 'changed', 'removed', 'resync'])
        es.addEventListener(ev, () => {
          hear()
          void changed()
        })
      es.addEventListener('alive', hear)
      es.addEventListener('evicted', () => {
        evicted = true
        close()
        setDown(true)
      })
      es.onerror = ended
    }
    const visibility = () => {
      if (document.visibilityState === 'hidden') close()
      else open()
    }
    // An evicted tab comes back when the person does: shown again, or focused.
    const focused = () => {
      if (evicted) open()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('focus', focused)
    const offBack = connection.onBack(soon)
    open()
    return () => {
      offBack()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('focus', focused)
      close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, supported])
  return enabled && supported && !down
}
