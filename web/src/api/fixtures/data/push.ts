// Notices to closed apps and browsers (docs/api.md, "Push"): what each person chose, where their devices are, and the
// services the site has set up. Nothing is ever sent.

import type { ApnsService, FcmService, PushGroup, PushKind } from '../../types.ts'

export interface PushTarget {
  user: string
  kind: PushKind
  // The device of an app, or '' for the browser.
  device: string
  address: string
  key: string
  auth: string
}
export interface PushStore {
  // By the person's id; what is missing is the default.
  prefs: Record<string, { groups: Partial<Record<PushGroup, boolean>>; details?: boolean }>
  targets: PushTarget[]
  services: { apns: ApnsService | null; apns_sandbox: ApnsService | null; fcm: FcmService | null }
}

export const createPush = (): PushStore => ({
  prefs: {},
  targets: [],
  services: { apns: null, apns_sandbox: null, fcm: null },
})
