// The history of pages in the fixtures: who saved what, when. A page has the versions given to `recordVersions`; one
// that was given none has a single version, the page as it is.

import type { PageMeta } from '../../types.ts'
import { hash } from '../kit.ts'
import type { SpaceData, StoredPage, VersionRec } from './model.ts'

export interface VersionSpec {
  author: string
  // Minutes before `now`.
  ago: number
  body: string
  title?: string
  change?: VersionRec['change']
  via?: VersionRec['via']
}

// Gives a page versions, oldest first, and makes the page the last of them. `path` is the page's path.
export function recordVersions(space: SpaceData, page: StoredPage, now: number, specs: VersionSpec[]): void {
  const path = page.folder ? `${page.folder}/${page.file}` : page.file
  const recs = specs.map((v, i): VersionRec => {
    const meta: PageMeta = { ...page.meta, ...(v.title ? { title: v.title } : {}) }
    return {
      commit: hash(`${page.id}:${i}:${v.author}:${v.body}`).slice(0, 40),
      time: now - v.ago * 60_000,
      author: v.author,
      change: v.change ?? (i === 0 ? 'add' : 'edit'),
      ...(v.via ? { via: v.via } : {}),
      path,
      meta,
      body: v.body,
    }
  })
  ;(space.versions ??= {})[page.id] = recs
  const last = recs[recs.length - 1]
  if (last) {
    page.body = last.body
    page.meta = { ...last.meta }
    page.editor = { name: last.author, at: last.time }
    page.updated = last.time
  }
}

export const SHARED_PAGE_ID = '01FXMEETNG'

// A page of a shared space that several people have worked on, with edits that overlap: the first writes the notes,
// the second adds an item and rewords a sentence, the third removes a line and adds a paragraph, and the first edits
// a line the others wrote. Returns the page.
export function seedSharedPage(space: SpaceData, now: number, [ana, ben, cyd]: [string, string, string]): StoredPage {
  const page: StoredPage = {
    id: SHARED_PAGE_ID,
    folder: '',
    file: '周会纪要.md',
    meta: { id: SHARED_PAGE_ID, title: '周会纪要', created: '2026-11-30' },
    body: '',
    updated: now,
  }
  const v1 = '# 周会纪要\n\n本周先把首页改版做完，然后再看搜索。\n\n- 首页改版\n- 搜索排序\n'
  const v2 = '# 周会纪要\n\n本周先把首页改版做完，然后再看搜索的排序问题。\n\n- 首页改版\n- 搜索排序\n- 附件上传\n'
  const v3 =
    '# 周会纪要\n\n本周先把首页改版做完，然后再看搜索的排序问题。\n\n- 首页改版\n- 附件上传\n\n下周二评审，请大家提前把意见写在这里。\n'
  const v4 =
    '# 周会纪要\n\n本周先把首页改版做完，然后再看搜索的排序问题，不要拖到下周。\n\n- 首页改版\n- 附件上传：先做图片\n\n下周二评审，请大家提前把意见写在这里。\n'
  recordVersions(space, page, now, [
    { author: ana, ago: 3 * 24 * 60, body: v1 },
    { author: ben, ago: 2 * 24 * 60, body: v2 },
    { author: cyd, ago: 26 * 60, body: v3 },
    { author: ana, ago: 25, body: v4, via: 'mcp' },
  ])
  space.pages.push(page)
  return page
}
