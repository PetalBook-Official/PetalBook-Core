// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { gone, World } from '@/testing/sharedWorld'
import { madePages, pressSave, readJournal, saveShared, writeJournal, type Journal, type Outcome } from './sharedSaver'
import type { SharedItem, ShareTo } from './shell'

beforeEach(() => localStorage.clear())

const inbox: ShareTo = { kind: 'space', space: 'mine' }
const file = (n: number, name = `doc${n}.pdf`, type = 'application/pdf', size = 30) => ({ n, name, type, size })

// Text with a link, a picture and a document.
const forPage = (w: World, id = 'item-a') =>
  w.share({
    id,
    text: 'Read this',
    url: 'https://example.org/a_(b)',
    title: 'A [title]',
    files: [file(0, 'shot.png', 'image/png'), file(1)],
  })
const forDrop = (w: World, id = 'item-d') =>
  w.share({ id, text: 'Five files', files: [0, 1, 2, 3, 4].map((n) => file(n)) })

const save = (w: World, item: SharedItem, to: ShareTo) => {
  // The person pressed Save.
  const j = readJournal(item.id)
  if (!j.done) writeJournal(item.id, pressSave({ ...j, to }))
  return saveShared(item, w.deps())
}

// The app is opened again until the item is gone: a person says "Save" where one is asked.
async function finish(w: World, item: SharedItem, to: ShareTo): Promise<Outcome> {
  let outcome: Outcome = { state: 'stopped' }
  for (let i = 0; i < 5 && w.outbox.some((x) => x.id === item.id); i++) {
    outcome = await saveShared(item, w.deps())
    if (outcome.state === 'ask') {
      // Asked only where nothing is there to be found.
      expect(outcome.why.is).toBe('maybe')
      expect(w.pages).toHaveLength(0)
      writeJournal(item.id, pressSave(readJournal(item.id)))
    }
    // Ended before the press was noted: the person presses again.
    if (w.outbox.some((x) => x.id === item.id) && !readJournal(item.id).go) await save(w, item, to)
  }
  return outcome
}

