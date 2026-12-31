// The text of a quick note that was typed and not saved, kept in the browser
// per person and space, so closing the box by accident loses nothing.

import { useEffect, useRef } from 'react'
import { connection } from '@/api/exchange'
import type { CreatePageInput } from '@/api/types'
import { writeIds, type WriteId } from '@/api/writeIds'
import { clock } from '@/lib/clock'
import { whereAnswered } from '@/lib/deviceCopies'
import { isHere } from '@/lib/deviceSides'
import { lastingStorage } from '@/lib/lastingStorage'
import { hold } from '@/editor/pageLock'

const PREFIX = 'pb.capture.'

// `user` is the signed-in user's id; single-user mode has none.
export function captureKey(user: string | null | undefined, space: string): string {
  return `${PREFIX}${user ?? 'local'}.${space}`
}
// The space of a note of this person's, or null when the key is of something else. (An id has no dot.) `user` null: of
// anybody's.
export function captureSpace(user: string | null, key: string): string | null {
  if (user === null) return key.startsWith(PREFIX) ? key.slice(key.lastIndexOf('.') + 1) || null : null
  const mine = captureKey(user, '')
  const space = key.startsWith(mine) ? key.slice(mine.length) : ''
  return space === '' || space.includes('.') ? null : space
}
// Whose note is kept under this key; null when it is of something else.
export const noteOwner = (key: string): string | null =>
  key.startsWith(PREFIX) ? key.slice(PREFIX.length, key.lastIndexOf('.')) || null : null

export function loadCapture(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

// An empty text is no draft: the entry is removed.
export function saveCapture(key: string, text: string): void {
  try {
    if (text === '') {
      lastingStorage()?.removeItem(key)
      lastingStorage()?.removeItem(sentKey(key))
    } else lastingStorage()?.setItem(key, text)
  } catch {
    // Storage blocked: the text lives in the open box only.
  }
  shown.forEach((fn) => fn(key, text))
}
// For a field that stays on screen while the same note is written in another one (the box over the home page): it shows
// what is written there.
const shown = new Set<(key: string, text: string) => void>()
export function useCaptureWritten(key: string, show: (text: string) => void): void {
  const latest = useRef(show)
  useEffect(() => {
    latest.current = show
  })
  useEffect(() => {
    const on = (of: string, text: string) => {
      if (of === key) latest.current(text)
    }
    shown.add(on)
    return () => void shown.delete(on)
  }, [key])
}

// Removes the note if it still says `text` (it was sent, or the person deleted it), and has the fields that show it
// emptied: saved from there it would be made a second time.
const taken = new Set<(key: string, text: string) => void>()
export function takeCapture(key: string, text: string): void {
  // (What this text was sent with is of no more use, also when they have typed on.)
  if (sentOf(key, noteBody(text) ?? '')) noteSending(key, null)
  if (loadCapture(key) !== text) return
  saveCapture(key, '')
  taken.forEach((fn) => fn(key, text))
}
// For a field that shows the note: `empty` is called when what it shows was taken, also by another window.
export function useCaptureTaken(key: string, text: string, empty: () => void): void {
  const latest = useRef({ text, empty })
  useEffect(() => {
    latest.current = { text, empty }
  })
  useEffect(() => {
    const on = (of: string, was: string) => {
      if (of === key && was !== '' && was === latest.current.text) latest.current.empty()
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.newValue === null) on(e.key, e.oldValue ?? '')
    }
    taken.add(on)
    window.addEventListener('storage', onStorage)
    return () => {
      taken.delete(on)
      window.removeEventListener('storage', onStorage)
    }
  }, [key])
}

// A note is being saved by the field it was typed in, until `work` is over: nobody else sends it meanwhile
// (editor/draftSender), and who signs out waits for it.
export const noteLock = (key: string) => `note/${key}`
const saving = new Set<Promise<unknown>>()
export async function savingNote<T>(key: string, work: () => Promise<T>): Promise<T> {
  const release = hold(noteLock(key))
  const mine = work()
  saving.add(mine)
  try {
    return await mine
  } finally {
    saving.delete(mine)
    release()
  }
}
export const notesSaved = (): Promise<unknown> => Promise.allSettled([...saving])

