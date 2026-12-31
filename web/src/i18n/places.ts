// The words of the two places of an app (docs/design/apps.md §6.8), of this phone or this computer.

import { byDevice } from './byDevice.ts'
import { t } from './index.ts'

export const tpl = byDevice(t.places)
