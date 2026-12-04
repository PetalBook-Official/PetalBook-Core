import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/client'
import type { Page, SavePageInput } from '@/api/types'
import { onPageSaved } from '@/lib/pageEvents'
import { saveHeaderKeys } from './headerSave'

// A save of the header alone is made on the page as it is: when the file moves on between its read and its write (the
// server's own commit of a draft, say), it is read again and made once more; a second refusal is the caller's to show.
const ID = '01JD3K8Q7Z'
const file = (rev: string, meta: Record<string, unknown> = {}): Page => ({
  id: ID,
  path: 'p.md',
  folder: '',
  rev,
  updated: 'u',
  meta: { id: ID, title: '页', ...meta },
  body: '正文\n',
})
const refused = (current: Page) => new ApiError(409, 'conflict', '文件已经变了', current, undefined, null)

function client(reads: Page[], answers: ((input: SavePageInput) => Page | Error)[]) {
  const saves: SavePageInput[] = []
  return {
    saves,
    api: {
      getPage: vi.fn(async () => reads.shift()!),
      savePage: vi.fn(async (_id: string, input: SavePageInput) => {
        saves.push(input)
        const r = answers.shift()!(input)
        if (r instanceof Error) throw r
        return r
      }),
    },
  }
}

describe('a header-only save refused because the file moved on', () => {
  it('is read again and made once more, on the new file, keeping what that file has', async () => {
    const moved = file('rev2', { mood: '晴' })
    const c = client(
      [file('rev1'), moved],
      [() => refused(moved), (input) => ({ ...moved, rev: 'rev3', meta: input.meta })],
    )
    const told: Page[] = []
    const stop = onPageSaved((_space, page) => told.push(page))
    const saved = await saveHeaderKeys(c.api, 'sp', ID, ['cover'], (meta) => {
      meta.cover = '/a.png'
    })
    stop()
    expect(c.api.getPage).toHaveBeenCalledTimes(2)
    expect(c.saves.map((s) => s.baseRev)).toEqual(['rev1', 'rev2'])
    expect(c.saves[1].meta).toMatchObject({ cover: '/a.png', mood: '晴' })
    expect(saved.rev).toBe('rev3')
    expect(told.map((p) => p.rev)).toEqual(['rev3'])
  })

  it('refused twice: the failure is the caller’s to show, and nothing is announced', async () => {
    const c = client([file('rev1'), file('rev2')], [() => refused(file('rev2')), () => refused(file('rev3'))])
    const told: Page[] = []
    const stop = onPageSaved((_space, page) => told.push(page))
    await expect(
      saveHeaderKeys(c.api, 'sp', ID, ['cover'], (meta) => {
        meta.cover = '/a.png'
      }),
    ).rejects.toMatchObject({ status: 409 })
    stop()
    expect(c.api.savePage).toHaveBeenCalledTimes(2)
    expect(told).toEqual([])
  })

  it('any other failure is not tried again', async () => {
    const c = client(
      [file('rev1')],
      [() => new ApiError(400, 'invalid', 'meta.cover must be the address of an image.')],
    )
    await expect(saveHeaderKeys(c.api, 'sp', ID, ['cover'], () => {})).rejects.toMatchObject({ status: 400 })
    expect(c.api.savePage).toHaveBeenCalledTimes(1)
  })
})
