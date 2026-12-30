import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError } from '@/api/client'
import { makeZip } from '@/api/fixtures/zip'
import type { Handover, Todo, TodoCreate } from '@/api/types'
import {
  begun,
  copyToAccount,
  folderOf,
  newFolder,
  outcome,
  withOutcome,
  type CopyChoice,
  type CopyPorts,
} from './copyToAccount'
import { zipEntries, zipText } from './zipList'

// A device and a server that can fail at every step. A run that "ends" is an app that was killed: nothing after it happens.

class Killed extends Error {}
const refused = (status: number, code: string, retryAfter?: number) =>
  new ApiError(status, code as never, code, undefined, retryAfter)
const lost = (how: 'notSent' | 'unknown') => Object.assign(new ApiError(0, 'network', 'lost'), { lost: how })

interface World {
  record: Handover
  // Of the device: by space, path -> text.
  local: Record<string, Record<string, string>>
  localTodos: Todo[]
  // Of the account: path -> title.
  pages: Map<string, string>
  todos: Todo[]
  // What goes wrong, by the name of the step, once each.
  fail: Record<string, (() => void) | undefined>
  imports: string[]
  asked: Record<string, number>
  // An import whose answer is lost is made this many looks later.
  arrivesAfter: number
  // And has this many pages until then.
  shown: number
  waited: number[]
  maxImport: number
  zip?: (z: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>
}
let w: World
let pending: { looks: number; request: string; make: () => void } | undefined
const NOW = Date.parse('2026-12-27T08:00:00Z')

const todo = (id: string, over: Partial<Todo> = {}): Todo => ({
  id: id.padEnd(18, '0'),
  title: `T ${id}`,
  space: null,
  page: null,
  pageTitle: null,
  access: 'none' as never,
  remindAt: null,
  tz: 'UTC',
  email: false,
  emailAllowed: false,
  repeat: null,
  done: null,
  firedAt: null,
  late: false,
  rev: 1,
  created: '',
  updated: '',
  ...over,
})
const onPage = (id: string, path: string, over: Partial<Todo> = {}) =>
  todo(id, {
    title: '',
    space: { id: 'S1', name: 'Notes' },
    page: path,
    pageTitle: titleOf(path),
    access: 'ok',
    ...over,
  })
// The file name of pages without a title.
const UNTITLED = 'untitled'
const titleOf = (path: string) =>
  path
    .split('/')
    .pop()!
    .replace(/( \d+)?\.md$/, '')

beforeEach(() => {
  pending = undefined
  w = {
    record: { asked: true, spaces: {} },
    local: { S1: { 'A.md': 'a', 'sub/B.md': 'b' } },
    localTodos: [],
    pages: new Map(),
    todos: [],
    fail: {},
    imports: [],
    asked: {},
    arrivesAfter: 0,
    shown: 0,
    waited: [],
    maxImport: 1000,
  }
})

function step(name: string) {
  w.asked[name] = (w.asked[name] ?? 0) + 1
  const f = w.fail[name]
  delete w.fail[name]
  f?.()
}
function treeOf(paths: string[]) {
  const n = new Map<string, number>([['', 0]])
  for (const p of paths) {
    const at = p.split('/').slice(0, -1)
    for (let i = 1; i <= at.length; i++) n.set(at.slice(0, i).join('/'), n.get(at.slice(0, i).join('/')) ?? 0)
    n.set(at.join('/'), (n.get(at.join('/')) ?? 0) + 1)
  }
  return { folders: [...n].map(([path, pages]) => ({ path, pages })) }
}

function ports(account = 'ann'): CopyPorts {
  return {
    account,
    folder: 'From this device',
    maxImport: w.maxImport,
    email: true,
    now: () => NOW,
    wait: async (ms) => void w.waited.push(ms),
    device: {
      page: async (s, id) => {
        step('page')
        if (!(id in w.local[s]!)) throw refused(404, 'not_found')
        const untitled = titleOf(id) === UNTITLED
        return { path: id, meta: untitled ? {} : { title: titleOf(id) }, body: w.local[s]![id] } as never
      },
      todos: async () => ({ items: w.localTodos, next: null, emailAllowed: false }),
      exportPlan: async (s) => {
        step('plan')
        const files = Object.values(w.local[s]!)
        if (!files.length) throw refused(404, 'not_found')
        return { mode: 'stream', files: files.length, bytes: files.join('').length, type: 'application/zip' }
      },
      export: async (s) => {
        step('export')
        const z = makeZip(w.local[s]!)
        return new Blob([w.zip ? w.zip(z) : z])
      },
      note: async (change) => {
        step('note')
        w.record = structuredClone(change(structuredClone(w.record)))
        step('noted')
        return structuredClone(w.record)
      },
    },
    server: {
      tree: async () => {
        step('tree')
        if (pending && pending.looks-- <= 0) {
          pending.make()
          pending = undefined
        }
        return treeOf([...w.pages.keys()])
      },
      // One that lost its answer meets a server that was started again: it is not sent, and nobody knows.
      importer: () => {
        let sent = false
        const request = `r${w.asked.importer ?? 0}`
        step('importer')
        const send = async (file: Blob, folder: string) => {
          if (sent) throw lost('unknown')
          step('import')
          sent = true
          w.imports.push(folder)
          const names = (await zipEntries(file))!.map((f) => f.name).filter((n) => n.endsWith('.md'))
          const make = () => names.forEach((n) => w.pages.set(`${folder}/${n}`, titleOf(n)))
          // The first of them are there while the rest is made.
          if (w.arrivesAfter) {
            names.slice(0, w.shown).forEach((n) => w.pages.set(`${folder}/${n}`, titleOf(n)))
            pending = { looks: w.arrivesAfter, request, make }
          } else make()
          step('imported')
          return { pages: names.length, files: 0, skipped: [] } as never
        }
        return { request, send }
      },
      // Refused, once the import with the id has ended.
      probe: async (_folder, _name, request) => {
        step('probe')
        if (pending?.request === request) {
          pending.make()
          pending = undefined
        }
        throw refused(400, 'invalid')
      },
      pages: async (folder) => {
        step('pages')
        return {
          items: [...w.pages]
            .filter(([p]) => p.split('/').slice(0, -1).join('/') === folder)
            .map(([id, title]) =>
              title === UNTITLED
                ? { id, label: w.local.S1![id.split('/').slice(2).join('/')], untitled: true }
                : { id, title, label: title, untitled: false },
            ),
          next: '',
        } as never
      },
      todos: async (state) => {
        step('todos')
        return { items: w.todos.filter((t) => !!t.done === (state === 'done')), next: null, emailAllowed: true }
      },
      pageTodo: async (page, input) => {
        step('pageTodo')
        if (w.todos.some((t) => t.page === page)) throw new Error('doubled')
        const made = todo(`page${w.todos.length}`, {
          ...(input as Partial<Todo>),
          title: input.title ?? '',
          done: null,
          page,
        })
        w.todos.push(made)
        step('pageTodoMade')
        return made
      },
      todo: async (input: TodoCreate) => {
        step('todo')
        if (!w.todos.some((t) => t.id === input.id)) w.todos.push(todo(input.id!, input as Partial<Todo>))
        step('todoMade')
      },
    },
  }
}
const S1 = { id: 'S1', name: 'Notes' }
const run = (choice: Partial<CopyChoice> = {}, account?: string) => {
  const p = ports(account)
  return copyToAccount(p, w.record, { spaces: [S1], todos: false, ...choice })
}
const inFolder = (folder: string) => [...w.pages.keys()].filter((p) => p.startsWith(`${folder}/`)).length
const kill = () => {
  throw new Killed()
}

describe('a space', () => {
  it('is noted before it is sent, and is done after', async () => {
    let noted: Handover | undefined
    w.fail.import = () => (noted = structuredClone(w.record))
    const r = await run()
    expect(noted!.spaces.S1).toMatchObject({ state: 'sending', folder: 'From this device/Notes', pages: 2 })
    expect(r.spaces).toMatchObject([{ kind: 'copied', pages: 2, folder: 'From this device/Notes' }])
    expect(w.record.spaces.S1).toMatchObject({ state: 'done', copied: 2, skipped: 0, used: ['From this device/Notes'] })
  })

  it('is not sent when that cannot be noted', async () => {
    w.fail.note = () => {
      throw refused(507, 'device_full')
    }
    expect((await run()).spaces).toMatchObject([{ kind: 'failed' }])
    expect(w.imports).toEqual([])
    expect(w.record.spaces).toEqual({})
  })

  it.each([
    ['cut short', (z: Uint8Array<ArrayBuffer>) => z.slice(0, z.length - 30)],
    ['empty', () => new Uint8Array(0)],
  ])('is not sent when its export is %s, and nothing is noted', async (_, zip) => {
    w.zip = zip
    expect((await run()).spaces).toMatchObject([{ kind: 'failed' }])
    expect(w.imports).toEqual([])
    expect(w.record.spaces).toEqual({})
  })

  it('without pages is passed over', async () => {
    w.local.S1 = {}
    expect((await run()).spaces).toMatchObject([{ kind: 'copied', pages: 0 }])
    expect(w.imports).toEqual([])
  })

  it('over the limit is not sent, and the next one is', async () => {
    w.local.S2 = { 'C.md': 'c' }
    w.local.S1 = { 'A.md': 'x'.repeat(1001) }
    const r = await run({ spaces: [S1, { id: 'S2', name: 'Two' }] })
    expect(r.spaces).toMatchObject([{ kind: 'tooLarge', limit: 1000 }, { kind: 'copied' }])
    expect(w.imports).toEqual(['From this device/Two'])
  })

  it.each([
    [507, 'quota_exceeded', true],
    [413, 'file_too_large', false],
    [422, 'content_refused', false],
  ])('refused (%s %s) leaves the record as it was, and names what was not sent', async (status, code, ends) => {
    w.local.S2 = { 'C.md': 'c' }
    w.fail.import = () => {
      throw refused(status, code)
    }
    const r = await run({ spaces: [S1, { id: 'S2', name: 'Two' }] })
    expect(r.spaces).toMatchObject([{ kind: 'failed' }, { kind: ends ? 'notSent' : 'copied' }])
    expect(w.record.spaces.S1).toBeUndefined()
  })

  it('waits when the server asks to', async () => {
    w.fail.import = () => {
      throw refused(429, 'rate_limited', 7)
    }
    expect((await run()).spaces).toMatchObject([{ kind: 'copied' }])
    expect(w.waited).toEqual([7000])
    expect(inFolder('From this device/Notes')).toBe(2)
  })

  it('names what the export lacks by its own name', async () => {
    w.local.S1!['NOT-INCLUDED.txt'] =
      'These could not be included:\n以下附件未能包含在内：\n\nA.md: assets/1/film.mp4\n'
    expect((await run()).spaces).toMatchObject([{ skipped: ['A.md: assets/1/film.mp4'], more: 0 }])
  })
})

describe('an answer that never came', () => {
  it('is looked for in the folder, and never sent again', async () => {
    w.arrivesAfter = 1
    w.fail.imported = () => {
      throw lost('unknown')
    }
    expect((await run()).spaces).toMatchObject([{ kind: 'copied', pages: 2 }])
    expect(w.imports).toHaveLength(1)
    expect(w.record.spaces.S1!.state).toBe('done')
  })

  it('is asked for again with its id: the answer comes, with what was left out, and nothing is made twice', async () => {
    let lostTimes = 1
    const p = ports()
    const importOf = p.server.importer
    const answers = new Map<string, number>()
    p.server.importer = () => {
      const { request, send } = importOf()
      const key = `run ${answers.size}`
      answers.set(key, 0)
      let made: Awaited<ReturnType<typeof send>> | undefined
      const counted: typeof send = async (...a) => {
        answers.set(key, answers.get(key)! + 1)
        made ??= { ...(await send(...a)), skipped: [{ path: 'x.docx', reason: 'r' }] }
        if (lostTimes-- > 0) throw lost('unknown')
        return made
      }
      return { request, send: counted }
    }
    const r = await copyToAccount(p, w.record, { spaces: [S1], todos: false })
    expect(r.spaces).toMatchObject([{ kind: 'copied', pages: 2, skipped: ['x.docx'], doubled: false }])
    expect(w.imports).toHaveLength(1)
    expect([...answers.values()]).toEqual([2])
    expect(w.waited).toEqual([1000])
  })

  // The web view itself sends a request again when a used connection closes before the answer, and says nothing of it.
  it.each(['answered', 'lost'])('that the web view sent twice is told (%s)', async (how) => {
    w.fail.imported = () => {
      for (const p of [...w.pages.keys()]) w.pages.set(p.replace(/\.md$/, ' 2.md'), 'again')
      if (how === 'lost') throw lost('unknown')
    }
    expect((await run()).spaces).toMatchObject([
      { kind: 'copied', pages: 2, folder: 'From this device/Notes', doubled: true },
    ])
    expect(w.record.spaces.S1).toMatchObject({ state: 'done', pages: 2, copied: 4 })
  })

  it('stays open while the server says nothing, and ends the run; nothing is sent again before it does', async () => {
    w.local.S2 = { 'C.md': 'c' }
    w.arrivesAfter = 99
    w.shown = 1
    w.fail.imported = () => {
      throw lost('unknown')
    }
    const p = ports()
    p.server.probe = async () => {
      throw lost('unknown')
    }
    const both = { spaces: [S1, { id: 'S2', name: 'Two' }], todos: false }
    const r = await copyToAccount(p, w.record, both)
    expect(r.spaces).toMatchObject([{ kind: 'unknown', folder: 'From this device/Notes' }, { kind: 'notSent' }])
    expect(w.record.spaces.S1!.state).toBe('sending')
    const still = await copyToAccount(p, w.record, both)
    expect(still.spaces).toMatchObject([{ kind: 'unknown', folder: 'From this device/Notes' }, { kind: 'notSent' }])
    expect(w.record.spaces.S1!.state).toBe('sending')
    expect(w.imports).toHaveLength(1)
    // Then it does, once all of it is there.
    expect((await run()).spaces).toMatchObject([{ kind: 'copied', pages: 2, folder: 'From this device/Notes' }])
    expect(w.imports).toHaveLength(1)
    expect(w.pages.size).toBe(2)
  })

  it('is not judged by a part that is there while the server is at work', async () => {
    w.arrivesAfter = 99
    w.shown = 1
    w.fail.imported = () => {
      throw lost('unknown')
    }
    expect((await run()).spaces).toMatchObject([{ kind: 'copied', pages: 2 }])
    expect(w.record.spaces.S1).toMatchObject({ state: 'done', copied: 2 })
  })

  it('and nothing in the folder once it has ended: it was not made', async () => {
    w.arrivesAfter = 99
    w.fail.imported = () => {
      pending = undefined
      throw lost('unknown')
    }
    expect((await run()).spaces).toMatchObject([{ kind: 'failed' }])
    expect(w.record.spaces.S1).toBeUndefined()
  })

  it.each([
    ['with attachments', { 'A.md': 'a', 'assets/1/x.png': 'x' }, true],
    ['without any', { 'A.md': 'a' }, false],
  ])('says that attachments may be missing, of a space %s', async (_, files, unsure) => {
    w.local.S1 = files as Record<string, string>
    w.fail.imported = () => {
      throw lost('unknown')
    }
    expect((await run()).spaces).toMatchObject([{ kind: 'copied', pages: 1, unsure }])
    expect(w.record.spaces.S1!.skipped).toBe(unsure ? undefined : 0)
  })

  it('that was not sent changes nothing', async () => {
    w.fail.import = () => {
      throw lost('notSent')
    }
    expect((await run()).spaces).toMatchObject([{ kind: 'failed' }])
    expect(w.record.spaces).toEqual({})
  })
})

// The app is killed at every step there is; then the person opens the copy again, which reads the folders first, and
// copies what is still open.
describe.each(['plan', 'export', 'tree', 'note', 'noted', 'import', 'imported'])('killed at %s', (at) => {
  it('ends with every page in the account once, or says where the first copy is', async () => {
    const p = ports()
    let dead = false
    w.fail[at] = () => {
      dead = true
      kill()
    }
    // After the kill nothing of the run reaches anything.
    const guard = <T extends object>(o: T): T =>
      new Proxy(o, {
        get: (t, k) => {
          const f = (t as Record<PropertyKey, unknown>)[k]
          return typeof f !== 'function'
            ? f
            : (...a: unknown[]) => (dead ? new Promise(() => {}) : (f as (...a: unknown[]) => unknown)(...a))
        },
      })
    const first = copyToAccount({ ...p, device: guard(p.device), server: guard(p.server) }, w.record, {
      spaces: [S1],
      todos: false,
    })
    await Promise.race([first.catch(() => undefined), new Promise((r) => setTimeout(r, 20))])
    expect(dead).toBe(true)

    const was = w.record.spaces.S1
    const is = was && (await outcome(ports(), was))
    if (at === 'imported') expect(is).toMatchObject({ state: 'done', copied: 2 })
    else expect(is ?? null).toBeNull()
    // Whether that could be noted or not.
    await run()
    expect(w.pages.size).toBe(2)
    expect(w.record.spaces.S1!.state).toBe('done')
    expect(new Set(w.imports).size).toBe(w.imports.length)
  })
})

// The app is killed at every step there is, of the to-dos too, and what the record says was chosen goes on by itself.
describe.each([
  ...['plan', 'export', 'tree', 'importer', 'import', 'imported', 'page', 'pages', 'todos'],
  ...['pageTodo', 'pageTodoMade', 'todo', 'todoMade'],
  ...[1, 2, 3, 4, 5, 6, 7].flatMap((n) => [`note ${n}`, `noted ${n}`]),
])('killed at %s, a copy that goes on', (at) => {
  it('has every page and to-do in the account once, and nothing is open then', async () => {
    const [name, times = '1'] = at.split(' ')
    const S2 = { id: 'S2', name: 'Two' }
    w.local.S2 = { 'C.md': 'c' }
    w.localTodos = [onPage('1', 'sub/B.md'), todo('2')]
    let left = Number(times)
    let dead = false
    const strike = () => {
      if (--left > 0) return void (w.fail[name!] = strike)
      dead = true
      kill()
    }
    w.fail[name!] = strike
    const p = ports()
    const guard = <T extends object>(o: T): T =>
      new Proxy(o, {
        get: (t, k) => {
          const f = (t as Record<PropertyKey, unknown>)[k]
          return typeof f !== 'function'
            ? f
            : (...a: unknown[]) => (dead ? new Promise(() => {}) : (f as (...a: unknown[]) => unknown)(...a))
        },
      })
    w.record = begun(w.record, { spaces: [S1, S2], todos: true })
    const first = copyToAccount({ ...p, device: guard(p.device), server: guard(p.server) }, w.record, {
      spaces: [S1, S2],
      todos: true,
    })
    await Promise.race([first.catch(() => undefined), new Promise((r) => setTimeout(r, 30))])
    w.fail = {}
    if (w.record.chosen) {
      const { spaces, todos } = w.record.chosen
      await copyToAccount(ports(), w.record, { spaces: [S1, S2].filter((s) => spaces.includes(s.id)), todos })
    }
    expect(w.record.chosen).toBeUndefined()
    expect([...w.pages.keys()].map((f) => f.split('/').pop()).sort()).toEqual(['A.md', 'B.md', 'C.md'])
    expect(w.todos).toHaveLength(2)
    expect(w.record).toMatchObject({ asked: true, spaces: { S1: { state: 'done' }, S2: { state: 'done' } } })
  })
})

describe('what was chosen', () => {
  const S2 = { id: 'S2', name: 'Two' }
  const both = { spaces: [S1, S2], todos: true }
  const go = (choice = both) => {
    w.record = begun(w.record, choice)
    return run(choice)
  }
  beforeEach(() => {
    w.local.S2 = { 'C.md': 'c' }
    w.localTodos = [todo('1')]
  })

  it('stays open as far as a lost connection left it', async () => {
    w.fail.import = () => {
      throw lost('notSent')
    }
    w.fail.todos = () => {
      throw lost('notSent')
    }
    await go()
    expect(w.record.chosen).toEqual({ spaces: ['S1', 'S2'], todos: true })
    await go()
    expect(w.record.chosen).toBeUndefined()
  })

  it.each([
    [507, 'quota_exceeded'],
    [403, 'forbidden'],
  ])('is not to go on by itself after a refusal (%i)', async (status, code) => {
    w.fail.import = () => {
      throw refused(status, code)
    }
    await go()
    expect(w.record.chosen).toEqual({ spaces: ['S1', 'S2'], todos: false, stopped: true })
  })

  it('is settled by an answer that would be the same again', async () => {
    w.local.S1 = { 'A.md': 'a'.repeat(2000) }
    await go()
    expect(w.record.chosen).toBeUndefined()
  })

  it('that had arrived is not said to be an earlier one when it goes on by itself', async () => {
    await run()
    w.record.spaces.S1 = { ...w.record.spaces.S1!, state: 'sending' }
    const [r] = (await run({ resumed: true })).spaces
    expect(r).toMatchObject({ kind: 'copied', pages: 2 })
    expect(r).not.toHaveProperty('before', true)
    expect(w.imports).toHaveLength(1)
  })
})

describe('an attempt that was interrupted', () => {
  const sent = { state: 'sending' as const, folder: 'F/N', request: 'r', pages: 2, at: 'x', used: ['F/N'] }
  const has = (...paths: string[]) => paths.forEach((p) => w.pages.set(`F/N/${p}`, 'x'))

  it('is all, a part, or nothing, as its folder says once the import has ended', async () => {
    expect(await outcome(ports(), sent)).toBeNull()
    has('a.md')
    expect(await outcome(ports(), sent)).toEqual({ ...sent, request: undefined, state: 'partial', copied: 1 })
    has('s/b.md')
    expect(await outcome(ports(), sent)).toMatchObject({ state: 'done', copied: 2 })
  })

  it('is waited for while the server is at work, whatever the folder has', async () => {
    has('a.md')
    pending = { looks: 99, request: 'r', make: () => has('b.md') }
    expect(await outcome(ports(), sent)).toMatchObject({ state: 'done' })
    // All are there, and are taken back as it fails.
    pending = { looks: 99, request: 'r', make: () => w.pages.clear() }
    expect(await outcome(ports(), sent)).toBeNull()
  })

  it.each([
    [403, 'read_only'],
    [507, 'quota_exceeded'],
    [500, 'internal'],
    [404, 'not_found'],
  ])('is not judged where the server refuses to look (%s)', async (status, code) => {
    has('a.md', 'b.md')
    w.fail.probe = () => {
      throw refused(status, code)
    }
    await expect(outcome(ports(), sent)).rejects.toMatchObject({ status })
    w.fail.probe = () => {
      throw refused(status, code)
    }
    w.record.spaces.S1 = sent
    w.local.S2 = { 'C.md': 'c' }
    // All of it may be there: it is not said that it was not copied.
    const ends = status !== 404
    expect((await run({ spaces: [S1, { id: 'S2', name: 'Two' }] })).spaces).toMatchObject([
      { kind: 'unknown', folder: 'F/N' },
      { kind: ends ? 'notSent' : 'copied' },
    ])
    expect(w.imports).toEqual(ends ? [] : ['From this device/Two'])
    expect(w.record.spaces.S1).toEqual(sent)
  })

  it('that is whole by the time of the press is not copied again, and is said to be the earlier one', async () => {
    w.record.spaces.S1 = sent
    has('a.md', 'b.md')
    expect((await run()).spaces).toMatchObject([
      { kind: 'copied', pages: 2, folder: 'F/N', unsure: true, before: true },
    ])
    expect(w.imports).toEqual([])
    expect(w.record.spaces.S1).toMatchObject({ state: 'done', copied: 2 })
  })

  it('that came to a part is copied again, and the part is named', async () => {
    w.record.spaces.S1 = sent
    has('a.md')
    expect((await run()).spaces).toMatchObject([{ kind: 'copied', folder: 'From this device/Notes', part: 'F/N' }])
    expect(w.record.spaces.S1!.used).toEqual(['F/N', 'From this device/Notes'])
  })

  it('that arrives after all is named', async () => {
    w.record.spaces.S1 = sent
    w.fail.imported = () => has('a.md', 'b.md')
    expect((await run()).spaces).toMatchObject([{ kind: 'copied', twice: 'F/N' }])
  })

  it('is noted only where there is no later one', () => {
    const is = { ...sent, state: 'done' as const }
    const now = (over: object): Handover => ({ asked: true, spaces: { S1: { ...sent, ...over } } })
    expect(withOutcome(now({}), 'S1', sent, is).spaces.S1).toBe(is)
    for (const over of [{ folder: 'F/N (2)' }, { state: 'done' }]) {
      const later = now(over)
      expect(withOutcome(later, 'S1', sent, is)).toBe(later)
    }
  })
})

describe('the folder', () => {
  it('is never one that is there or was sent to, whatever the case', () => {
    const tree = treeOf(['from this device/notes/a.md'])
    expect(newFolder('From this device/Notes', tree, ['From this device/NOTES (2)'])).toBe('From this device/Notes (3)')
  })

  it('has a name that a folder may have', () => {
    expect(folderOf('a/b: "c"?', 'ID')).toBe('a-b- -c--')
    expect(folderOf('...x. ', 'ID')).toBe('x')
    expect(folderOf('Read.md', 'ID')).toBe('Read-md')
    expect(folderOf('. .', 'ID')).toBe('ID')
    expect(folderOf('字'.repeat(90), 'ID')).toBe('ID')
  })

  it('is another for a second copy, with what was written since', async () => {
    await run()
    w.local.S1!['C.md'] = 'c'
    await run()
    expect(inFolder('From this device/Notes')).toBe(2)
    expect(inFolder('From this device/Notes (2)')).toBe(3)
  })
})

it('asks little for a thousand pages', async () => {
  w.maxImport = 1e8
  w.local.S1 = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`f${i % 40}/${i}.md`, '']))
  expect((await run()).spaces).toMatchObject([{ kind: 'copied', pages: 1000 }])
  expect(w.asked.tree).toBe(2)
  expect(w.imports).toHaveLength(1)
})