function onePage(w: World) {
  expect(w.pages).toHaveLength(1)
  const { body } = w.pages[0]
  expect(body.split('Read this').length - 1).toBe(1)
  expect(body.split('[A \\[title\\]](<https://example.org/a_(b)>)').length - 1).toBe(1)
  expect(body.match(/!\[shot\]\(</g)).toHaveLength(1)
  expect(body.match(/\[doc1\.pdf\]\(</g)).toHaveLength(1)
  expect(w.assets.size).toBe(2)
}
function fiveAndText(w: World) {
  expect(w.drop.map((x) => x.key).sort()).toEqual([0, 1, 2, 3, 4, 't'].map((n) => `item-d-${n}`).sort())
  expect(w.pages).toHaveLength(0)
}

// Gone, or says `done`: ended right after `share.done`, the next list of what waits takes it away (lib/sharedBox).
const cleared = (id: string) =>
  expect(readJournal(id).done ?? localStorage.getItem(`pb.shared.${id}`)).toBeOneOf([true, null])

const PLACES = {
  server: (w: World) => void (w.online = true),
  // A space the app keeps: its engine takes the write, connected or not.
  engine: (w: World) => {
    w.onDevice = true
    w.online = false
  },
  'no connection, then back': (w: World) => void (w.online = false),
}

// Every step there is in a run that nothing ends.
async function stepsOf(make: (w: World) => SharedItem, to: ShareTo, set: (w: World) => void) {
  const w = new World()
  set(w)
  const item = make(w)
  await save(w, item, to)
  localStorage.clear()
  return w.steps + 1
}

describe('ended after any single step', () => {
  for (const [place, set] of Object.entries(PLACES))
    for (const later of [false, true]) {
      const when = later ? 'an hour later' : 'at once'

      it(`a page: ${place}, opened again ${when}`, async () => {
        const all = await stepsOf(forPage, inbox, set)
        for (let at = 0; at < all; at++)
          for (const after of [false, true]) {
            localStorage.clear()
            const w = new World()
            set(w)
            const item = forPage(w)
            w.end = { at, after }
            await save(w, item, inbox)
            w.restart(later)
            w.online = true
            await finish(w, item, inbox)
            try {
              onePage(w)
              expect(w.outbox).toEqual([])
              cleared('item-a')
            } catch (e) {
              throw new Error(`ended ${after ? 'after' : 'before'} step ${at}: ${(e as Error).message}`, { cause: e })
            }
          }
      })

      if (place === 'engine') continue
      it(`the drop area with five files: ${place}, opened again ${when}`, async () => {
        const all = await stepsOf(forDrop, { kind: 'drop' }, set)
        for (let at = 0; at < all; at++)
          for (const after of [false, true]) {
            localStorage.clear()
            const w = new World()
            set(w)
            const item = forDrop(w)
            w.end = { at, after }
            await save(w, item, { kind: 'drop' })
            w.restart(later)
            w.online = true
            await finish(w, item, { kind: 'drop' })
            try {
              fiveAndText(w)
              expect(w.outbox).toEqual([])
              cleared('item-d')
            } catch (e) {
              throw new Error(`ended ${after ? 'after' : 'before'} step ${at}: ${(e as Error).message}`, { cause: e })
            }
          }
      })
    }

  it('twice: ended, and ended again while going on', async () => {
    const all = await stepsOf(forPage, inbox, () => {})
    for (let first = 0; first < all; first++)
      for (let second = 0; second < 8; second++) {
        localStorage.clear()
        const w = new World()
        const item = forPage(w)
        w.end = { at: first, after: true }
        await save(w, item, inbox)
        w.restart()
        w.end = { at: w.steps + second, after: true }
        if (w.outbox.length) await saveShared(item, w.deps())
        w.restart()
        await finish(w, item, inbox)
        onePage(w)
        expect(w.outbox).toEqual([])
      }
  })

  it('a checked item goes on after any step, and two with the same words are two pages', async () => {
    const checked = (w: World, id: string) => w.share({ id, checked: true, to: inbox, text: 'the same words' })
    for (let at = 0; at < 12; at++)
      for (const after of [false, true]) {
        localStorage.clear()
        const w = new World()
        const items = [checked(w, 'one'), checked(w, 'two')]
        w.end = { at, after }
        for (const item of items) await saveShared(item, w.deps())
        w.restart()
        for (const item of items) if (w.outbox.includes(item)) await saveShared(item, w.deps())
        expect(w.outbox, `step ${at} ${after}`).toEqual([])
        expect(
          w.pages.map((p) => p.body),
          `step ${at} ${after}`,
        ).toEqual(['the same words\n', 'the same words\n'])
      }
  })

  it('a checked item of which nothing is left in the journal is looked for first', async () => {
    const w = new World()
    const item = w.share({ id: 'c', checked: true, to: inbox, text: 'once' })
    await saveShared(item, w.deps())
    w.outbox = [item]
    localStorage.clear()
    await saveShared(item, w.deps())
    expect(w.pages).toHaveLength(1)
    expect(madePages()).toEqual(['page-1'])
  })
})

describe('never unasked, never lost', () => {
  it('saves no item that was not looked at', async () => {
    const w = new World()
    const item = w.share({ id: 'u', text: 'from any app', to: inbox })
    expect((await saveShared(item, w.deps())).state).toBe('ask')
    expect(w.calls).toEqual([])
    expect(w.outbox).toEqual([item])
  })

  it('a change holds a checked item until Save', async () => {
    const w = new World()
    const item = w.share({ id: 'c', checked: true, to: inbox, text: 'x' })
    writeJournal('c', { why: { is: 'held' } })
    expect((await saveShared(item, w.deps())).state).toBe('ask')
    expect(w.pages).toEqual([])
  })

  it('a refused item stays, with what it was refused for', async () => {
    const w = new World()
    w.fail.createPage = [gone(507, 'space_full')]
    const item = forPage(w)
    const outcome = await save(w, item, inbox)
    expect(outcome).toMatchObject({ state: 'ask', why: { is: 'refused' } })
    expect(w.outbox).toEqual([item])
    expect(readJournal(item.id).why?.is).toBe('refused')
    await save(w, item, { kind: 'space', space: 'team' })
    onePage(w)
    expect(w.pages[0].space).toBe('team')
  })

  it('an item of which nothing can be taken stays', async () => {
    const w = new World()
    const item = w.share({ id: 'n', checked: true, to: inbox, refused: [{ name: 'big', why: 'too_large' }] })
    expect(await saveShared(item, w.deps())).toMatchObject({ state: 'ask', why: { is: 'nothing' } })
    expect(w.outbox).toEqual([item])
  })

  it('stops for another person, and sends nothing more', async () => {
    const w = new World()
    const item = forDrop(w)
    w.stopped = true
    expect((await save(w, item, { kind: 'drop' })).state).toBe('stopped')
    expect(w.calls).toEqual([])
    expect(w.outbox).toEqual([item])
  })

  it('does not go on where the journal cannot be kept', async () => {
    const w = new World()
    const item = forDrop(w)
    const deps = w.deps()
    deps.write = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
    writeJournal(item.id, pressSave({ to: { kind: 'drop' } }))
    expect(await saveShared(item, deps)).toMatchObject({ state: 'ask', why: { is: 'storage' } })
    expect(w.drop).toEqual([])
  })
})

describe('the drop area', () => {
  const drop: ShareTo = { kind: 'drop' }

  it('takes the files last to first and the text at the end', async () => {
    const w = new World()
    const item = forDrop(w)
    expect(await save(w, item, drop)).toEqual({ state: 'done', saved: [{ to: drop }] })
    expect(w.drop.map((x) => x.key)).toEqual(['4', '3', '2', '1', '0', 't'].map((n) => `item-d-${n}`))
  })

  it('takes a picture byte for byte', async () => {
    const w = new World()
    w.bytes.set('p/0', 'the very bytes')
    const item = w.share({ id: 'p', files: [file(0, 'IMG.HEIC', 'image/heic', 14)] })
    await save(w, item, drop)
    expect(w.drop).toEqual([{ kind: 'file', name: 'IMG.HEIC', size: 14, text: 'the very bytes', key: 'p-0' }])
  })

  it('full after the third file: three there, the rest goes to the inbox', async () => {
    const w = new World()
    const item = forDrop(w)
    const deps = w.deps()
    const upload = deps.dropUpload
    let sent = 0
    deps.dropUpload = async (...a) => {
      if (sent === 3) throw gone(413, 'drop_quota_exceeded')
      sent++
      return upload(...a)
    }
    writeJournal(item.id, pressSave({ to: drop }))
    expect(await saveShared(item, deps)).toMatchObject({ state: 'ask', why: { is: 'drop_full' } })
    expect(w.drop).toHaveLength(3)
    expect(w.outbox).toEqual([item])
    const j = readJournal(item.id)
    expect(Object.keys(j.gone!)).toHaveLength(3)
    writeJournal(item.id, pressSave({ ...j, to: inbox }))
    await saveShared(item, w.deps())
    expect(w.pages).toHaveLength(1)
    expect(w.pages[0].body).toContain('Five files')
    expect(w.pages[0].body.match(/\.pdf\]\(</g)).toHaveLength(2)
    expect(w.drop).toHaveLength(3)
    expect(w.outbox).toEqual([])
  })

  it.each([
    [403, 'forbidden', 'ask'],
    [429, 'rate_limited', 'wait'],
    [503, 'temporarily_unavailable', 'wait'],
  ])('answered %d', async (status, code, state) => {
    const w = new World()
    w.fail.dropUpload = [gone(status, code)]
    const item = forDrop(w)
    const outcome = await save(w, item, drop)
    expect(outcome.state).toBe(state)
    if (outcome.state === 'ask') expect(outcome.why.is).toBe('no_drop')
    if (state === 'wait') await saveShared(item, w.deps())
    expect(w.drop).toHaveLength(state === 'wait' ? 6 : 0)
  })

  it('a text of 20,001 characters does not fit, and holds the files back until the person says', async () => {
    const w = new World()
    const item = w.share({ id: 'long', text: 'x'.repeat(20_001), files: [file(0)] })
    expect(await save(w, item, drop)).toMatchObject({ state: 'ask', why: { is: 'text_long', el: 't' } })
    expect(w.drop).toEqual([])
    writeJournal(item.id, pressSave({ ...readJournal(item.id), alt: { t: inbox } }))
    await saveShared(item, w.deps())
    expect(w.drop).toHaveLength(1)
    expect(w.pages[0].body).toHaveLength(20_002)
  })

  it('looks up what was sent before it goes somewhere else', async () => {
    const w = new World()
    const item = w.share({ id: 's', files: [file(0)] })
    // Arrived, and the app was ended before the answer was noted.
    w.drop.push({ kind: 'file', name: 'doc0.pdf', size: 30, text: '', key: 's-0' })
    writeJournal(item.id, pressSave({ to: inbox, sent: { '0': true }, started: true } as Journal))
    await saveShared(item, w.deps())
    expect(w.pages).toEqual([])
    expect(w.drop).toHaveLength(1)
    expect(w.outbox).toEqual([])
  })
})

describe('a page', () => {
  it('is not made in a folder that is gone', async () => {
    const w = new World()
    const item = forPage(w)
    const to: ShareTo = { kind: 'space', space: 'mine', folder: 'Old' }
    expect(await save(w, item, to)).toMatchObject({ state: 'ask', why: { is: 'folder_gone', said: 'Old' } })
    expect(w.pages).toEqual([])
  })

  it('is made again, with its text, where it was deleted before all was in it', async () => {
    const w = new World()
    w.fail.upload = [gone(0, 'network', 'unknown')]
    const item = forPage(w)
    expect((await save(w, item, inbox)).state).toBe('wait')
    w.pages = []
    expect(await saveShared(item, w.deps())).toMatchObject({ state: 'ask', why: { is: 'page_gone' } })
    writeJournal(item.id, pressSave(readJournal(item.id)))
    await saveShared(item, w.deps())
    onePage(w)
  })

  it('keeps what was typed where the page was made and no answer came', async () => {
    const w = new World()
    const item = forPage(w)
    const deps = w.deps()
    const create = deps.createPage
    deps.createPage = async (...a) => {
      await create(...a)
      throw gone(0, 'network', 'unknown')
    }
    writeJournal(item.id, pressSave({ to: inbox }))
    expect((await saveShared(item, deps)).state).toBe('wait')
    writeJournal(item.id, pressSave({ ...readJournal(item.id), text: 'Changed' }))
    w.restart(true)
    await saveShared(item, w.deps())
    expect(w.pages).toHaveLength(1)
    expect(w.pages[0].body).toContain('Changed')
    expect(w.pages[0].body).not.toContain('Read this')
  })

  it('attaches the files the space takes, and says which it does not', async () => {
    const w = new World()
    w.spaces[0].attachmentTypes = ['pdf', 'webp']
    const item = w.share({ id: 'm', files: [file(0), file(1, 'run.exe', 'application/x-msdownload')] })
    expect(await save(w, item, inbox)).toMatchObject({ state: 'ask', why: { is: 'type', el: '1' } })
    expect(w.pages).toEqual([])
  })

  it('saves over somebody else’s save', async () => {
    const w = new World()
    w.fail.savePage = [gone(409, 'conflict')]
    await save(w, forPage(w), inbox)
    onePage(w)
  })
})
