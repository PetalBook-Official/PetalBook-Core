// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { installDomShims, mount, press, settle, type FxMounted } from '@/testing/harness'
import type { ConflictInfo } from '@/editor/saveController'
import type { Page } from '@/api/types'
import { t } from '@/i18n'
import { absoluteTime } from '@/lib/time'
import { ConflictDialog } from './ConflictDialog'

// What the dialog suggests, and that it suggests nothing when nothing says which text is newer.

beforeAll(installDomShims)
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const theirs: Page = {
  id: 'P1',
  path: 'a.md',
  folder: '',
  rev: 'r2',
  updated: '2026-12-01T08:00:00Z',
  meta: { id: 'P1', title: '题' },
  body: '那边\n',
}
const base: ConflictInfo = {
  kind: 'file',
  theirs,
  mine: { title: '题', subtitle: '', source: [], tags: [], body: '这里\n' },
}
const cases: Record<string, [ConflictInfo, 'mine' | 'theirs' | null]> = {
  'the file, while editing': [{ ...base }, 'mine'],
  'the file, from an older copy': [{ ...base, older: { savedAt: 1 } }, 'theirs'],
  'the file, from a copy of which nothing is known': [{ ...base, unsure: true }, null],
  'a text that was let go in another window': [{ ...base, unsure: true, gone: true }, null],
  'another draft': [{ ...base, kind: 'draft' }, null],
}

const open = async (info: ConflictInfo) => {
  const onKeepMine = vi.fn()
  const onUseTheirs = vi.fn()
  m = await mount(
    <ConflictDialog open onOpenChange={() => {}} info={info} onKeepMine={onKeepMine} onUseTheirs={onUseTheirs} />,
    { fixtures: true },
  )
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
  await settle(() => dialog.contains(document.activeElement), 'the focus is in the dialog')
  const [useTheirs, keepMine] = [...dialog.querySelectorAll('[data-slot="dialog-footer"] button')] as HTMLElement[]
  return { dialog, useTheirs, keepMine, onKeepMine, onUseTheirs }
}
const isMain = (b: HTMLElement) => b.classList.contains('bg-primary')

describe('the conflict dialog', () => {
  for (const [name, [info, main]] of Object.entries(cases))
    it(`${name}: ${main ? `suggests ${main}` : 'suggests neither, and says why'}`, async () => {
      const d = await open(info)
      expect({ mine: isMain(d.keepMine), theirs: isMain(d.useTheirs) }).toEqual({
        mine: main === 'mine',
        theirs: main === 'theirs',
      })
      expect(d.dialog.textContent!.includes(t.conflict.unsure)).toBe(main === null)
    })

  it('says when a copy kept in this browser was written', async () => {
    const writtenAt = Date.parse('2025-12-20T08:00:00Z')
    const d = await open({ ...base, unsure: true, writtenAt })
    expect(d.dialog.textContent).toContain(absoluteTime(new Date(writtenAt).toISOString()))
  })

  it('takes the focus itself, so that Enter chooses nothing', async () => {
    const d = await open(cases['another draft'][0])
    expect(document.activeElement).toBe(d.dialog)
    await press(d.dialog, 'Enter')
    expect(d.onKeepMine).not.toHaveBeenCalled()
    expect(d.onUseTheirs).not.toHaveBeenCalled()
  })
})
