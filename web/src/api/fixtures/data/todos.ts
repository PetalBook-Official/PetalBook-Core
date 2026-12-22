// To-dos with reminders (docs/api.md, "To-dos"): each person's own list. A demo person has the kinds of row the list tells
// apart: overdue, today, upcoming, with no time, done, one the person can no longer open, one whose page was deleted, and
// one that has no page. The pages are those of the schedule folder (data/schedule.ts).

import type { Todo } from '../../types.ts'
import { browserZone, endOfDay, zonedInstant, partsOf } from '../../../lib/zonedTime.ts'

// A to-do as the server keeps it: the owner, and the organization of its space when it has one (for the list's filter).
export interface TodoRec extends Todo {
  owner: string
  tenant?: string
}

export interface TodoStore {
  rows: TodoRec[]
  // `todos.email` in effect by space id ('' for the site, for a to-do with no page); a missing one is on.
  emailAllowed: Record<string, boolean>
  // Who turned it off where it is off ('organization' when not said; the site for ''); 'unknown' leaves the field out, as an older server does.
  emailOffBy: Record<string, 'site' | 'organization' | 'unknown'>
}

export const createTodos = (): TodoStore => ({ rows: [], emailAllowed: {}, emailOffBy: {} })

const HOUR = 3_600_000
const DAY = 24 * HOUR

// The demo's to-dos, for the person who is signed in. `space` is the space of the schedule folder.
export function seedTodos(
  s: TodoStore,
  user: string,
  space: { id: string; name: string; tenant?: string },
  now: number,
  zone: string = browserZone(),
): void {
  const at = (ms: number) => new Date(Math.floor(ms / 60_000) * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
  // 9:00 of the day `days` from today, in the zone.
  const morning = (days: number) => {
    const p = partsOf(now, zone)
    const d = new Date(Date.UTC(p.y, p.m - 1, p.d + days))
    return zonedInstant(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 9, 0, zone)
  }
  // Later today, whatever the hour: two hours on, but not past midnight.
  const today = Math.min(now + 2 * HOUR, endOfDay(now, zone) - 60_000)
  const tz = zone
  let n = 0
  const make = (rec: Partial<TodoRec> & Pick<TodoRec, 'title'>) => {
    n++
    const row: TodoRec = {
      id: `01FTODO${String(n).padStart(3, '0')}`,
      space: { id: space.id, name: space.name },
      page: null,
      pageTitle: null,
      access: 'ok',
      remindAt: null,
      tz,
      email: true,
      emailAllowed: true,
      repeat: null,
      done: null,
      firedAt: null,
      late: false,
      rev: 1,
      created: at(now - 3 * DAY),
      updated: at(now - 3 * DAY),
      owner: user,
      tenant: space.tenant,
      ...rec,
    }
    s.rows.push(row)
    return row
  }
  const onPage = (n: number, title: string) => ({ page: `01FXPLAN${String(n).padStart(2, '0')}`, pageTitle: title })
  make({
    title: '',
    ...onPage(4, '交水电费'),
    remindAt: at(morning(-1)),
    firedAt: at(morning(-1)),
  })
  make({ title: '', ...onPage(5, '牙医复诊'), remindAt: at(today), email: false })
  make({ title: '', ...onPage(9, '年终总结'), remindAt: at(morning(3)) })
  make({ title: '', ...onPage(14, '想去的展览') })
  make({
    title: '',
    ...onPage(2, '整理照片'),
    remindAt: at(morning(-2)),
    firedAt: at(morning(-2)),
    done: at(now - DAY),
  })
  // The person lost access to the space, then to this to-do's page: nothing but the person's own text is left.
  make({ title: '', space: null, access: 'lost', remindAt: at(morning(1)) })
  make({ title: '旧年度计划', access: 'gone', remindAt: at(morning(2)) })
  // No page at all: typed straight into the list.
  make({ title: '给外婆买药', space: null, remindAt: at(morning(1) - HOUR) })
}
