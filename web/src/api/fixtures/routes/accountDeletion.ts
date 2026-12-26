// A person's deletion of their own account (docs/api.md, "Deleting your own account"): the preview and the request.
// The plan is a small one made from what the fixture knows (the personal space, the account's tokens, passkeys and
// linked sign-ins); the one blocker it judges is the last site administrator. A test that needs another plan or another
// refusal says so with `fx.reply` or `fx.fail`.

import type { AccountDeletionPlan } from '../../types.ts'
import { ACCOUNT_DELETION_DAYS } from '../../../lib/accountDeletion.ts'
import { rfc3339, Refusal, reply, type Ctx, type Route } from '../kit.ts'
import { current } from './auth.ts'

function me(c: Ctx) {
  const u = current(c.data.auth)
  if (!u) throw new Refusal(401, 'unauthenticated', 'sign in first')
  return u
}

function planOf(c: Ctx): AccountDeletionPlan {
  const u = me(c)
  const a = c.data.area.account
  const lastAdmin =
    u.siteAdmin === true &&
    !u.disabled &&
    c.data.auth.users.filter((x) => x.siteAdmin === true && !x.disabled).length === 1
  return {
    graceDays: ACCOUNT_DELETION_DAYS,
    delete: [{ space: { id: 'personal', name: u.name, personal: true }, bytes: 0 }],
    transfer: [],
    leave: [],
    revoke: {
      tokens: a.tokens.length,
      grants: (a.grants ?? []).length,
      passkeys: a.passkeys.length,
      identities: a.links.length,
      sessions: 1,
      connections: [],
    },
    groups: 0,
    bytes: 0,
    blockers: lastAdmin
      ? [
          {
            reason: 'last_admin',
            message: 'You are the last site administrator. Make another person a site administrator first.',
          },
        ]
      : [],
  }
}

export const accountDeletionRoutes: Route[] = [
  ['GET', '/api/account/deletion', (c) => planOf(c)],
  [
    'POST',
    '/api/account/deletion',
    (c) => {
      const body = (c.body ?? {}) as { mode?: unknown; confirm?: unknown }
      if (body.mode !== 'scheduled' && body.mode !== 'now')
        throw new Refusal(400, 'invalid', 'Mode is scheduled or now.')
      const u = me(c)
      if (body.confirm !== u.username)
        throw new Refusal(400, 'confirm_mismatch', 'Type your username to confirm the deletion.')
      const plan = planOf(c)
      if (plan.blockers.length > 0)
        throw new Refusal(409, 'deletion_blocked', 'The account cannot be deleted yet.', { blockers: plan.blockers })
      const now = c.now()
      const due = body.mode === 'now' ? now : now + ACCOUNT_DELETION_DAYS * 86_400_000
      // Every session of the account ends, this one too.
      c.data.auth.signedIn = null
      return reply(body.mode === 'now' ? 202 : 200, { deletion: { mode: body.mode, due: rfc3339(due) } })
    },
  ],
]
