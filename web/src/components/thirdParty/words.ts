import { ttp } from '@/i18n/thirdParty'
import { relativeTime } from '@/lib/time'

// An app is known by its host; two values are not hosts (docs/api.md, "Which app a grant is of").
export const appName = (app: string) => (app === '@local' ? ttp.localApps : app === '' ? ttp.unknownApp : app)

export const usedText = (iso: string | null) => (iso ? ttp.lastUsed(relativeTime(iso)) : ttp.neverUsed)
