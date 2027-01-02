import type { HistoryItem } from '@/api/types'
import { tgu } from '@/i18n/guests'

// Who made a version, as it is shown. The name of a version that somebody without an account wrote is the server's word.
export const authorOf = (item: Pick<HistoryItem, 'via' | 'author'>): string =>
  item.via === 'link' ? tgu.author : item.author
