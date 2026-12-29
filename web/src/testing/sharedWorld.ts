// A stand-in for all that saving a shared item touches: a server (or an app's engine) with pages and a drop area, and
// the device's journal. It can end the app before or after any one step that changes something. For tests only.

import { ApiError } from '@/api/client'
import type { CreatePageInput, DropInput, DropItem, Page, SpaceInfo } from '@/api/types'
import type { WriteId } from '@/api/writeIds'
import { madePages, noteMadePages, readJournal, removeJournal, writeJournal, type SaveDeps } from '@/lib/sharedSaver'
import type { Places } from '@/lib/shareTo'
import type { SharedItem } from '@/lib/shell'

export class Dead extends Error {}

export const space = (id: string, more: Partial<SpaceInfo> = {}): SpaceInfo => ({
  id,
  name: id,
  role: 'owner',
  permissions: ['read', 'write'],
  personal: id === 'mine',
  inbox: 'inbox',
  ...more,
})

export const gone = (status: number, code: string, lost?: ApiError['lost']) => {
  const e = new ApiError(status, code as never, code)
  e.lost = lost
  return e
}
const noNetwork = () => gone(0, 'network', 'notSent')

interface Stored {
  id: string
  space: string
  folder: string
  body: string
  rev: number
  created: number
}

export class World {
  pages: Stored[] = []
  // What was uploaded, by page: the name is made of what is in it.
  assets = new Set<string>()
  drop: (DropInput | { kind: 'file'; name: string; size: number; text: string; key: string })[] = []
  outbox: SharedItem[] = []
  folders = ['inbox', 'Trips']
  spaces = [space('mine'), space('team', { personal: false })]
  dropHere: Places['drop'] = { maxFile: 100 << 20, days: 7 }
  maxFile = 10 << 20
  online = true
  onDevice = false
  instance = 'run-1'
  clock = Date.parse('2026-12-28T10:00:00Z')
  // The server's memory of write ids.
  writes = new Map<string, string>()
  // How many steps that change something there have been, and at which the app is ended.
  steps = 0
  end: { at: number; after: boolean } | null = null
  dead = false
  bytes = new Map<string, string>()
  // What the next call of a kind fails with.
  fail: Partial<Record<string, ApiError[]>> = {}
  calls: string[] = []
  stopped = false

  share(item: Partial<SharedItem> & { id: string }): SharedItem {
    const full: SharedItem = { at: this.clock, checked: false, files: [], ...item }
    this.outbox.push(full)
    return full
  }

  // The app starts again, soon or so much later that the server has forgotten.
  restart(later = false) {
    this.dead = false
    this.end = null
    if (later) {
      this.clock += 60 * 60_000
      this.instance = `${this.instance}+`
      this.writes.clear()
    } else this.clock += 1000
  }

  private step<T>(work: () => T): T {
    if (this.dead) throw new Dead()
    const at = this.steps++
    if (this.end?.at === at && !this.end.after) {
      this.dead = true
      throw new Dead()
    }
    const done = work()
    if (this.end?.at === at) {
      this.dead = true
      throw new Dead()
    }
    return done
  }
  private reached(name: string) {
    if (this.dead) throw new Dead()
    this.calls.push(name)
    const e = this.fail[name]?.shift()
    if (e) throw e
    if (!this.online && !this.onDevice) throw noNetwork()
  }
  // The drop area is the server's alone.
  private server(name: string) {
    this.reached(name)
    if (!this.online) throw noNetwork()
  }

  private page(id: string): Page {
    const p = this.pages.find((x) => x.id === id)
    if (!p) throw gone(404, 'not_found')
    return {
      id,
      path: `${p.folder}/${id}.md`,
      folder: p.folder,
      rev: String(p.rev),
      meta: {},
      body: p.body,
      updated: '',
    }
  }

  deps(): SaveDeps {
    return {
      read: readJournal,
      write: (id, j) => this.step(() => writeJournal(id, j)),
      remove: (id) => this.step(() => removeJournal(id)),
      made: madePages,
      noteMade: (pages) => this.step(() => noteMadePages(pages)),
      done: async (id) =>
        this.step(() => {
          this.outbox = this.outbox.filter((x) => x.id !== id)
          return true
        }),
      places: () => ({ drop: this.dropHere, spaces: this.spaces, maxFile: this.maxFile }),
      stopped: () => this.stopped,
      file: async (item, file) => {
        if (this.dead) throw new Dead()
        const text = this.bytes.get(`${item.id}/${file.n}`) ?? `bytes of ${item.id}/${file.n}`
        return new Blob([text.padEnd(file.size, '.')], { type: file.type })
      },
      // A picture is made smaller: the same bytes from the same.
      prepare: async (file) => ({ blob: file, name: file.name.replace(/\.\w+$/, '.webp') }),
      dropByKeys: async (keys) => {
        this.server('dropByKeys')
        return this.drop.filter((x) => keys.includes(x.key!)) as unknown as DropItem[]
      },
      dropAdd: async (input) => {
        this.server('dropAdd')
        return this.step(() => {
          // (With a key that is there: that item, whatever was sent.)
          if (!this.drop.some((x) => x.key === input.key)) this.drop.push(input)
          return this.drop.find((x) => x.key === input.key) as unknown as DropItem
        })
      },
      dropUpload: async (file, name, key) => {
        this.server('dropUpload')
        const text = await file.text()
        this.step(() => {
          if (!this.drop.some((x) => x.key === key))
            this.drop.push({ kind: 'file', name, size: file.size, text: text.replace(/\.+$/, ''), key })
        })
      },
      reach: async () => {
        if (this.dead) throw new Dead()
      },
      folders: async () => {
        this.reached('folders')
        return this.folders
      },
      pages: async (at, folder) => {
        this.reached('pages')
        return this.pages
          .filter((p) => p.space === at && p.folder === folder)
          .reverse()
          .map((p) => ({
            id: p.id,
            path: '',
            folder,
            source: [],
            label: '',
            untitled: true,
            created: new Date(p.created).toISOString(),
            updated: new Date(p.created).toISOString(),
          }))
      },
      getPage: async (_, id) => {
        this.reached('getPage')
        return this.page(id)
      },
      createPage: async (at: string, input: CreatePageInput, write: WriteId) => {
        this.reached('createPage')
        return this.step(() => {
          let id = this.writes.get(write.id)
          if (!id) {
            id = `page-${this.pages.length + 1}`
            const folder = input.folder ?? ''
            this.pages.push({ id, space: at, folder, body: input.body ?? '', rev: 1, created: this.clock })
            this.writes.set(write.id, id)
          }
          return this.page(id)
        })
      },
      savePage: async (_, page, body) => {
        this.reached('savePage')
        this.step(() => {
          const p = this.pages.find((x) => x.id === page.id)
          if (!p) throw gone(404, 'not_found')
          if (String(p.rev) !== page.rev) throw gone(409, 'conflict')
          p.body = body
          p.rev++
        })
      },
      upload: async (_, page, file, name) => {
        this.reached('upload')
        const text = await file.text()
        this.page(page)
        const path = `/assets/${name.replace(/\.\w+$/, '')}-${text.length}-${text.slice(0, 24).replace(/\W+/g, '-')}`
        return this.step(() => {
          this.assets.add(`${page} ${path}`)
          return { path }
        })
      },
      instance: () => this.instance,
      onDevice: () => this.onDevice,
      now: () => this.clock,
    }
  }
}
