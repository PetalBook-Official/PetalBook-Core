import { tai } from '@/i18n/aiApps'
import { relativeTime } from '@/lib/time'

// An app is known by its host; two values are not hosts (docs/api.md, "Which app a grant is of").
export const appName = (app: string) => (app === '@local' ? tai.localApps : app === '' ? tai.unknownApp : app)

export const usedText = (iso: string | null) => (iso ? tai.lastUsed(relativeTime(iso)) : tai.neverUsed)
