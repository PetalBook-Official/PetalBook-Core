// The usage overview's names and words for the shared parts of the statistics pages (components/stats).

import type { UsageClient, UsagePeriod, UsageVersion } from '@/api/types'
import { absoluteDay } from '@/components/admin/home/format'
import type { ChangeWords } from '@/components/stats/change'
import { tov } from '@/i18n/usageOverview'
import { clientIdName } from '@/lib/clientInfo'

export type Entry = UsageClient | UsageVersion

export const isVersion = (e: Entry): e is UsageVersion => 'version' in e
// A client the server could not tell ("unknown") is neither.
export const isBrowser = (e: Entry) => e.client.startsWith('web')
export const isApp = (e: Entry) => !isBrowser(e) && e.client !== 'unknown'
export const versionName = (v: string) => (v === 'unknown' ? tov.unknownVersion : v === 'other' ? tov.spread.others : v)
// A version in the version distribution, where those who sent none are told apart from all that cannot be compared.
export const spreadName = (v: string) => (v === 'unknown' ? tov.spread.notSent : versionName(v))
export const entryName = (e: Entry) =>
  isVersion(e) ? `${clientIdName(e.client)} ${versionName(e.version)}` : clientIdName(e.client)
// What the address of a drawer says.
export const entryId = (e: Entry) => (isVersion(e) ? `${e.client}@${e.version}` : e.client)

export const changeWordsOf = (period: UsagePeriod): ChangeWords => ({
  than: tov.than[period],
  nothingBefore: tov.nothingBefore[period],
  same: tov.same,
  more: tov.more,
  less: tov.less,
})

export const sparkSummary = (dates: string[]) => (peak: { index: number; value: number } | null) =>
  peak ? tov.sparkSummary(absoluteDay(dates[peak.index] ?? ''), peak.value.toLocaleString()) : tov.sparkNothing
