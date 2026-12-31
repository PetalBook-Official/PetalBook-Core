// The fixture server: the answers of the API as data, for the tests of the pages and for `npm run dev:mock`.
//
// It holds typed collections (data/) and a table of routes (routes/) that list, get, create, update and delete in
// them. It has no rules: no permission check, no validation beyond reading JSON, no quota, rate limit, audit or
// clock, but for the sign-in of an app (routes/appSignIn.ts). The caller is the person the data says is signed in.
// What the real server refuses is the Go tests' to
// prove (and the contract suite's, which records the shapes in recorded/ that a test here checks the answers
// against). A test that needs a refusal or an exact answer says so:
//
//   fx.fail('POST', '/api/login', 429, { code: 'rate_limited' }, { headers: { 'Retry-After': '60' } })
//   fx.reply('GET', '/api/spaces/default/tree', { folders: [] })
//
// and asserts what the page sent with `fx.requests`. The one place the fixture keeps a protocol is a page's
// revision and draft (routes/drafts.ts), because the editor's save controller is correct only against it.

import { createAnswers } from './answers.ts'
import type { ErrorCode } from '../types.ts'
import { createData, type FixtureData, type FixtureOptions } from './data/model.ts'
import { isReply, match, Refusal, type Route } from './kit.ts'
import { gateOfRequest } from './places.ts'
import { restoreGate } from './data/archive.ts'
import { linkRefusal } from './data/sharing.ts'
import type { Reply } from './kit.ts'
import { adminRoutes } from './routes/admin.ts'
import { hostRoutes } from './routes/hosts.ts'
import { scimRoutes } from './routes/scim.ts'
import { thirdPartyRoutes } from './routes/thirdParty.ts'
import { feedbackRoutes } from './routes/feedback.ts'
import { afterSignIn, appSignInRoutes, signInRefusal } from './routes/appSignIn.ts'
import { reportRoutes } from './routes/reports.ts'
import { wordRoutes } from './routes/words.ts'
import { siteLinkRoutes } from './siteLinks.ts'
import { welcomeRoutes } from './routes/welcome.ts'
import { dropRoutes } from './routes/drop.ts'
import { todoRoutes } from './routes/todos.ts'
import { pushRoutes } from './routes/push.ts'
import { groupAdminRoutes } from './routes/groupAdmin.ts'
import { avatarRoutes } from './routes/avatars.ts'
import { blockRoutes } from './routes/blocks.ts'
import { settleMoves } from './data/moves.ts'
import { settleConnects } from './data/connect.ts'
import { settleOwnMoves } from './data/ownMoves.ts'
import { ownMoveRoutes } from './routes/ownMoves.ts'
import { settleTenantRuns } from './data/tenantMoves.ts'
import { settleAvatars } from './data/avatars.ts'
import { settleRebuilds } from './data/siteStorage.ts'
import { authRoutes } from './routes/auth.ts'
import { draftRoutes } from './routes/drafts.ts'
import { fileRoutes } from './routes/files.ts'
import { historyRoutes } from './routes/history.ts'
import { searchRoutes } from './routes/search.ts'
import { checkRoutes } from './routes/check.ts'
import { publishRoutes } from './routes/publish.ts'
import { importRoutes } from './routes/import.ts'
import { exportRoutes } from './routes/exports.ts'
import { viewRoutes } from './routes/views.ts'
import { areaRoutes } from './routes/area.ts'
import { orgRoutes } from './routes/orgs.ts'
import { afterHighRisk, reverifyRoutes, stepUpRefusal } from './routes/reverify.ts'
import { roleRoutes } from './routes/roles.ts'
import { localSpaceRoutes } from './routes/localSpaces.ts'
import { homeRoutes } from './routes/home.ts'
import { termsRefusal, termsRoutes } from './routes/terms.ts'
import { sharingRoutes } from './routes/sharing.ts'
import { pageSharingRoutes } from './routes/pageSharing.ts'
import { safeguardRoutes } from './routes/safeguards.ts'
import { sessionRoutes } from './routes/sessions.ts'
import { usageRoutes } from './routes/usage.ts'
import { announcementRoutes } from './routes/announcements.ts'
import { settleSafeguards } from './data/safeguards.ts'

export interface Sent {
  method: string
  // The path with its query, as the page asked.
  url: string
  body?: string
  // The Content-Type the page sent.
  type?: string | null
  scope?: string | null
  viewAs?: string | null
  // The organization the page named (X-PetalBook-Tenant).
  tenant?: string | null
}

