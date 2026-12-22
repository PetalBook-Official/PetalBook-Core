// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { sharedSpace, type SpaceData } from '@/api/fixtures/data/model'
import { recordVersions, seedSharedPage, SHARED_PAGE_ID } from '@/api/fixtures/data/history'
import { MainWidthProvider } from '@/hooks/use-main-width'
import { t } from '@/i18n'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import HistoryMode from './HistoryMode'

// Comparing two versions of a page in a shared space that several people worked on colors each change by its editor;
// one person's range looks as it always did.

vi.mock('@/components/editor/code/mermaidRender', () => ({ renderDiagram: () => new Promise<string>(() => undefined) }))
beforeAll(() => installDomShims())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const SPACE = '01FSHARE1'
const column = () => {
  const el = document.createElement('div')
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => 1000 })
  return el
}

async function open(
  seed: (s: SpaceData, now: number) => void,
  delay?: (method: string, url: string) => number,
): Promise<{ commits: string[] }> {
  let space: SpaceData | undefined
  m = await mount(
    <MainWidthProvider el={column()}>
      <HistoryMode
        space={SPACE}
        pageId={SHARED_PAGE_ID}
        getCurrent={() => ({ meta: {}, body: '' })}
        saveState="saved"
        onClose={() => {}}
        onRestore={async () => false}
      />
    </MainWidthProvider>,
    {
      fixtures: {
        mode: 'accounts',
        signedIn: true,
        data: (d) => {
          space = sharedSpace(d, 'editor')
          seed(space, Date.now())
        },
      },
      delay: delay ? (method, url) => delay(method, url) : undefined,
    },
  )
  const commits = space!.versions![SHARED_PAGE_ID].map((v) => v.commit)
  await settle(
    () => document.querySelector('[aria-hidden] select') === null && document.querySelector('select') !== null,
    'the history has loaded',
  )
  return { commits }
}

// Compares the oldest version with the newest.
async function compareAll(commits: string[]) {
  const sels = () => [...document.querySelectorAll('select')]
  await type(sels()[0], 'pick')
  await type(sels()[1], commits[0])
  await type(sels()[2], commits[commits.length - 1])
}

const legend = () => document.querySelector(`[aria-label="${t.history.editorsLegend}"]`)

describe('a comparison across versions by several people', () => {
  it('tints each change by its editor and lists the editors', async () => {
    const { commits } = await open((s, now) => seedSharedPage(s, now, ['Ana', 'Ben', 'Cyd']))
    await compareAll(commits)
    await settle(() => legend() !== null, 'the legend of editors')
    const names = [...legend()!.querySelectorAll('button')].map((b) => b.textContent ?? '')
    expect(names.some((x) => x.includes('Ana'))).toBe(true)
    expect(names.some((x) => x.includes('Ben'))).toBe(true)
    expect(names.some((x) => x.includes('Cyd'))).toBe(true)
    const spans = [...document.querySelectorAll<HTMLElement>('.pb-diff .pb-ed')]
    expect(spans.length).toBeGreaterThan(0)
    // Each says who and when, and what it is.
    for (const s of spans) {
      expect(s.dataset.who).toBeTruthy()
      expect(s.getAttribute('title')).toContain(s.dataset.who!)
      expect(s.getAttribute('data-sr')).toContain(s.dataset.who!)
    }
    expect(new Set(spans.map((s) => s.dataset.who)).size).toBeGreaterThan(1)
  })

  it('the legend shows one editor at a time, and a second press shows all', async () => {
    const { commits } = await open((s, now) => seedSharedPage(s, now, ['Ana', 'Ben', 'Cyd']))
    await compareAll(commits)
    await settle(() => legend() !== null, 'the legend of editors')
    const ben = [...legend()!.querySelectorAll('button')].find((b) => b.textContent?.includes('Ben'))!
    await click(ben)
    await settle(() => ben.getAttribute('aria-pressed') === 'true', 'Ben is chosen')
    const dimmed = () => [...document.querySelectorAll<HTMLElement>('.pb-ed[data-dim]')]
    await settle(() => dimmed().length > 0, 'the others are drawn quietly')
    expect(dimmed().every((e) => e.dataset.who !== 'Ben')).toBe(true)
    expect(document.querySelectorAll('.pb-ed:not([data-dim])').length).toBeGreaterThan(0)
    await click(ben)
    await settle(() => dimmed().length === 0, 'everyone is shown again')
  })

  it('looks as it always did when one person made all the versions', async () => {
    const { commits } = await open((s, now) => {
      seedSharedPage(s, now, ['Ana', 'Ana', 'Ana'])
    })
    await compareAll(commits)
    await settle(() => document.querySelector('.pb-diff [data-diff]') !== null, 'the comparison')
    expect(legend()).toBeNull()
    expect(document.querySelector('.pb-ed')).toBeNull()
  })

  it('is not colored, and says so, across more than 30 versions', async () => {
    const { commits } = await open((s, now) => {
      const page = seedSharedPage(s, now, ['Ana', 'Ben', 'Cyd'])
      recordVersions(
        s,
        page,
        now,
        Array.from({ length: 45 }, (_v, i) => ({
          author: i % 2 ? 'Ana' : 'Ben',
          ago: 3000 - i,
          body: `# 周会纪要\n\n${'第一行。'.repeat(i + 1)}\n`,
        })),
      )
    })
    await type(document.querySelector('select')!, 'pick')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === t.history.loadMore))
    await settle(() => [...document.querySelectorAll('option')].some((o) => o.value === commits[0]), 'older versions')
    const before = m!.requests.length
    await compareAll(commits)
    await settle(() => document.body.textContent!.includes(t.history.editorsTooMany(30)), 'the note')
    expect(legend()).toBeNull()
    // Only the two versions compared were read.
    const read = m!.requests.slice(before).filter((r) => r.url.includes('/versions/'))
    expect(new Set(read.map((r) => r.url)).size).toBeLessThanOrEqual(2)
  })

  it('cancels the reads of the versions in between when the selection changes', async () => {
    let middle: string[] = []
    const { commits } = await open(
      (s, now) => seedSharedPage(s, now, ['Ana', 'Ben', 'Cyd']),
      (_method, url) => (middle.some((c) => url.includes(c)) ? Infinity : 0),
    )
    middle = [commits[1]]
    await compareAll(commits)
    await settle(
      () => m!.requests.some((r) => middle.some((c) => r.url.includes(c))),
      'the middle versions are asked for',
    )
    const held = m!.requests.filter((r) => middle.some((c) => r.url.includes(c)))
    expect(held).toHaveLength(1)
    expect(held.every((r) => !r.signal?.aborted)).toBe(true)
    // Another version is chosen: what was on its way is canceled.
    const sels = [...document.querySelectorAll('select')]
    await type(sels[2], commits[2])
    expect(commits[2]).toBeTruthy()
    await settle(() => held.every((r) => r.signal?.aborted), 'the reads were canceled')
  })
})
