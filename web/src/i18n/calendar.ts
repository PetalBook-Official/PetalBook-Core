// The words of the calendar and the timeline of a view, in the language of the page. Imported only by those, which
// load on demand: the main bundle does not carry them.

import { calendarEn } from './calendar/en-US.ts'
import { calendarZhCN } from './calendar/zh-CN.ts'
import type { CalendarMessages } from './calendarTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { CalendarMessages }
export const tcal: CalendarMessages = pick({ 'en-US': calendarEn, 'zh-CN': calendarZhCN, 'zh-TW': zhTW.calendarZhTW })