// --- one page of one note ---
//
// The server makes a write once however often its id arrives, for 10 minutes and until it is started again. So the id a
// note went out with is kept beside it until the note is gone: when no answer came, or the window was closed before it
// did, the next sending from whatever window has the same id, and after that it is known that the page may be there.

interface Sent {
  // What was sent, and the note in it.
  input: string
  body: string
  id: string
  // By the date, which goes on when this page is loaded again.
  at: number
  instance: string | null
  // The person was told that the page may be there: they decide from now on.
  told?: true
  // It went to the device (lib/deviceCopies), which knows its id as the server would: the space.
  device?: string
}
const sentKey = (key: string) => `pb.note-sent.${key.slice(PREFIX.length)}`

function sentOf(key: string, body: string | undefined): Sent | null {
  try {
    const s = JSON.parse(localStorage.getItem(sentKey(key)) ?? 'null') as Sent | null
    return s && typeof s.id === 'string' && typeof s.at === 'number' && s.body === body ? s : null
  } catch {
    return null
  }
}
function noteSending(key: string, sent: Sent | null) {
  try {
    if (sent) lastingStorage()?.setItem(sentKey(key), JSON.stringify(sent))
    else lastingStorage()?.removeItem(sentKey(key))
  } catch {
    // Storage full: the id is known in this window alone (api/writeIds).
  }
}
// The id of that sending while the server surely knows it.
function knownStill(s: Sent, input: string) {
  const ago = Date.now() - s.at
  const was = { id: s.id, since: clock.now() - ago }
  const there = s.instance !== null && s.instance === connection.instance()
  const same = s.input === input && (s.device === undefined ? there : isHere(s.device))
  return same && ago >= 0 && writeIds.remembered(was) ? was : null
}

// Whether a page of this note may be on the server already, `body` being what `noteBody` says.
export const maybeMade = (key: string, body: string): boolean => sentOf(key, body) !== null
// The same, and sending it again could make a second one.
export function wouldRepeat(key: string, input: CreatePageInput): boolean {
  const s = sentOf(key, input.body)
  return s !== null && knownStill(s, JSON.stringify(input)) === null
}

// Makes the page of a note with `make`, under the id it has to have. When it may be there and the id is of no use any more,
// the first press says so and makes nothing, as for every write (api/client); the next one is the person's decision.
//
// Pressed again before the first is over, it is that one: nothing is noted yet while it is asked where the note goes.
const under = new Map<string, Promise<unknown>>()
export function makeNote<T>(key: string, input: CreatePageInput, make: (write: WriteId) => Promise<T>): Promise<T> {
  const which = `${key}\n${JSON.stringify(input)}`
  const first = under.get(which) as Promise<T> | undefined
  if (first) return first
  const mine = sendNote(key, input, make).finally(() => under.delete(which))
  under.set(which, mine)
  return mine
}
async function sendNote<T>(key: string, input: CreatePageInput, make: (write: WriteId) => Promise<T>): Promise<T> {
  const text = JSON.stringify(input)
  const space = captureSpace(null, key) ?? ''
  // (One that may be there already goes where it went.)
  if (!sentOf(key, input.body)) await whereAnswered(space)
  // (Another window may have sent it meanwhile.)
  const s = sentOf(key, input.body)
  const known = s && knownStill(s, text)
  if (s && !known && !s.told) {
    noteSending(key, { ...s, told: true })
    return make(writeIds.given(null, 'elsewhere'))
  }
  // (`before` is what the server may have made.)
  const write = writeIds.given(known, known && s?.device === undefined ? 'here' : null)
  if (!known) {
    const instance = connection.instance()
    const sent = { input: text, body: input.body ?? '', id: write.id, at: Date.now(), instance }
    noteSending(key, isHere(space) ? { ...sent, device: space } : sent)
  }
  try {
    return await make(write)
  } catch (e) {
    // Refused at the first sending: nothing was made.
    const { lost, code } = (e ?? {}) as { lost?: string; code?: string }
    if (!known && code !== undefined && code !== 'already_done' && lost !== 'unknown') noteSending(key, s)
    throw e
  }
}

// What is stored for a note: no trailing blank space, one final line break, as
// a text file has it. Null when there is nothing to save.
export function noteBody(text: string): string | null {
  const body = text.replace(/\s+$/, '')
  return body.trim() === '' ? null : `${body}\n`
}
