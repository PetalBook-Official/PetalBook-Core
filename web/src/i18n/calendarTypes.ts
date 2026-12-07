// The shape of the words of the calendar and the timeline (see calendar/): the Chinese ones with their literals
// widened, so the English file must have exactly the same keys.

import type { calendarZhCN } from './calendar/zh-CN.ts'
import type { Widen } from './types.ts'

export type CalendarMessages = Widen<typeof calendarZhCN>