describe('to-dos', () => {
  const todos = { spaces: [], todos: true }

  it('are made once, however often they are copied', async () => {
    w.localTodos = [todo('aaaaaaaaaaaa1'), todo('bbbbbbbbbbbb1')]
    w.fail.todoMade = () => {
      throw lost('unknown')
    }
    const r = await run(todos)
    expect(r.todos).toMatchObject({ copied: 0, left: ['T aaaaaaaaaaaa1', 'T bbbbbbbbbbbb1'] })
    expect(w.record.todos!.state).toBe('sending')
    expect((await run(todos)).todos).toMatchObject({ copied: 2, left: [] })
    expect((await run(todos)).todos).toMatchObject({ copied: 2 })
    expect(w.todos).toHaveLength(2)
    expect(w.record.todos).toMatchObject({ state: 'done', copied: 2 })
    expect(w.asked.todo).toBe(3 - 1)
  })

  it('have other ids for another account', async () => {
    w.localTodos = [todo('aaaaaaaaaaaa1')]
    await run(todos, 'ann')
    await run(todos, 'bo')
    expect(new Set(w.todos.map((t) => t.id)).size).toBe(2)
    expect(w.todos.every((t) => /^a{12}[0-9a-f]{6}$/.test(t.id))).toBe(true)
  })

  it('of a page are on its copy, once', async () => {
    w.localTodos = [onPage('1', 'sub/B.md')]
    await run({ todos: true })
    await run(todos)
    expect(w.todos).toMatchObject([{ page: 'From this device/Notes/sub/B.md', title: '' }])
  })

  it('of a page are not made again when the page has another name, or its space was copied again', async () => {
    w.localTodos = [onPage('1', 'sub/B.md')]
    await run({ todos: true })
    expect(Object.values(w.record.todos!.pages!)).toEqual([w.todos[0]!.id])
    w.pages.set('From this device/Notes/sub/B.md', 'Renamed')
    expect((await run(todos)).todos).toMatchObject({ copied: 1, left: [] })
    expect((await run({ todos: true })).todos).toMatchObject({ copied: 1, left: [] })
    expect(w.todos).toHaveLength(1)
    // One that was deleted in the account comes back.
    w.todos = []
    await run(todos)
    expect(w.todos).toHaveLength(1)
  })

  it('of a page whose answer was lost is known by its page, and noted then', async () => {
    w.localTodos = [onPage('1', 'sub/B.md')]
    w.fail.pageTodoMade = () => {
      throw lost('unknown')
    }
    await run({ todos: true })
    expect(w.record.todos!.pages).toBeUndefined()
    await run(todos)
    expect(Object.values(w.record.todos!.pages!)).toEqual([w.todos[0]!.id])
    expect(w.todos).toHaveLength(1)
  })

  it('of a page that is not copied, or not certain, stand alone with its title', async () => {
    w.localTodos = [onPage('1', 'sub/B.md'), onPage('2', 'A.md')]
    await run(todos)
    expect(w.todos).toMatchObject([
      { page: null, title: 'B' },
      { page: null, title: 'A' },
    ])
    w.todos = []
    w.local.S1!['A 2.md'] = 'other'
    await run({ todos: true })
    expect(w.todos).toMatchObject([{ page: 'From this device/Notes/sub/B.md' }, { page: null, title: 'A' }])
  })

  it('of a page without a title are on its copy, which is told from others by its first line', async () => {
    w.local.S1 = { 'untitled.md': 'Buy milk', 'untitled 2.md': 'Call Ann', 'Call Ann.md': 'x' }
    // (Its space was closed, so what is noted of the first one is what it said earlier.)
    w.localTodos = [
      onPage('1', 'untitled.md', { pageTitle: 'Buy' }),
      onPage('2', 'untitled 2.md', { pageTitle: 'Call Ann' }),
      onPage('3', 'Call Ann.md'),
    ]
    await run({ todos: true })
    expect(w.todos.map((t) => t.page)).toEqual(
      ['untitled.md', 'untitled 2.md', 'Call Ann.md'].map((f) => `From this device/Notes/${f}`),
    )
  })

  it('that stood alone are not made again once their page is copied', async () => {
    w.localTodos = [onPage('1', 'A.md')]
    await run(todos)
    await run({ todos: true })
    expect(w.todos).toHaveLength(1)
  })

  it('keep a time that is to come, and not one that has passed', async () => {
    w.localTodos = [
      todo('1', { remindAt: '2026-12-28T08:00:00Z', tz: 'Asia/Tokyo' }),
      todo('2', { remindAt: '2026-12-26T08:00:00Z' }),
    ]
    await run(todos)
    expect(w.todos).toMatchObject([
      { remindAt: '2026-12-28T08:00:00Z', tz: 'Asia/Tokyo', email: true },
      { remindAt: null },
    ])
  })

  it('keep how they repeat, also from a time that has passed', async () => {
    const repeat = {
      unit: 'month' as const,
      every: 1,
      until: null,
      from: '2026-10-31T09:00',
      moved: '2026-11-30T09:00',
    }
    w.localTodos = [
      todo('1', { remindAt: '2026-12-26T08:00:00Z', tz: 'UTC', repeat }),
      onPage('2', 'A.md', { remindAt: '2026-12-31T09:00:00Z', tz: 'UTC', repeat }),
    ]
    await run({ todos: true })
    expect(w.todos).toMatchObject([
      { remindAt: '2026-12-26T08:00:00Z', repeat, passed: true },
      { remindAt: '2026-12-31T09:00:00Z', repeat, passed: true },
    ])
  })

  it('stop at a full list, and are named', async () => {
    w.localTodos = [todo('1'), todo('2'), todo('3')]
    w.fail.todoMade = () => {
      w.fail.todo = () => {
        throw refused(409, 'todos_full')
      }
    }
    const r = await run(todos)
    expect(r.todos).toMatchObject({ copied: 1, left: ['T 2', 'T 3'] })
    expect(w.record.todos).toMatchObject({ state: 'done', copied: 1 })
  })

  it('wait when there are too many in a minute', async () => {
    w.localTodos = [todo('1')]
    w.fail.todo = () => {
      throw refused(429, 'rate_limited', 30)
    }
    expect((await run(todos)).todos).toMatchObject({ copied: 1 })
    expect(w.waited).toEqual([30_000])
  })
})

describe('the list of a zip', () => {
  it('is read, and its texts, also deflated ones', async () => {
    const zip = new Blob([makeZip({ 'a.md': 'one', 'dir/b.txt': '二' })])
    const list = (await zipEntries(zip))!
    expect(list.map((f) => f.name)).toEqual(['a.md', 'dir/b.txt'])
    expect(await zipText(zip, list[1]!)).toBe('二')
  })
})
