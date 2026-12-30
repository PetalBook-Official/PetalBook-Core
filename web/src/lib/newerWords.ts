import { t } from '@/i18n'
import { tcn } from '@/i18n/connection'
import { hasUpdates, opensStore } from './shell'

/** Whether the person can be led to an update of the app from here. */
export const canUpdate = () => hasUpdates() || opensStore()

/** Why the page that is open is only read (lib/newerPage): an update is spoken of only where the app can bring one. */
export const newerWords = () =>
  canUpdate()
    ? { wide: tcn.newer.update, narrow: tcn.newer.updateBrief, short: tcn.newer.short }
    : { wide: t.permissions.newerFormat, narrow: tcn.newer.view, short: tcn.newer.short }

/** The same, when what was typed there could not be saved and can be copied. */
export const newerTextWords = () => ({
  wide: tcn.newer.kept,
  narrow: tcn.newer.keptBrief,
  short: tcn.newer.keptShort,
})
