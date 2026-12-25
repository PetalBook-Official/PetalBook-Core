// The text of a quick note that was typed and not saved, kept in the browser
// per person and space, so closing the box by accident loses nothing.

import { useEffect, useRef } from 'react'
import { hold } from '@/editor/pageLock'

const PREFIX = 'pb.capture.'

// `user` is the signed-in user's id; single-user mode has none.
export function captureKey(user: string | null | undefined, space: string): string {
  return `${PREFIX}${user ?? 'local'}.${space}`
}
// The space of a note of this person's, or null when the key is of something else. (An id has no dot.)
export function captureSpace(user: string, key: string): string | null {
  const mine = captureKey(user, '')
  const space = key.startsWith(mine) ? key.slice(mine.length) : ''
  return space === '' || space.includes('.') ? null : space
}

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
    if (text === '') localStorage.removeItem(key)
    else localStorage.setItem(key, text)
  } catch {
    // Storage blocked: the text lives in the open box only.
  }
}

// Removes the note if it still says `text` (it was sent, or the person deleted it), and has the fields that show it
// emptied: saved from there it would be made a second time.
const taken = new Set<(key: string, text: string) => void>()
export function takeCapture(key: string, text: string): void {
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

// What is stored for a note: no trailing blank space, one final line break, as
// a text file has it. Null when there is nothing to save.
export function noteBody(text: string): string | null {
  const body = text.replace(/\s+$/, '')
  return body.trim() === '' ? null : `${body}\n`
}
