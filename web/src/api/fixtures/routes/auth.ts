// Who is signed in, and the pages around signing in: sessions, login, logout, setup, invites, providers, captcha,
// passkeys, registration, password reset, OAuth consent; and the few reads every page makes at start (meta, settings). A login signs in the person named, whatever password came; a refusal is for `fx.fail`.

import { settleAvatars } from '../data/avatars.ts'
import { madeUsername } from '../usernames.ts'
import type { ConsentInfo, InviteProof, JoinStatus, SessionInfo, SessionUser, SignInAnswer } from '../../types.ts'
import type { AuthData, FixtureData } from '../data/model.ts'
import { memberInfo } from '../data/archive.ts'
import { actingTenant, contactOf, currentTenantOf, HOME_ID, membershipsOf, tenantOfId } from '../places.ts'
import { DEMO_ADMIN, DEMO_MEMBER, DEMO_VIEWER, type UserRec } from '../data/people.ts'
import { add, newId, Refusal, reply, rfc3339, type Ctx, type Route } from '../kit.ts'
import { deviceOf } from './appSignIn.ts'
import { APP_PLACES, linksFor, PUBLIC_PLACES } from '../siteLinks.ts'
import { siteUsable } from '../data/siteStorage.ts'
import { storageDueOf } from '../data/ownMoves.ts'
import { byLink, choicesOf, generalOf, inList, sharingRules } from '../data/sharing.ts'
import { resolveAcceptLanguage } from '../../../i18n/languages.ts'
import { refuseName } from '../data/words.ts'
import { maxDaysIn, mostFor, mostInSpace } from './thirdParty.ts'

// `lang` is the account's language, '' while it is not known (docs/api.md, "The account's language").
export const view = ({ password: _p, passkeys: _k, ...user }: UserRec): SessionUser => (
  void _p,
  void _k,
  { ...user, lang: user.lang ?? '' }
)

// An account with no language is given the one of the request that starts its first session.
function giveLanguage(u: UserRec, headers: Headers | null) {
  if (u.lang) return
  u.lang = resolveAcceptLanguage(headers?.get('accept-language') ?? '')
}
// The person as a session and a sign-in say them: with the memberships and the organization a request acts in.
const sessionView = (d: FixtureData, u: UserRec, header?: string | null): SessionUser =>
  d.auth.scoped
    ? {
        ...view(u),
        email: '',
        emailVerified: false,
        tenants: membershipsOf(d, u.id).filter((m) => m.id === d.auth.scoped),
        current: d.auth.scoped,
        scoped: d.auth.scoped,
      }
    : {
        ...view(u),
        tenants: membershipsOf(d, u.id),
        current: currentTenantOf(d, u.id, header),
      }
export const current = (a: AuthData) => a.users.find((u) => u.id === a.signedIn)

// The code every mailed sign-in code of the fixture is (the server's are random): what a demo types.
export const EMAIL_CODE = '123456'
const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase()
// The account that holds the address verified, as the server finds it for a mailed code.
const holderOf = (a: AuthData, email: string) => a.users.find((u) => u.emailVerified && u.email.toLowerCase() === email)
// The address of a mailed-code request, as the server takes it: one @, not empty on either side.
function codeAddress(c: Ctx): string {
  const email = String(c.body.email ?? '')
    .trim()
    .toLowerCase()
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new Refusal(400, 'invalid', 'Enter a valid email address.')
  if (!c.data.auth.emailCode) throw new Refusal(403, 'email_code_off', 'Signing in with a code is not available here.')
  const sso = c.data.auth.ssoDomains[domainOf(email)]
  if (sso?.enforced)
    throw new Refusal(409, 'sso_required', 'this organization signs its people in with single sign-on', { sso })
  return email
}
// Whether registration takes an address no account has: open, or a domain that joins its organization.
const signupTakes = (a: AuthData, email: string) => a.register || domainOf(email) in a.joinDomains

// What every sign-in answers: the person with their permissions, and the hold on the session.
function signIn(d: FixtureData, u: UserRec, headers: Headers | null): SignInAnswer {
  const a = d.auth
  giveLanguage(u, headers)
  a.signedIn = u.id
  a.scoped = undefined
  a.ended = undefined
  a.currentTenant = undefined
  // An account a site administrator disabled signs in to a restricted session, as the server does by default.
  a.restricted = u.disabled ? true : undefined
  return { user: sessionView(d, u), hold: a.hold, ...(a.restricted ? { restricted: true } : {}) }
}

