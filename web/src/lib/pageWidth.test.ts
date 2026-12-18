// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSyncedPrefs, type PrefsApi } from './syncedPrefs'
import { browserPrefs, setPrefsStore } from './prefsStore'
import {
  PAGE_WIDTH_KEY,
  PAGE_WIDTH_PREF,
  PAGE_WIDTHS,
  getDefaultWidth,
  pageWidthOf,
  setDefaultWidth,
  widthOfPage,
} from './pageWidth'

// A page's width: its own (the header key) or the person's default (a preference that follows them across devices).

beforeEach(() => localStorage.clear())
afterEach(() => setPrefsStore(browserPrefs))

describe('the width a header names', () => {
  it('is one of the three words, trimmed, or none', () => {
    for (const w of PAGE_WIDTHS) expect(pageWidthOf({ [PAGE_WIDTH_KEY]: w })).toBe(w)
    expect(pageWidthOf({ [PAGE_WIDTH_KEY]: ' wide ' })).toBe('wide')
    for (const odd of ['Wide', 'huge', '', 960, true, null, ['wide'], { a: 1 }])
      expect(pageWidthOf({ [PAGE_WIDTH_KEY]: odd as never }), String(odd)).toBeNull()
    expect(pageWidthOf({})).toBeNull()
    expect(pageWidthOf(undefined)).toBeNull()
  })
  it('the header key is the one the engine reads', () => {
    expect(PAGE_WIDTH_KEY).toBe('page_width')
  })
  it('wins over the default, which applies when the header names none', () => {
    expect(widthOfPage({ [PAGE_WIDTH_KEY]: 'full' }, 'wide')).toBe('full')
    expect(widthOfPage({ [PAGE_WIDTH_KEY]: 'standard' }, 'wide')).toBe('standard')
    expect(widthOfPage({}, 'wide')).toBe('wide')
    expect(widthOfPage({ [PAGE_WIDTH_KEY]: 'huge' }, 'full')).toBe('full')
  })
})

describe('the default width', () => {
  it('is standard until the person chooses, and a value that is none of the three is standard', () => {
    expect(getDefaultWidth()).toBe('standard')
    localStorage.setItem(PAGE_WIDTH_PREF, JSON.stringify('huge'))
    expect(getDefaultWidth()).toBe('standard')
  })
  it('is kept under the preference key, and standard is the absence of it', () => {
    setDefaultWidth('wide')
    expect(localStorage.getItem('pb.page.width')).toBe(JSON.stringify('wide'))
    expect(getDefaultWidth()).toBe('wide')
    setDefaultWidth('full')
    expect(getDefaultWidth()).toBe('full')
    setDefaultWidth('standard')
    expect(localStorage.getItem('pb.page.width')).toBeNull()
    expect(getDefaultWidth()).toBe('standard')
  })
  it('the key is one the preferences route takes (letters, digits and . _ : / -)', () => {
    expect(PAGE_WIDTH_PREF).toMatch(/^[A-Za-z0-9._:/-]{1,120}$/)
    expect(PAGE_WIDTH_PREF).not.toContain('..')
  })
})

// It is a key of the person's file like the others, so it follows them to another device with no route of its own.
describe('the default width across devices', () => {
  function api(prefs: Record<string, unknown>) {
    const patches: Record<string, unknown>[] = []
    const a: PrefsApi & { patches: Record<string, unknown>[] } = {
      patches,
      get: async () => ({ personal: true, prefs }),
      patch: async (set) => {
        patches.push(set)
        return { personal: true }
      },
    }
    return a
  }
  it('arrives with the file on a device that never had it', async () => {
    const s = createSyncedPrefs({ api: api({ [PAGE_WIDTH_PREF]: 'wide' }), quietMs: 0 })
    setPrefsStore(s)
    expect(getDefaultWidth()).toBe('standard')
    await s.hydrate('u1')
    expect(getDefaultWidth()).toBe('wide')
  })
  it('is sent to the file when it is chosen, and taken out of it when it is standard again', async () => {
    vi.useFakeTimers()
    try {
      const a = api({})
      const s = createSyncedPrefs({ api: a, quietMs: 0 })
      setPrefsStore(s)
      await s.hydrate('u1')
      setDefaultWidth('full')
      await s.flush()
      setDefaultWidth('standard')
      await s.flush()
      expect(a.patches).toEqual([{ [PAGE_WIDTH_PREF]: 'full' }, { [PAGE_WIDTH_PREF]: null }])
    } finally {
      vi.useRealTimers()
    }
  })
})
