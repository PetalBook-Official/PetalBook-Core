import { Refusal, type Ctx } from '../kit.ts'

// In the critical band the server pauses new attachments and new spaces (docs/api.md, "What people are told"): 503
// temporarily_unavailable. A site administrator is told the cause, a tenant administrator that the site's administrators
// were notified, everyone else nothing of storage. Text saves are never refused.
export function pausedByStorage(c: Ctx, action: 'upload_attachment' | 'create_space'): void {
  if (c.data.admin.pressureBand !== 'critical') return
  const me = c.data.auth.users.find((u) => u.id === c.data.auth.signedIn) ?? c.data.auth.users[0]
  const extra = me?.siteAdmin ? { cause: 'storage' } : me?.role === 'admin' ? { notified: true } : {}
  throw new Refusal(503, 'temporarily_unavailable', 'temporarily unavailable', { action, ...extra })
}