// A new account takes after the demo person of its role: what that role holds is declared in data/people.ts.
const BASE = { admin: DEMO_ADMIN, member: DEMO_MEMBER, viewer: DEMO_VIEWER }
function accountFrom(c: Ctx, role: keyof typeof BASE): UserRec {
  const { name, email = '', password = '' } = c.body
  const username = madeUsername(c.data.auth.users, name)
  return {
    ...BASE[role],
    id: newId(c.data, '01FU'),
    username,
    name: name || username,
    email,
    // Only a link or a code that reached the address verifies it.
    emailVerified: false,
    password,
    siteAdmin: false,
  }
}

// The invitation a token stands for, its own or one a right code gave, and how its address stands with that token.
export function inviteBy(c: Ctx, token: unknown) {
  const inv = c.data.auth.invite
  const proved = c.data.auth.inviteProved.includes(String(token))
  if (!inv || (inv.token !== token && !proved)) throw new Refusal(404, 'not_found', 'That invite is not valid.')
  const email = inv.fill?.email ?? ''
  const proof: InviteProof = !email ? '' : proved ? 'done' : (inv.proof ?? 'done')
  return { inv, email, proof, account: proof === 'done' ? (inv.account ?? 'none') : null }
}

// The invitation of a code request: a link's own, whose address a code has to prove.
function codeInvite(c: Ctx) {
  const found = inviteBy(c, c.body.token)
  if (found.proof === 'off') throw new Refusal(409, 'mail_not_configured', 'Mail is off.')
  if (found.proof !== 'code') throw new Refusal(400, 'invalid', 'There is nothing to prove.')
  return found
}

// Making an account always needs the agreement, to the terms or, without them, to the content rules (docs/api.md,
// "Reports and content rules").
function requireAgreement(c: Ctx) {
  if (c.body.acceptTerms !== true) throw new Refusal(400, 'terms_required', 'Accept the terms to go on.')
}

// `sharing.spaceDefault` as GET /api/settings says it: what a new space of the organization starts with.
function newSpaceSharing(c: Ctx) {
  const r = sharingRules(c.data, actingTenant(c))
  return {
    key: 'sharing.spaceDefault',
    effective: generalOf(r.start),
    choices: choicesOf(r.allowed.filter((a) => !byLink(a))),
    locked: r.forced,
  }
}

