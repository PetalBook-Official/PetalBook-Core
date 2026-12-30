// Notices that reach a closed app or browser (docs/api.md, "Push"): what the person wants, this browser's address, and
// the administrators' keys of the services that carry them. A phone's app registers itself, with its own credential.

import { enc, request } from './client'
import type {
  NotificationItem,
  PushPrefs,
  PushPrefsPatch,
  PushServices,
  PushServicesInput,
  PushTestResult,
  WebPushSubscription,
} from './types'

export const pushKeys = {
  prefs: ['account', 'notifications'] as const,
  services: ['admin', 'push'] as const,
}

export const pushApi = {
  prefs: (signal?: AbortSignal) => request<PushPrefs>('/account/notifications', { signal }),
  setPrefs: (patch: PushPrefsPatch) => request<PushPrefs>('/account/notifications', { method: 'PATCH', body: patch }),
  // The notice a tap leads to.
  notice: (id: string, signal?: AbortSignal) => request<NotificationItem>(`/notifications/${enc(id)}`, { signal }),
  // What a browser subscribes with (`applicationServerKey`).
  browserKey: (signal?: AbortSignal) => request<{ key: string }>('/notifications/push', { signal }),
  addBrowser: (subscription: WebPushSubscription) =>
    request<void>('/notifications/push', { method: 'PUT', body: subscription }),
  removeBrowser: () => request<void>('/notifications/push', { method: 'DELETE' }),
  services: (signal?: AbortSignal) => request<PushServices>('/admin/push', { signal }),
  setServices: (input: PushServicesInput) => request<PushServices>('/admin/push', { method: 'PUT', body: input }),
  // Sends a notice to the caller's own devices, and says what each service answered.
  test: () => request<{ results: PushTestResult[] }>('/admin/push/test', { method: 'POST' }),
}