interface Override {
  method: string
  pattern: string
  times: number
  answer: Reply
}

export interface FixtureServer {
  data: FixtureData
  requests: Sent[]
  sent: FixtureData['sent']
  routes: Route[]
  handle(method: string, target: string, body?: string, headers?: Headers | null, raw?: Uint8Array): Reply
  // An answer given before `handle`, with the headers every answer carries.
  mark(target: string, answer: Reply): Reply
  fail(
    method: string,
    path: string,
    status: number,
    error: { code: ErrorCode | (string & {}); message?: string; [extra: string]: unknown },
    opts?: { times?: number; headers?: Record<string, string> },
  ): void
  reply(method: string, path: string, body: unknown, opts?: { status?: number; times?: number }): void
  clear(): void
  call(method: string, path: string, body?: unknown): { status: number; body: any }
  on(space?: string): (method: string, path: string, body?: unknown) => { status: number; body: any }
  endSession(reason: NonNullable<FixtureData['auth']['ended']>): void
}

export function createFixtureServer(options: FixtureOptions = {}): FixtureServer {
  const now = options.now ?? Date.now
  const data = createData({ ...options, now })
  const requests: Sent[] = []
  const overrides: Override[] = []
  const routes: Route[] = [
    ...authRoutes,
    ...appSignInRoutes,
    ...pushRoutes,
    ...avatarRoutes,
    ...blockRoutes,
    ...reverifyRoutes,
    ...fileRoutes,
    ...historyRoutes,
    ...searchRoutes,
    ...draftRoutes,
    ...viewRoutes,
    ...checkRoutes,
    ...publishRoutes,
    ...exportRoutes,
    ...importRoutes,
    ...areaRoutes,
    ...orgRoutes,
    ...roleRoutes,
    ...homeRoutes,
    ...localSpaceRoutes,
    ...adminRoutes,
    ...ownMoveRoutes,
    ...hostRoutes,
    ...scimRoutes,
    ...thirdPartyRoutes,
    ...feedbackRoutes,
    ...reportRoutes,
    ...wordRoutes,
    ...siteLinkRoutes,
    ...welcomeRoutes,
    ...dropRoutes,
    ...todoRoutes,
    ...groupAdminRoutes,
    ...termsRoutes,
    ...safeguardRoutes,
    ...sessionRoutes,
    ...usageRoutes,
    ...sharingRoutes,
    ...pageSharingRoutes,
    ...announcementRoutes,
  ]

  function answer(
    method: string,
    target: string,
    body?: string,
    headers: Headers | null = null,
    raw?: Uint8Array,
  ): Reply {
    method = method.toUpperCase()
    settleMoves(data, now())
    settleConnects(data, now())
    settleOwnMoves(data, now())
    settleTenantRuns(data, now())
    settleSafeguards(data, now())
    settleAvatars(data)
    settleRebuilds(data, now())
    const [path, search = ''] = target.split('?')
    requests.push({
      method,
      url: target,
      ...(body !== undefined ? { body } : {}),
      type: headers?.get('content-type') ?? null,
      scope: headers?.get('petalbook-scope') ?? null,
      viewAs: headers?.get('petalbook-view-as') ?? null,
      tenant: headers?.get('x-petalbook-tenant') ?? null,
    })
    const at = overrides.findLastIndex((o) => o.method === method && match(o.pattern, path))
    if (at >= 0) {
      const o = overrides[at]
      if (--o.times <= 0) overrides.splice(at, 1)
      return o.answer
    }
    if (method === 'GET' && path === '/api/ping') return answers.ping(search)
    const over = signInRefusal(data, method, path, headers, now())
    if (over) return fail(over.status, over.code, over.message, over.extra)
    // An organization the session has not proved itself to answers its own refusal, whatever the route.
    const gate = gateOfRequest(data, path, headers?.get('x-petalbook-tenant'))
    if (gate) return fail(gate.status, gate.code, gate.message, gate.extra)
    // Terms that changed since the person agreed (routes/terms.ts) are refused the same way.
    const terms = termsRefusal(data, method, path, headers?.get('x-petalbook-tenant'))
    if (terms) return fail(terms.status, terms.code, terms.message, terms.extra)
    // A person who has a space by its link only reaches some of its routes (routes/sharing.ts).
    const closed = linkRefusal(data, method, path, body)
    if (closed) return fail(closed.status, closed.code, closed.message, 'extra' in closed ? closed.extra : undefined)
    // A space that is archived is restored when someone asks for it, and answers restoring until it is back.
    const away = restoreGate(data, path, now())
    if (away) return { status: away.status, body: away.body, headers: away.headers }
    return answers.once(
      {
        person: data.auth.signedIn,
        tenant: headers?.get('x-petalbook-tenant') ?? '',
        method,
        target,
        id: headers?.get('petalbook-request') ?? null,
        body: body ?? String(raw?.length ?? 0),
      },
      () => route(method, path, search, body, headers, raw),
    )
  }

  function route(
    method: string,
    path: string,
    search: string,
    body: string | undefined,
    headers: Headers | null,
    raw: Uint8Array | undefined,
  ): Reply {
    for (const [m, pattern, handler] of routes) {
      if (m !== method) continue
      const params = match(pattern, path)
      if (!params) continue
      let json: unknown = {}
      // Only a JSON request is parsed; an upload's bytes go through as `raw`.
      const isJson = !headers?.get('content-type') || /json/i.test(headers.get('content-type') ?? '')
      if (body && isJson) {
        try {
          json = JSON.parse(body)
        } catch {
          return fail(400, 'invalid', 'not JSON')
        }
      }
      // A high-risk action asks a stale session to verify again first (routes/reverify.ts).
      const stale = stepUpRefusal(data, method, path, json)
      if (stale) return fail(stale.status, stale.code, stale.message, stale.extra)
      try {
        const out = handler({
          fx,
          data,
          method,
          path,
          params,
          query: new URLSearchParams(search),
          body: json,
          raw,
          headers,
          now,
        })
        const said: Reply = isReply(out) ? out : out === undefined ? { status: 204 } : { status: 200, body: out }
        const answer = afterSignIn(data, method, path, headers, now(), said)
        afterHighRisk(data, method, path, json, answer.status)
        return answer
      } catch (e) {
        if (e instanceof Refusal) return fail(e.status, e.code, e.message, e.extra)
        throw e
      }
    }
    return fail(404, 'not_found', `the fixture has no route for ${method} ${path}`)
  }

  const answers = createAnswers(now)
  let numbered = 0
  const handle: FixtureServer['handle'] = (method, target, body, headers, raw) => {
    const out = answers.mark(target, answer(method, target, body, headers, raw))
    if (out.status < 400) return out
    const number = `FX${String(++numbered).padStart(8, '0')}`
    return { ...out, headers: { 'PetalBook-Request-Number': number, ...out.headers } }
  }

  const fail = (status: number, code: string, message = '', extra: Record<string, unknown> = {}): Reply => ({
    status,
    body: { error: code, message: message || code, ...extra },
  })

  const fx: FixtureServer = {
    data,
    requests,
    sent: data.sent,
    handle,
    mark: answers.mark,
    // Make the next `times` matching requests (all of them by default) answer a refusal.
    fail(
      method: string,
      path: string,
      status: number,
      error: { code: ErrorCode | (string & {}); message?: string; [extra: string]: unknown },
      opts: { times?: number; headers?: Record<string, string> } = {},
    ) {
      const { code, message, ...extra } = error
      const answer = { ...fail(status, code, message, extra), ...(opts.headers ? { headers: opts.headers } : {}) }
      overrides.push({ method: method.toUpperCase(), pattern: path, times: opts.times ?? Infinity, answer })
    },
    // Make the matching requests answer exactly `body`.
    reply(method: string, path: string, body: unknown, opts: { status?: number; times?: number } = {}) {
      overrides.push({
        method: method.toUpperCase(),
        pattern: path,
        times: opts.times ?? Infinity,
        answer: { status: opts.status ?? 200, body },
      })
    },
    // Drop every `fail` and `reply`.
    clear: () => void (overrides.length = 0),
    // A request made behind the page's back, as another browser would: {status, body}.
    call(method: string, path: string, body?: unknown): { status: number; body: any } {
      const r = handle(method, path, body === undefined ? undefined : JSON.stringify(body))
      return { status: r.status, body: r.body }
    },
    // The same on one space's routes.
    on:
      (space = 'default') =>
      (method: string, path: string, body?: unknown) =>
        fx.call(method, `/api/spaces/${space}${path}`, body),
    // The session ends for a reason the person did not ask for (what the sign-in page then says).
    endSession(reason: NonNullable<FixtureData['auth']['ended']>) {
      data.auth.signedIn = null
      data.auth.ended = reason
    },
    routes,
  }
  return fx
}