export const authRoutes: Route[] = [
  [
    'GET',
    '/api/session',
    (c): SessionInfo => {
      const a = c.data.auth
      // An app asks with its own token whose sign-in it is, which is of no session.
      const device = deviceOf(c)
      const user = device ? a.users.find((u) => u.id === device.user) : current(a)
      if (user) giveLanguage(user, c.headers)
      // Only a whole session of the account itself is told.
      const whole = !a.scoped && !a.restricted && !a.hold && (device || a.client !== 'signin')
      const storageDue = a.mode === 'accounts' && user?.id === a.signedIn && whole ? storageDueOf(c.data) : undefined
      return {
        mode: a.mode,
        defaultLanguage: 'en-US',
        ...(a.local ? { local: a.local } : {}),
        user: user
          ? {
              ...sessionView(c.data, user, c.headers?.get('x-petalbook-tenant')),
              ...(storageDue ? { storageDue } : {}),
            }
          : null,
        setup: a.setup,
        hold: user ? a.hold : null,
        ...(user && a.restricted ? { restricted: true } : {}),
        ...(user && a.client && !device ? { client: a.client } : {}),
        ...(a.ended && !user ? { endedReason: a.ended } : {}),
        ...(a.mode === 'accounts' ? { methods: { password: true } } : {}),
        ...(a.host ? { host: a.host } : {}),
        token: null,
      }
    },
  ],
  [
    'POST',
    '/api/login',
    (c) => {
      const a = c.data.auth
      const id = String(c.body.identifier ?? '').toLowerCase()
      // An address (it has an @) finds the account by its email, a name by its username.
      const u = a.users.find((x) => (id.includes('@') ? x.email.toLowerCase() === id : x.username === id))
      if (!u) throw new Refusal(401, 'unauthenticated', 'wrong username or password')
      return signIn(c.data, u, c.headers)
    },
  ],
  [
    'POST',
    '/api/logout',
    (c) => {
      c.data.auth.signedIn = null
      c.data.auth.restricted = undefined
      c.data.auth.scoped = undefined
    },
  ],
  [
    'POST',
    '/api/setup',
    (c) => {
      const a = c.data.auth
      const u = add(a.users, accountFrom(c, 'admin'))
      a.setup = false
      return signIn(c.data, u, c.headers)
    },
  ],
  [
    'POST',
    '/api/invites/check',
    (c) => {
      const { inv, proof, account } = inviteBy(c, c.body.token)
      return {
        role: inv.role,
        expires: '2099-01-01T00:00:00Z',
        name: '',
        email: '',
        tenant: inv.tenant ?? null,
        ...inv.fill,
        proof,
        account,
      }
    },
  ],
  [
    'POST',
    '/api/invites/code/begin',
    (c) => {
      const { email } = codeInvite(c)
      const expires = c.now() + 10 * 60_000
      c.data.auth.inviteCode = { tries: 0, expires }
      c.data.sent.mail.push({ to: email, kind: 'invite_code', code: EMAIL_CODE })
      return reply(202, { sent: true, expires: rfc3339(expires), resendAfter: 60 })
    },
  ],
  [
    'POST',
    '/api/invites/code/finish',
    (c) => {
      const { inv } = codeInvite(c)
      const a = c.data.auth
      const rec = a.inviteCode
      const code = String(c.body.code ?? '').replace(/\s/g, '')
      if (!rec || rec.expires < c.now() || code !== EMAIL_CODE) {
        if (rec && ++rec.tries >= 5) a.inviteCode = null
        throw new Refusal(401, 'email_code_failed', 'That code is not correct, or it has expired.')
      }
      a.inviteCode = null
      const token = newId(c.data, 'ivp')
      a.inviteProved.push(token)
      return { token, expires: rfc3339(c.now() + 30 * 60_000), account: inv.account ?? 'none' }
    },
  ],
  [
    'POST',
    '/api/invites/accept',
    (c) => {
      const a = c.data.auth
      const { inv, email, proof, account } = inviteBy(c, c.body.token)
      if (proof === 'code') throw new Refusal(403, 'invite_code_required', 'Confirm the address with a code first.')
      if (account === 'exists') throw new Refusal(409, 'sign_in_required', 'Sign in to the account to accept.')
      if (account === 'deleted') throw new Refusal(409, 'account_in_recycle_bin', 'The account is in the recycle bin.')
      // The name the invitation filled in is not asked about again.
      if (c.body.name !== inv.fill?.name) refuseName(c.data, HOME_ID, 'name', c.body.name)
      const u = add(a.users, {
        ...accountFrom(c, inv.role),
        ...(proof === 'done' ? { email, emailVerified: true } : {}),
      })
      settleAvatars(c.data) // the new account's default avatar, in this very answer
      return reply(201, signIn(c.data, u, c.headers))
    },
  ],
  [
    'GET',
    '/api/auth/providers',
    (c) => {
      const a = c.data.auth
      const routed = Object.keys(a.ssoDomains).length > 0
      return {
        providers: a.providers.map((p) => ({
          slug: p.slug,
          kind: p.kind,
          name: p.name,
          icon: p.icon ?? '',
          ...(p.native ? { native: p.native } : {}),
        })),
        loginMode: a.loginMode,
        local: a.loginMode !== 'sso_redirect',
        sso: a.providers.length > 0,
        // On an organization's own host the server says no passkeys: they are the app host's.
        passkey: a.passkeys && !a.host,
        register: a.register,
        forgot: a.forgot,
        orgCreation: a.orgCreation,
        identifierFirst: a.emailFirst || (routed && (a.loginMode === 'dual' || a.loginMode === 'sso_first')),
        ssoEntry: routed && a.loginMode !== 'local_only',
        emailCode: a.emailCode,
        contact: contactOf(c, c.data.admin.tenants.find((t) => t.slug === (c.query.get('tenant') ?? a.host?.slug))?.id),
        links: linksFor(c, PUBLIC_PLACES),
      }
    },
  ],
  [
    'POST',
    '/api/auth/discover',
    (c) => {
      const email = String(c.body.email ?? '').trim()
      const at = email.lastIndexOf('@')
      return { sso: at < 0 ? null : (c.data.auth.ssoDomains[email.slice(at + 1).toLowerCase()] ?? null) }
    },
  ],
  [
    'POST',
    '/api/auth/:kind/:slug/start',
    (c) => {
      // Verifying the session for an organization: the fixture has no identity provider to go to, so the round trip
      // is over when it starts (the organization asks nothing any more) and the browser goes straight back.
      if (c.body.intent === 'verify') {
        const id = currentTenantOf(c.data, c.data.auth.signedIn ?? '', String(c.body.tenant))
        if (!c.data.auth.gates?.[id]?.methods.includes('sso'))
          throw new Refusal(404, 'not_found', 'Single sign-on is not configured.')
        delete c.data.auth.gates[id]
        return { url: typeof c.body.return === 'string' && c.body.return.startsWith('/') ? c.body.return : '/' }
      }
      return { url: `/api/auth/${c.params.kind}/${c.params.slug}/callback` }
    },
  ],
  // Presenting a passkey to the session, for an organization that asks for one.
  [
    'POST',
    '/api/session/verify/passkey/begin',
    (c) => {
      if (c.body.tenant) currentTenantOf(c.data, c.data.auth.signedIn ?? '', String(c.body.tenant))
      c.data.auth.verifying = c.body.tenant ? String(c.body.tenant) : ''
      return {
        ceremony: 'ceremony-verify',
        options: { challenge: 'Y2hhbGxlbmdl', rpId: 'localhost', timeout: 300000, userVerification: 'required' },
      }
    },
  ],
  [
    'POST',
    '/api/session/verify/passkey/finish',
    (c) => {
      const id = c.data.auth.verifying
      if (id && c.data.auth.gates?.[id]?.methods.includes('passkey')) delete c.data.auth.gates[id]
      c.data.auth.verifying = undefined
      return undefined
    },
  ],
  // Emergency entry to an organization that requires its single sign-on: its own request. What it gives is the proof
  // that opens the organization's administration for an hour (the gate answers emergency_scope for the rest).
  [
    'POST',
    '/api/session/emergency/begin',
    (c) => {
      const id = currentTenantOf(c.data, c.data.auth.signedIn ?? '', String(c.body.tenant))
      if (!c.data.auth.gates?.[id]?.emergency)
        throw new Refusal(403, 'not_emergency_account', "You are not one of this organization's emergency accounts.")
      c.data.auth.emergencyFor = id
      return {
        ceremony: 'ceremony-emergency',
        options: { challenge: 'Y2hhbGxlbmdl', rpId: 'localhost', timeout: 300000, userVerification: 'required' },
      }
    },
  ],
  [
    'POST',
    '/api/session/emergency/finish',
    (c) => {
      const id = c.data.auth.emergencyFor
      c.data.auth.emergencyFor = undefined
      if (!id || !c.data.auth.gates?.[id])
        throw new Refusal(401, 'passkey_failed', 'The passkey did not check out; try again.')
      c.data.auth.gates[id] = {
        code: 'emergency_scope',
        methods: [],
        until: new Date(c.now() + 3_600_000).toISOString(),
      }
      return undefined
    },
  ],
  [
    'GET',
    '/api/captcha',
    (c) => (c.data.auth.captcha ? { required: true, ...c.data.auth.captcha } : { required: false }),
  ],
  [
    'POST',
    '/api/auth/passkey/begin',
    () => ({
      ceremony: 'ceremony-login',
      options: { challenge: 'Y2hhbGxlbmdl', rpId: 'localhost', timeout: 300000, userVerification: 'required' },
    }),
  ],
  [
    'POST',
    '/api/auth/passkey/finish',
    (c) => {
      const a = c.data.auth
      const u = a.users.find((x) => x.passkeys) ?? a.users[0]
      return { ...signIn(c.data, u, c.headers), return: c.query.get('return') ?? '/' }
    },
  ],
  // registration, password reset, email links
  [
    'GET',
    '/api/register',
    (c) => ({
      open: c.data.auth.register,
      mode: c.data.auth.registerMode,
      orgCreation: { open: c.data.auth.orgCreation },
      domainJoin: Object.keys(c.data.auth.joinDomains).length > 0,
      ...(c.data.auth.termsUrl ? { termsUrl: c.data.auth.termsUrl } : {}),
      ...(c.data.auth.privacyUrl ? { privacyUrl: c.data.auth.privacyUrl } : {}),
    }),
  ],
  [
    'POST',
    '/api/register',
    (c) => {
      // An address of a domain whose organization requires its single sign-on signs up there (3.6 d4).
      const email = String(c.body.email ?? '')
      const sso = c.data.auth.ssoDomains[email.slice(email.lastIndexOf('@') + 1).toLowerCase()]
      if (sso?.enforced)
        throw new Refusal(409, 'sso_required', 'this organization signs its people in with single sign-on', { sso })
      requireAgreement(c)
      refuseName(c.data, HOME_ID, 'name', c.body.name)
      const org = c.body.org as { name?: unknown; slug?: unknown } | undefined
      refuseName(c.data, HOME_ID, 'organizationName', org?.name)
      refuseName(c.data, HOME_ID, 'organizationSlug', org?.slug)
      // An address of a domain that joins its organization registers there, open or not (3.6 d5).
      const join = c.body.org
        ? undefined
        : c.data.auth.joinDomains[email.slice(email.lastIndexOf('@') + 1).toLowerCase()]
      c.data.sent.mail.push({
        to: c.body.email,
        kind: c.body.org
          ? 'register_org'
          : join
            ? join.mode === 'request'
              ? 'register_join_request'
              : 'register_join'
            : 'register',
      })
      return reply(202, { sent: true })
    },
  ],
  [
    'POST',
    '/api/register/confirm',
    (c) => {
      const a = c.data.auth
      // A sign-up that asked to join waits for approval (3.6 d5): its token shows the request.
      const waiting = a.joinWaiting[String(c.body.token)]
      if (waiting) {
        if (waiting.state !== 'pending' || waiting.decidedAt)
          throw new Refusal(404, 'not_found', 'That link is not valid.')
        return reply(202, { request: waiting })
      }
      return signIn(c.data, add(a.users, { ...accountFrom(c, 'member'), emailVerified: true }), c.headers)
    },
  ],
  [
    'POST',
    '/api/auth/email/begin',
    (c) => {
      const a = c.data.auth
      const email = codeAddress(c)
      // The page's Continue: a domain routed to a single sign-on is answered with where, and no code goes out.
      const routed = c.body.route === true ? c.data.auth.ssoDomains[domainOf(email)] : undefined
      if (routed) return { sso: routed }
      const expires = c.now() + 10 * 60_000
      // The answer is the same for every address; the message goes only where the server would send one.
      const holder = holderOf(a, email)
      if (holder || (!a.users.some((u) => u.email.toLowerCase() === email) && signupTakes(a, email))) {
        a.emailCodes[email] = { tries: 0, expires, asked: String(c.body.email).trim() }
        c.data.sent.mail.push({ to: email, kind: holder ? 'signin_code' : 'signup_code', code: EMAIL_CODE })
      }
      return reply(202, { sent: true, expires: rfc3339(expires), resendAfter: 60 })
    },
  ],
  [
    'POST',
    '/api/auth/email/finish',
    (c) => {
      const a = c.data.auth
      const email = codeAddress(c)
      const rec = a.emailCodes[email]
      const code = String(c.body.code ?? '').replace(/\s/g, '')
      if (!rec || rec.expires < c.now() || code !== EMAIL_CODE) {
        if (rec && ++rec.tries >= 5) delete a.emailCodes[email]
        throw new Refusal(401, 'email_code_failed', 'That code is not correct, or it has expired.')
      }
      delete a.emailCodes[email]
      // What follows is for the address as it was asked for.
      const asked = rec.asked
      const holder = holderOf(a, email)
      if (holder) return signIn(c.data, holder, c.headers)
      if (!signupTakes(a, email)) throw new Refusal(403, 'registration_closed', 'Registration is closed.')
      const ticket = newId(c.data, 'est')
      const expires = c.now() + 15 * 60_000
      a.emailSignups[ticket] = { email: asked, expires }
      return {
        signup: {
          ticket,
          email: asked,
          expires: rfc3339(expires),
          termsUrl: a.termsUrl ?? '',
          privacyUrl: '',
          org: a.joinDomains[domainOf(email)]?.tenant.name ?? '',
        },
      }
    },
  ],
  [
    'POST',
    '/api/auth/email/signup',
    (c) => {
      const a = c.data.auth
      const t = a.emailSignups[String(c.body.ticket ?? '')]
      if (!t || t.expires < c.now()) throw new Refusal(404, 'signup_expired', 'This sign-up has expired.')
      requireAgreement(c)
      // Before the ticket is used up.
      refuseName(c.data, HOME_ID, 'name', c.body.name)
      delete a.emailSignups[String(c.body.ticket)]
      const join = a.joinDomains[domainOf(t.email)]
      if (join?.mode === 'request') {
        const token = newId(c.data, 'jt')
        const status: JoinStatus = {
          state: 'pending',
          tenant: join.tenant,
          email: t.email,
          created: rfc3339(c.now()),
          expires: rfc3339(c.now() + 30 * 86_400_000),
          decidedAt: null,
        }
        a.joinWaiting[token] = status
        return reply(202, { request: status })
      }
      const made = add(a.users, {
        ...accountFrom({ ...c, body: { name: c.body.name, email: t.email } }, 'member'),
        emailVerified: true,
      })
      return reply(201, { ...signIn(c.data, made, c.headers), ...(join ? { joined: join.tenant } : {}) })
    },
  ],
  [
    'POST',
    '/api/register/request',
    (c) => {
      const s = c.data.auth.joinWaiting[String(c.body.token)]
      if (!s) throw new Refusal(404, 'not_found', 'That link is not valid, or has expired.')
      return s
    },
  ],
  [
    'POST',
    '/api/register/request/withdraw',
    (c) => {
      const s = c.data.auth.joinWaiting[String(c.body.token)]
      if (!s) throw new Refusal(404, 'not_found', 'That link is not valid, or has expired.')
      if (s.state !== 'pending') throw new Refusal(409, 'join_decided', 'This request is no longer waiting.')
      s.state = 'withdrawn'
      s.decidedAt = rfc3339(c.now())
      return s
    },
  ],
  [
    'POST',
    '/api/password/forgot',
    (c) => {
      c.data.sent.mail.push({ to: String(c.body.login), kind: 'reset' })
      return reply(202, { sent: true })
    },
  ],
  ['POST', '/api/password/reset/check', () => ({ username: 'admin', expires: '2099-01-01T00:00:00Z' })],
  ['POST', '/api/password/reset', () => undefined],
  ['POST', '/api/email/confirm', () => undefined],

  // OAuth consent
  [
    'GET',
    '/api/oauth/consent',
    (c): ConsentInfo => {
      const info = c.data.auth.consents[c.query.get('req') ?? '']
      if (!info) throw new Refusal(404, 'not_found', 'no such request')
      // The places the grant may be bound to are the person's: their home and the organizations they are in.
      const who = c.data.auth.signedIn ?? ''
      const tenants = [
        { id: HOME_ID, slug: 'default', name: 'Default', home: true, enabled: true },
        ...membershipsOf(c.data, who)
          .filter((m) => m.state === 'active')
          .map((m) => ({ id: m.id, slug: m.slug, name: m.name, home: false, enabled: true })),
      ]
      const host = info.redirectHost.replace(/:\d+$/, '')
      const app = info.app ?? (host === 'localhost' || host === '127.0.0.1' ? '@local' : info.redirectHost)
      return {
        ...info,
        app,
        maxDays: maxDaysIn(c, actingTenant(c)),
        tenants: tenants.map((t) => ({ ...t, ...mostFor(c, t.id, app), maxDays: maxDaysIn(c, t.id) })),
        tenant: actingTenant(c),
        spaces: info.spaces.map((s) => {
          const tenant = tenantOfId(c.data, s.id)
          return { ...s, tenant, ...mostInSpace(c, s, tenant, app) }
        }),
      }
    },
  ],
  [
    'POST',
    '/api/oauth/consent',
    (c) => {
      if (c.body.approve && c.body.tenant !== undefined)
        currentTenantOf(c.data, c.data.auth.signedIn ?? '', String(c.body.tenant))
      return {
        redirect: c.body.approve
          ? 'https://client.example/cb?code=ok'
          : 'https://client.example/cb?error=access_denied',
      }
    },
  ],
  // The session's last choice of organization, which a request that names none falls back to.
  [
    'PUT',
    '/api/session/tenant',
    (c) => {
      const who = c.data.auth.signedIn
      if (!who || !c.body.tenant) throw new Refusal(400, 'invalid', 'Give the tenant: its id or its slug.')
      const id = currentTenantOf(c.data, who, String(c.body.tenant))
      c.data.auth.currentTenant = id
      return { current: id }
    },
  ],

  // Carrying the session over to another host of the app (an organization's own address, or the app's): a ticket in the
  // address that host exchanges for a session of its own. Only a host that is served here is taken.
  [
    'POST',
    '/api/session/handoff',
    (c) => {
      const who = c.data.auth.signedIn
      if (!who) throw new Refusal(401, 'unauthenticated', 'Sign in first.')
      // A session on an organization's host is that organization's alone.
      if (c.data.auth.host) throw new Refusal(403, 'session_scoped', 'This session is for one organization.')
      const host = String(c.body.host ?? '')
        .trim()
        .toLowerCase()
      if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/.test(host))
        throw new Refusal(400, 'invalid', 'Not a host name.')
      const served =
        Object.values(c.data.auth.tenantHosts).includes(host) ||
        Object.values(c.data.admin.hosts).some((list) => list.some((h) => h.host === host && h.state === 'verified'))
      if (!served) throw new Refusal(409, 'host_not_verified', 'That host is not one this server serves.')
      const scheme = /^(localhost|127\.)/.test(host) ? 'http' : 'https'
      return { url: `${scheme}://${host}/auth/handoff?t=${newId(c.data, 'tkt')}` }
    },
  ],

  // what every page reads at start
  [
    'GET',
    '/api/meta',
    (c) => ({
      // The build's version is for site administrators only (docs/api.md, "Meta"): a visitor and every other account get none.
      ...(current(c.data.auth)?.siteAdmin === true || c.data.auth.mode === 'single' ? { version: 'fixture' } : {}),
      api: 1,
      maxUpload: 10 << 20,
      maxImport: 100 << 20,
      // The single-user engine has no public address (docs/api.md, "Meta").
      ...(c.data.auth.mode !== 'single' && c.data.auth.publicUrl ? { publicUrl: c.data.auth.publicUrl } : {}),
      // Nothing of an organization the session has not proved itself to.
      spaces: c.data.spaces
        .filter((s) => !c.data.auth.gates?.[s.tenant ?? HOME_ID])
        // An open space the person is no member of is there only once they added it.
        .filter((s) => !s.access || inList(c.data, s))
        .map((s) => memberInfo(c.data, s.info, c.now())),
    }),
  ],
  [
    'GET',
    '/api/settings',
    (c) => ({
      features: c.data.features,
      // Where a new space may be stored: everything is allowed, the server is the default, and the organization has no
      // storage target yet (docs/api.md, "Storage modes").
      settings: [
        // The link the feedback dialog offers to public ideas and votes ('' for none); the site's setting.
        {
          key: 'feedback.publicUrl',
          effective: c.data.admin.settings.find((s) => s.key === 'feedback.publicUrl')?.site.value ?? '',
        },
        {
          key: 'storage.mode',
          effective: c.data.admin.storageEffective?.mode ?? 'server',
          allowed: ['server', 'own', 'tenant', 'site'],
          locked: false,
          // The organization's storage target is there only once a scene says so.
          missing: [
            ...(c.data.admin.storageEffective?.mode === 'tenant' && c.data.admin.storageEffective.usable
              ? []
              : ['tenant']),
            // The site's own is there while the site has a target that is not broken.
            ...(siteUsable(c.data) ? [] : ['site']),
          ],
        },
        ...(c.data.admin.storageRules?.level
          ? [{ key: 'storage.remotes.scope', effective: c.data.admin.storageRules.level }]
          : []),
        ...(c.data.admin.storageRules?.cooldownHours !== undefined
          ? [{ key: 'storage.moveCooldownHours', effective: c.data.admin.storageRules.cooldownHours }]
          : []),
        // Who the people search lists, told only in the personal home.
        ...(c.data.auth.mode === 'accounts' && actingTenant(c) === HOME_ID
          ? [
              {
                key: 'people.homeSearch',
                effective: c.data.admin.settings.find((s) => s.key === 'people.homeSearch')?.site.value ?? 'known',
              },
            ]
          : []),
        // What the organization may do in a new space (docs/api.md, "Sharing: a space open to its organization").
        ...(c.data.auth.mode === 'accounts' ? [newSpaceSharing(c)] : []),
        // Where attachments may go: the bucket only while the site has one (docs/api.md, "Attachments in an S3-compatible
        // bucket"). Without one the mock says nothing, as before.
        ...(c.data.admin.siteBucket.bucket
          ? [
              {
                key: 'storage.assets',
                effective: 'space',
                allowed: ['space', 'repository', 'bucket'],
                locked: false,
              },
            ]
          : []),
      ],
      contact: contactOf(c, actingTenant(c)),
      links: linksFor(c, APP_PLACES),
    }),
  ],
]
