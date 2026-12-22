# Native sign-in: apps sign in to the official server

English | [简体中文](native-sign-in.zh-CN.md)

Status: build design, corrected on 2026-12-21 after it was checked against the
code and against [server-spaces-offline.md](server-spaces-offline.md). Nothing
here is built. It is step 3 of the app readiness order the owner set on
2026-12-20 (1: merge the open pull requests and cut a Core release; 2: offline
copies of server spaces; 3: native sign-in; 4: the desktop shell). It turns
[apps.md §8](../apps.md#8-sign-in-for-native-clients)
into something that can be built and replaces the parts of §8 it changes;
§6 (the desktop shell), §7 (the bridge) and §11 (security points) stay in
force. Desktop comes first; phones follow the same server contract with
their own redirect form (§4.3), designed with the phone shells.

Read with it: [apps.md](../apps.md) §6–§8 and §11; `docs/api.md`, sections
"Session", "Signing in", "Re-verification for high-risk actions", "API tokens",
"OAuth for MCP clients", "An organization's own address", "Security rules per
organization", "Deleting your own account" and "The sign-in page: the address
first"; and the offline-copy design,
[server-spaces-offline.md](server-spaces-offline.md) (§6.4 says what the two
designs agree on).

## Contents

1. [Decisions in short](#1-decisions-in-short)
2. [Official builds connect to the official server only](#2-official-builds-connect-to-the-official-server-only)
3. [What the server has today](#3-what-the-server-has-today)
4. [The flow](#4-the-flow)
5. [The app credential](#5-the-app-credential)
6. [Devices](#6-devices)
7. [Organization and site policy](#7-organization-and-site-policy)
8. [Platform and store requirements](#8-platform-and-store-requirements)
9. [Endpoints](#9-endpoints)
10. [Tables and indexes](#10-tables-and-indexes)
11. [Rate limits](#11-rate-limits)
12. [The desktop shell's side](#12-the-desktop-shells-side)
13. [Security review points](#13-security-review-points)
14. [Tests](#14-tests)
15. [Milestones, pull requests and parallel work](#15-milestones-pull-requests-and-parallel-work)
16. [The owner's answers, and one open question](#16-the-owners-answers-and-one-open-question)

## 1. Decisions in short

| # | Decision | Instead of |
|---|---|---|
| 1 | The system browser signs the person in: OAuth 2.1 authorization code with PKCE (S256), RFC 8252. Desktop redirects to a loopback address; phones to a claimed `https` link on the official host. | A sign-in page inside the app's window |
| 2 | The existing authorization server (the MCP one) gets a second resource, `app`, and three first-party clients it defines itself. It runs for apps whether MCP is on or off. | A second authorization server |
| 3 | App clients are only the server's own. Dynamic registration and foreign client metadata documents can never get an `app` grant. | Open registration |
| 4 | The credential is a device grant: a rotating refresh token in the system's credential store, and 10-minute access tokens in memory. | A long-lived session cookie on disk |
| 5 | The window does not use bearer tokens. The shell trades an access token for a short app session cookie (a handoff), so every web route keeps its one way of being signed in. | Bearer tokens on every `/api` route |
| 6 | One device record per installed app, listed in the person's security settings. It shows name, platform, version, last seen, and offers Sign out (and Sign out and remove data). | Grants in the developers' list |
| 7 | App sessions never reach administration. The server refuses it (`403 app_session_scope`), and the shell also hides it. | Hiding it in the web only |
| 8 | Org and site rules are layered settings: `apps.access`, `apps.platforms`, `apps.idleDays` and `apps.maxDays`. An organization's single sign-on applies to app sessions and app tokens exactly as it applies to browser sessions. | Rules only for the whole site |
| 9 | Sign in with Apple is a built-in provider of the official server. It covers App Store Guideline 4.8 and includes the private relay and Apple's account notifications. Deleting one's own account, which the stores require, is already being merged (§8.1.2). | Leaving Apple until a phone exists |
| 10 | Official store builds name one server origin, fixed at build time. There is no field, setting or hidden switch for another server. Local no-login mode stays. | A server address field |

## 2. Official builds connect to the official server only

This is settled (owner, 2026-11-23; restated 2026-12-21).

- **What an official build connects to.** An official build (store,
  installer, update feed) signs in to and syncs with the official server only
  (planned: `https://app.petalbook.app`). It has no setting, field,
  environment variable, command-line flag, deep link or hidden switch that
  points it elsewhere. A deep link can only open a path (apps.md §11).
- **How to use another server.** Anyone who wants their own server clones the
  open-source client, changes the build configuration and builds it. The
  official build does not help them do it. This is RustDesk's model, which
  the owner cited.
- **Sign-in methods on the official server.** A code mailed to the address,
  password, passkey, Google, Apple and GitHub. An organization may add its own
  single sign-on. All of them run in the browser (§4.2).
- **Local no-login mode stays in official builds.** Local spaces and a
  person's own repository need no account and no server (apps.md §9.2).
  Signing in is an addition, never a gate to the app.

### 2.1 One origin, everything derived from it

The server origin is one build-time constant in each shell repository:
`build/server.json`, `{"origin": "https://app.petalbook.app"}`. It is read at
build time and compiled into the main process, never read from disk at run
time. Everything else is derived from it, never configured on its own:

| Derived value | Form |
|---|---|
| Issuer, checked as `iss` (RFC 9207) | `<origin>` |
| Authorization endpoint, token endpoint, revocation endpoint | `<origin>/oauth/authorize`, `/oauth/token`, `/oauth/revoke` |
| Client ID per platform | `<origin>/oauth/clients/desktop`, `…/ios`, `…/android` |
| Resource (RFC 8707) | `<origin>/api/app` |
| Desktop redirect | `http://127.0.0.1:<ephemeral port>/callback` (the origin does not appear in it) |
| Phone redirect | `<origin>/app/callback/ios`, `<origin>/app/callback/android` (claimed links) |
| Handoff and window | `<origin>/api/app/session`, `<origin>/app/enter`, the window's allowed origin (apps.md §7.3) |
| Engine sync | The shell passes the origin to the engine in the `--app-launch` handshake line. The engine syncs with no other origin and has no flag of its own for it. Today the engine accepts only a bare 43-character secret line; the JSON handshake with the origin is part of the desktop step (§12.5). |

The server derives its side from its own `--public-url` in the same way. Its
three first-party client IDs are `<public-url>/oauth/clients/{platform}`,
answered from code without a fetch. Any server, the official one or a
self-builder's, therefore has working app clients with no registration step.

**The official domain holds the app identities.** The OAuth client IDs and
the claimed-link associations belong to the official origin and are served
by the official server:

- `/.well-known/apple-app-site-association` lists the iOS app's
  `TEAMID.bundle` for `/app/callback/ios` and the paths of deep links.
- `/.well-known/assetlinks.json` lists the Android package and the SHA-256 of
  its signing certificate.

Both come from server flags (`--apple-app-id`, `--android-app
package:sha256,…`). Without the flags the files answer `404`, and no phone
client is offered.

### 2.2 What a self-builder changes

1. `build/server.json` in the shell repository: their own origin.
2. Their server's `--public-url` must be that origin. The client IDs, the
   resource and the issuer then follow by themselves.
3. Phones only: their own bundle ID and team ID, and their own Android
   package and signing key. These go in the shell's build configuration, and
   in their server's `--apple-app-id` and `--android-app` flags.
4. Their own sign-in providers on their server (their own Apple Services ID,
   Google client and GitHub App). The official ones are tied to the official
   domain and do not work elsewhere.
5. Their own update feed and crash-report address, and their own app name and
   icon. The PetalBook name and icon belong to the official builds.

Whether a server is available to self-builders at all depends on the server's
licence, which is a separate decision (apps.md §13). This design only makes
sure that nothing in the client hard-codes more than the one constant.

### 2.3 The server refuses app clients it did not define

The `app` resource is granted only to the server's own three client IDs, and
only with the redirect forms of §4.3. A client from `POST /oauth/register` or
any other client metadata document that asks for `resource=<origin>/api/app`
gets the authorize error page `invalid_target`, and nothing is sent to its
redirect. MCP's dynamic registration is unchanged and keeps working for MCP.
A self-built client pointed at the official server would have to claim an
official client ID and receive the redirect on the same machine (desktop) or
through the official app association (phones). On phones the association
makes this impossible. On desktop a program running on the person's own
machine is outside the threat model (apps.md §11). What keeps such a program
from using the browser's session without anyone noticing is the page: every
authorization for an app shows one, also for a device the server knows (§5.5).
The one exception is a flow in which the person has just signed in again
(`prompt=login`).

## 3. What the server has today

Checked in the server repository at `3e877118` (2026-12-21). Two more things are
taken as existing although they are in open pull requests on that day, because
those merge before this work starts: the address-first sign-in page
(`signin.emailFirst`; Core #206, Server #329) and deletion of one's own account
(Core #206, Server #327).

| Has | Where |
|---|---|
| An authorization server with PKCE S256, RFC 8707 resource indicators, RFC 9207 `iss`, client ID metadata documents, dynamic registration, loopback redirects on any port, private-use schemes | `internal/oauth`, `internal/api/oauth.go` |
| Rotating refresh tokens (`pbr_<grant>.<gen>.<tag>.<secret>`), a 60-second grace for a lost answer, any other reuse ending the grant, a 90-day idle end | `internal/oauth/service.go` (`RefreshGrace`, `IdleExpiry`) |
| A grant's sign-in proof, and `GrantGate` judging it against an organization's `signin.ssoOnly` at every request, with no query | `internal/auth/proofs.go` |
| Sessions with `client` (`web` or `app`), reserved and always `web` today; per-tenant proofs; the step-up time | `sessions` in `schema.sql`, `auth.WithClient` |
| A one-time ticket that carries a session to another host (`session_handoffs`) | `internal/auth/handoff.go` |
| Why a session ended (`session_ends`), shown to the returning browser | `internal/store/sessions.go` |
| An Apple template (form_post, client secret signed with the team's `.p8`), relay addresses marked (`email_relay`) | `internal/auth/templates.go`, `join_requests` |
| Audit kinds `login`, `grant_created`, `grant_revoked`, `sessions_ended` | `internal/auditlog/kinds.go` |
| Signing in and signing up with a code mailed to the address; the page that asks for the address first | "Signing in" in api.md |
| Export of one's own account | `internal/spaces/accountexport.go` |
| Deletion of one's own account, after 7 days or at once, canceled by signing in | "Deleting your own account" in api.md |
| SAML single logout: the provider's `LogoutRequest` ends the sessions its sign-in made (`saml_sessions`) | `internal/auth/samlslo.go` |

What it lacks: an `app` resource and grants not tied to one tenant; the
authorization server while MCP is off; first-party clients; RFC 7009
revocation; the handoff from a token to a session; devices; a person's own
view of where they are signed in (today only a site administrator sees a
person's sessions); refusal of administration to app sessions; a way to make a
signed-in browser sign in again (`prompt=login`); the asked organization on the
way from `/oauth/authorize` to the sign-in page (only `return` is sent today);
and Apple's server-to-server events.

## 4. The flow

### 4.1 Desktop, step by step

1. The person presses **Sign in** in the app (or the web content calls
   `account.signIn`). The shell makes a PKCE verifier (32 random bytes), a
   `state` (32 random bytes) and a loopback listener on `127.0.0.1`, port 0
   (the system picks it). It then opens the system browser at:

   ```
   <origin>/oauth/authorize?response_type=code
     &client_id=<origin>/oauth/clients/desktop
     &redirect_uri=http://127.0.0.1:<port>/callback
     &code_challenge=<S256>&code_challenge_method=S256
     &resource=<origin>/api/app&state=<state>
     &device=<device id, if the app has one>
     &device_name=<the computer's name, at most 80 characters>
     &device_os=windows|macos|linux
     [&tenant=<slug>] [&prompt=login]
   ```

2. The browser shows the ordinary sign-in page when it has no session, or the
   organization's when `tenant` is given. The page asks for the address first.
   What follows depends on the address: the organization's single sign-on, a
   mailed code, or the password. Passkey and the providers stay below it. The
   person may also sign up here, by the code. Every one of these ways returns to
   `/oauth/authorize` (§4.2).
3. **Consent, on a device's first sign-in**: "Sign in to PetalBook for Windows
   on NORA-LAPTOP?", with Allow and Cancel. There are no spaces or access
   levels to choose, because the app acts as the person, as a browser does.
   Approving needs a fresh session. This is the existing step-up rule for
   approving a grant (`reverify_required`); right after signing in the
   session is fresh, so it costs nothing. A known device of the same person
   gets a shorter page with one button (§5.5).
4. The browser goes to `http://127.0.0.1:<port>/callback?code=…&state=…&iss=…`.
   The shell checks the request (§12.2), answers a static page saying "Signed
   in. You can close this tab and return to PetalBook.", brings its window to
   the front, and closes the listener.
5. The shell trades the code at `/oauth/token` (with `code_verifier`,
   `redirect_uri` and `resource`). It gets an access token, a refresh token
   and the device ID (§9.3).
6. The shell asks `POST /api/app/session` (bearer: the access token) for a
   handoff ticket. It loads the window by `POST <origin>/app/enter` with the
   ticket in the body. The server sets an app session cookie and redirects to
   the path asked for (§9.5).
7. At later launches, and whenever the window's session ends, the shell
   refreshes and repeats step 6. The person sees no sign-in page.

### 4.2 Every web sign-in method works unchanged

Steps 2 and 3 are the web's own pages in the person's own browser, so nothing
about signing in is reimplemented. The address, `return` and `tenant` are kept
through every step of the page:

| Method or state | What happens in the app's flow |
|---|---|
| The address first (`signin.emailFirst`) | As on the web: the address alone, then its organization's single sign-on, a mailed code, or the password. With the setting off, the username and the password are together. |
| Mailed code, sign-up by code | As on the web, the sign-up inside the same flow included. No code is offered where single sign-on is required. |
| Password, captcha, failure caps, lockout | As on the web. The browser's password manager fills them. |
| Passkey | The browser's own WebAuthn on the official host, where passkeys are made. The app's window never runs a sign-in ceremony. |
| Google, GitHub, Apple, an organization's OIDC or SAML | As on the web. Google allows this because it is the system browser (§8.2). The identity provider's existing session in that browser is reused. |
| `sso_redirect` and `sso_first` sign-in modes, `login_hint` | As on the web. `tenant` selects the organization's page as `?tenant=` does. |
| Held session (`hold: "passkey"` or `"password"`) | `/oauth/authorize` with a held session goes to the hold page first (existing), then to consent. A held session cannot approve (`403 passkey_required`), so no device is created until the hold lifts. |
| Restricted session of a disabled account | `/oauth/authorize` itself refuses it, before any consent. Its page says "This account is disabled. You can still get your data on the web." with a link to it, and the app stays signed out. An app grant whose owner is disabled later answers `invalid_grant` with `petalbook_reason: account_disabled` (§9.3). It works again if the account is enabled. |
| Session for one organization only (made by its single sign-on through the domain rule) | It cannot approve a device: `/oauth/authorize` shows "Sign in with your own account to use the app." with a link. Whoever runs an organization's identity provider must not get a lasting sign-in to the person's whole account. |
| An organization's own host (`docs.acme.com`, `acme.<base>`) | The app never loads an organization's host; its window shows the official origin only. Signing in for that organization is `tenant=acme` on the official host. That is the same page the organization's host shows, with its providers, captcha and branding. Links to an organization's host open in the system browser. |
| An organization that requires single sign-on | A browser that is already signed in is checked against that organization's gate when `tenant` is given, and the consent page offers its verification, with a way to continue without it. The grant records the proofs of the session that approved it, per tenant (§5.4). Entering the organization from the app is judged by the same gate as a browser session (§7.3). |
| Step-up (re-verification) | Password, passkey and mailed code work inside the window through the existing `/api/session/reverify/*` routes. Where WebAuthn is not available in the window, the web hides the passkey choice as it does now. "Verify with your organization's sign-in" calls `account.reauthenticate`: the flow runs again with `prompt=login` (§5.5). |
| Terms to accept, join approval | As on the web, before consent. |

### 4.3 Redirect forms, and why

| Platform | Redirect | Why |
|---|---|---|
| Desktop | `http://127.0.0.1:<port>/callback`, IPv4 literal. The server also accepts `[::1]`; the shell uses IPv4. | RFC 8252 §7.3 and §8.3 (`localhost` is not recommended). Any program can register a private-use scheme on desktop, and an AppImage loses its scheme when moved. The server already accepts any port for a loopback redirect. |
| iOS | `ASWebAuthenticationSession` with an `https` callback, `<origin>/app/callback/ios`, verified by the apple-app-site-association file. Fallback, for systems without `https` callbacks: a private-use scheme, `app.petalbook.ios:/callback`. | The session shares Safari's cookies, so passkeys and the identity provider's existing session work. An `https` callback cannot be claimed by another app (**to verify**: the oldest iOS version with `https` callbacks, which decides whether the fallback is needed). |
| Android | Auth Tab (Chrome 137 and later) with an `https` redirect verified by Digital Asset Links, `<origin>/app/callback/android`. Fallback: Custom Tabs plus a verified App Link. | Chrome's documentation says the Auth Tab's `https` redirect requires Digital Asset Links verification. Custom Tabs is the system browser in Google's sense (§8.2). |
| macOS from the Mac App Store, if ever | As desktop. The sandbox needs the `com.apple.security.network.server` entitlement for the loopback listener (**to verify**), or `ASWebAuthenticationSession` through a small native module. | Only if a Mac App Store build is decided. The notarized `.dmg` outside the store has no sandbox requirement. |

On every platform the browser is the system's own browser or authentication
session. An embedded webview never shows a sign-in page.

### 4.4 Alternatives considered

- **Sign-in inside the window with cookies** (apps.md §8.1). Google refuses
  embedded webviews, the person cannot check the address, and the passwords
  and passkeys in their own browser are not available. Rejected.
- **A separate authorization server for apps.** It would duplicate PKCE,
  rotation, reuse detection, `iss`, the consent store and their tests, for
  two differences (no tenant binding, a device). Rejected: those differences
  are columns (§10).
- **Device authorization grant (RFC 8628, "enter this code").** It needs no
  redirect, but phishing it is well documented (an attacker starts the flow
  and sends the code). Kept only as a possible later answer for a device with
  no browser; none is planned.
- **The person's existing browser session copied into the app.** There is no
  safe way to read another program's cookies. Rejected.

## 5. The app credential

### 5.1 Shape

| Credential | Lives | Lifetime | Used for |
|---|---|---|---|
| Refresh token (`pbr_…`, existing format) | The system's credential store, through the shell (§12.3) | Rotated at every use. The grant ends after `apps.idleDays` without a refresh (default and longest 90) and at `apps.maxDays` after sign-in (default none). Lengths the site has set for sessions can shorten both (§7.3). | Getting access tokens. The shell's main process alone holds it. |
| Access token (ES256 JWT, existing) | Memory of the shell's main process, and of the engine for sync | 10 minutes | The handoff (`POST /api/app/session`), the device routes, the offline-copy sync routes, `/oauth/revoke` |
| App session (cookie, `client = 'app'`) | The account place's partition in the window | At most **24 hours**, ending with its grant | Everything the web does |
| Handoff ticket | Memory, 60 seconds, once | | One `POST /app/enter` |

Why a refresh token and not a long-lived app session: a cookie jar on disk is
the browser engine's, readable by anything that reads the profile, and it is
sent automatically. A refresh token stays encrypted by the system's
credential store, is sent only by the shell to one endpoint, and detects
copying through rotation. The 24-hour cap on the window's session bounds what
a copied cookie jar is worth. It costs one refresh and one handoff a day,
which the shell makes without the person seeing it.

### 5.2 Rotation and reuse detection

Every refresh replaces the token. What happens to the replaced one differs by
kind of grant.

**MCP grants keep today's rule.** The token replaced last, sent again within 60
seconds to the same process, gets the same answer (a lost response). Any other
reuse ends the grant at once.

**App grants need more.** A laptop that goes to sleep while an answer is on its
way wakes hours later with the old token. Under today's rule it would be signed
out and told that its sign-in was copied. So for an app grant:

- the replaced token **stays good until its successor is presented**. Presenting
  the successor, to `/oauth/token`, proves that it arrived;
- when the replaced token is used again before that, it gets a new successor.
  The one given earlier is then void. If someone presents it later, the grant
  ends: it was copied;
- once a successor has been presented, using the token before it, or any older
  one, ends the grant.

The 60-second repeat of the same answer stays for two requests at once. The cost
of the rule is that a copied token is noticed when both copies are used, not at
the first use after 60 seconds. The state is two columns, `refresh_prev_hash`
and `refresh_prev_gen` (§10).

Ending an app grant for reuse also:

- marks the device `revoked` with reason `reuse_detected`;
- ends its sessions;
- writes the audit row `app_token_reuse` (category security);
- sends the person a notice and a mail: "PetalBook signed out NORA-LAPTOP
  because its sign-in was used from two places. If you did not expect this,
  change your password and review your devices." The text links to Settings
  → Security → Devices.

The shell is the only part that refreshes. It does so one request at a time
(single-flight), so two windows or the engine never race the rotation (§12.5).

### 5.3 Scope: what an app token may call

An app access token (audience `<origin>/api/app`) is accepted on:

- `POST /api/app/session` (the handoff);
- `GET /api/app/device` and `POST /api/app/device` (§9.6);
- the offline-copy routes of the offline design, under `/api/app/copies`,
  `/api/app/git`, `/api/app/blobs` and `/api/app/spaces`, each held to the
  person's permission in the space and to the organization's gates, as a
  session is. Personal write tokens are accepted there too;
- `POST /oauth/revoke`.

Everywhere else it is refused: `403 token_scope` on `/api`, and
`401 invalid_token` on `/mcp` (the audience check already does this). An MCP
token is refused on all the routes above, and an API token on all but the
offline-copy ones.

**No administration, enforced by the server.** A session with `client =
'app'` gets `403 app_session_scope` on every route under `/api/admin/` and
every route that needs a site or organization administration key. That
includes view-as and the console's tenant scope (`PetalBook-Scope`). The web
hides those entry points in a shell (apps.md §6.5), and the server refusal
means a mistake in the web cannot open them. The person's own management
stays: account, security, devices, tokens, sessions, linked accounts, their
spaces, preferences, data export, and deletion of their own account (§8.1.2).

**Spaces are entered only as a member.** Site and organization administrators can
open spaces they are not a member of, in the browser. That way in is
administration, so it does not exist for an app: with an app session or an app
token, `openSpace` looks at the person's own membership alone, as it does for API
tokens today, and any other space answers `404 not_found`.

### 5.4 The grant has no tenant; its proofs are per tenant

An app grant is the person, not one organization. It is stored as an
`oauth_grants` row of `kind = 'app'`, bound to the personal home's tenant ID
(the column stays not null), with no spaces. Today a grant holds a single proof,
and `GrantGate` judges only that one, without `signin.passkeyRoles` and without
a longest age. An app grant instead carries `proofs`, a JSON map of the same
shape as the sessions' `proofs`: the personal home's entry is the sign-in
(method, provider, time), and an organization's entry is added when the person
passes that organization's gate.

- **One judge.** App tokens and app sessions are both judged by `GateOf`, the
  gate of browser sessions, on the grant's proofs. `ssoOnly`, `passkeyRoles`, a
  disabled organization and the age of the proof therefore hold for offline sync
  as well. `GrantGate` stays for MCP grants and API tokens.
- **A window's session starts with the grant's proofs**, their own times
  included. It is exactly as proved as the sign-in that made the grant.
- **A verification made inside the window is written to the grant too.**
  Otherwise it would be lost when the window's session is renewed the next day.
- **When a membership ends, its proof is removed** from the person's app grants,
  as it is from their sessions. Someone who is added again later does not get the
  old proof back.
- **An emergency account's proof is never copied** to a grant.
- **How old a proof may be** is §7.3.

### 5.5 Signing in again on a known device

`device=<id>` in the authorization request names the app's existing device
record. When the signed-in person owns that device and it is active:

- **there is always a page**, with one button: "Continue as Nora on
  NORA-LAPTOP". It asks for nothing else. When the session is not fresh, or the
  asked organization's gate is closed, the page asks for that verification
  first, as the consent page does;
- **the one exception** is a flow that asked for `prompt=login` and in which the
  person has just signed in or verified again. That was the confirmation, so the
  page is left out;
- the code, when exchanged, makes a **new** grant;
- the device's `grant_id` moves to the new grant. For each organization the
  newest proof of the two grants is kept, except emergency proofs;
- the old grant ends with reason `replaced`, and its sessions end with it
  (the window is about to get a new one anyway).

The audit row is `device_reauthorized`, and the person gets an in-app notice,
without mail: "NORA-LAPTOP signed in again." This is what
`account.reauthenticate` uses. A sign-in after the grant expired does not: that
device has ended, and the paragraph on ended devices below applies.

Why not skip the page: the device's ID is not a secret. Any program on the
computer could open the address in the browser, and with a signed-in browser it
would get a lasting credential without anyone seeing a page.

A device ID that is not the person's is treated as absent. For an ID that is the
person's own but whose device has ended (signed out, revoked or expired), a new
device record is made, with consent, `device_added` and its mail, and the old
record is marked **superseded** by it. In both cases the install id of the
offline design stays the same, so the copies on the device keep their rows
(server-spaces-offline.md §5.3).

**`prompt=login`.** A signed-in browser that is sent to the sign-in page is sent
straight back, which would be an endless loop. So `/oauth/authorize` sends the
browser to `/login?reauth=1` with the time at which the flow started, signed by
the server. With `reauth=1` the page shows the sign-in form also to a signed-in
person. `/oauth/authorize` goes on only when the session's sign-in or
re-verification is newer than that time; a time with a wrong signature is
refused. With `tenant`, that organization's gate is checked as well.

### 5.6 Storage on each platform

| Platform | Refresh token | Fallback |
|---|---|---|
| Windows | Electron `safeStorage` (DPAPI), the encrypted value in `account.json` | None needed |
| macOS | `safeStorage` (a Keychain-held key) | None needed |
| Linux | `safeStorage` with a real Secret Service or KWallet backend | When `safeStorage.getSelectedStorageBackend()` reports `basic_text` (exact behaviour **to verify**, apps.md §14), nothing is written. The person signs in at each launch, and the app says why once. |
| iOS | Keychain, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` (not in backups, not synced) | None |
| Android | Encrypted with a non-exportable Android Keystore key | None |

Access tokens and tickets are never written to disk on any platform.

**Reserved: proof of possession.** `app_devices.key_thumbprint` is reserved
for DPoP (RFC 9449) with a key in the Secure Enclave, Android Keystore or
TPM. A copied refresh token would then be useless without the key. It is not
built in this milestone: desktop key storage differs on each system, and
rotation with reuse detection already catches a copied token once both copies
have been used (§5.2).

## 6. Devices

### 6.1 The record

One record per installed app that signed in, kept by the server (§10):

- `id`;
- `platform` (`desktop`, `ios` or `android`) and `os`;
- `name`: from the app, at most 80 characters, renamable by the person;
- `appVersion`: from `PetalBook-Client`, updated at most once an hour;
- `created`;
- `lastSeen`: at refresh and handoff, written at most once an hour;
- `state`: `active`, `signed_out` (the person signed out on the device),
  `revoked` (ended from elsewhere), or `expired` (the grant idled out);
- `ended` and `endedBy`;
- `supersededBy`: the newer record of the same installed app, when it signed in
  again after this one had ended (§5.5);
- `wipe`: `none`, `requested` or `done`;
- `unsynced`: the number of pages with unsynced changes, as the device last
  reported it, and `unsyncedAt`, when it did. Both are `null` until the first
  report (§6.4).

The record keeps no IP address. The sign-in that made it is in the audit log
with the address, as every sign-in is.

### 6.2 In the person's security settings

A new part of Settings → Security, **Devices**, lists the person's devices,
the current one marked "This device". Each row shows:

- name and platform;
- version;
- "Last active 2 hours ago" (a relative time, the exact time on hover);
- for ended devices, "Signed out on 2026-12-20", for 90 days, or for 400 while a
  removal is waiting.

Actions:

- **Rename**.
- **Sign out**: ends the device's grant and sessions now. The app shows the
  account as signed out at its next contact and keeps its offline copies,
  read-only, until the person signs in there again. The row says so.
- **Sign out and remove data**: the same, and the device deletes this
  account's data at its next contact (§6.4), **unsynced changes included**. This
  asks for re-verification: the action is protective, but an attacker in a
  session could otherwise destroy a device's unsynced work. The dialog shows the
  number first and says how old it is: "NORA-LAPTOP last reported 3 pages with
  changes that have not reached the server, 2 hours ago. The number may be out
  of date. These changes will be lost." A device that never reported says that
  the number is unknown. The action is also offered on a device that has already
  ended, except one that signed out by itself (it removed its data then) and a
  superseded record (§6.3).

Site administrators see a person's devices on the person's page of the
administration, beside sessions, and may sign one out (the existing rule for
acting on an account: a site key and step-up). Organization administrators
see no devices. Devices are the person's account, not a membership
(owner, 2026-11-29). An organization that does not want apps
in it uses `apps.access` (§7).

The same section gains the person's **browser sessions**. The server lacks a
person-facing list of their own sessions today, and a devices list without it
would be odd. It shows browser, method, last used and "Sign out", and
`DELETE /api/account/sessions` ends all other browser sessions. An app's window
sessions are in neither: one that was ended here would come back by itself a
moment later, since the app would renew it. Apps are ended in Devices. The same
routes for administrators already exist.

### 6.3 What ending a device does

What happens to the offline copies is not repeated here: every ending has one
row, with its value of `copies`, in the shared table of
[server-spaces-offline.md §3.6](server-spaces-offline.md#36-when-a-credential-ends).
This table says what ends on the server and what the app is told. One function
ends a device: grant, window sessions and device state in one transaction, then
the in-process caches. Every trigger uses it.

| Trigger | Grant and window sessions | Device state | `petalbook_reason` at the next refresh |
|---|---|---|---|
| Sign-out in the app | Ended by the app (`/oauth/revoke`, then `POST /api/logout`). The app asks about unsynced changes first and removes the copies itself | `signed_out`, by `device` | `device_signed_out` |
| "Sign out" in Devices, by the person or a site administrator | Ended at once | `revoked`, by `self` or `admin` | `device_signed_out` |
| "Sign out and remove data" | As above | `revoked`, `wipe = requested` | `device_wipe`, with a `wipe_receipt` |
| "Remove data" on a device that has already ended | Already ended | `wipe = requested` | `device_wipe`, with a `wipe_receipt` |
| A site administrator ends all of the person's sessions, or sets a temporary password | Ended. Otherwise the app would make itself a new session | `revoked`, by `admin` | `device_signed_out` |
| The person changes their password | The grant stays; window sessions end with the other sessions | `active` | None: the app renews its session, nothing visible |
| Account disabled | The grant is kept and refused while the account is disabled; window sessions end, `reason: disabled` | `active` | `account_disabled` |
| Own deletion asked for (7 days) | Ended | `revoked`, by `self` | `device_signed_out` |
| Account deleted by an administrator, still restorable | Ended | `revoked`, by `admin` | `device_signed_out` |
| Account gone for good (purged) | Ended; the proofs and the device's name are erased | `revoked`, by `system`, `wipe = requested` | `account_deleted`, with a `wipe_receipt` |
| Not used for `apps.idleDays`, or past the longest age | Ended by the sweep | `expired` | `expired` |
| Refresh token used twice | Ended | `revoked`, `reuse_detected` | `reuse_detected` |
| Signed in again on the same device | The old grant ends | `active`, with the new grant | `replaced`, to the old token |
| Logout sent by the identity provider (SAML) | The sign-in of the device: ended. Another organization's proof: the grant stays without that proof, and its window sessions end | `revoked`, by `system`; or `active` | `device_signed_out`; or none |
| Sign-in provider deleted, or Apple reports that the person stopped using it (§8.1.1) | Ended when it was the device's sign-in | `revoked`, by `system` | `device_signed_out` |
| Membership of an organization ends | Both stay, without that organization's proof | `active` | None |
| Membership of an organization suspended | Both stay; that organization's spaces are closed until the suspension is lifted | `active` | None |

- **A SAML sign-in is recorded on the grant** (provider, `NameID`,
  `SessionIndex`), as it is on a session. The provider's logout ends only
  sessions today, and the app would sign itself in again a minute later.
- **A scheduled deletion of the account** is canceled by a real sign-in only.
  Refresh and handoff are never counted as one.
- **A password change does not end app grants**, for the same reason it does not
  end tokens and grants today: the person changing their password is usually on
  one of these devices. The notice says "Your devices stay signed in; review
  them in Devices." with the link.

**Ended grants are kept.** Revoking deletes the grant's row today, so nobody
could be told a reason. An ended app grant stays, with `ended` and
`end_reason`, for 90 days, and for 400 days when its copies are to be removed or
a removal is waiting. After that its token is unknown, and an unknown token
never removes anything. While a deleted account can still be restored (up to 365
days, by `recycle.days`), its ended grants are not swept, so the purge can still
turn them into a removal. The tombstone of a purged person stays as long as their
ended grants do (§10).

**Who learns of a removal, and who gets the receipt.**

- **Any genuine token of the device** is told `copies: remove` and the reason.
  The generation in a token is signed, so an old one is recognized without its
  hash. It says nothing worth protecting: the holder is asked to delete data.
- **The receipt** goes only to the last live token, or to the one before it when
  its successor was never presented (§5.2: the answer was lost). Only the holder
  of the receipt can confirm. A stale copy of an older token cannot make the
  server say that data was removed.
- **The app keeps its dead token** after it was signed out from elsewhere, for
  this alone: "Remove data" may be asked for days later. It asks at start, on
  "Sync now" and at most once an hour, until the token is unknown or the person
  signs in again.

**A superseded device.** When an app signs in again after its device had ended,
the old record gets no more removals: `409 conflict`, and its row in Devices
points to the new one. Otherwise a click on the old row would delete the data of
a device that is in use. A removal that was **already waiting** at that moment is
delivered in the exchange answer (§9.3), so it works even when the app has lost
its old token. The app removes the old data and confirms before it uses the new
sign-in. The removal of single spaces is keyed by install, so it simply goes on
with the new record.

### 6.4 Removing data at the device, and what the two designs agree on

The offline-copy design ([server-spaces-offline.md](server-spaces-offline.md))
owns what lives on the device. The same list is in its §5.7.

1. **Scope of a removal.** It deletes the offline copies of this account's server
   spaces, the account place's window data (cookies, storage, cache of its
   partition), and the stored refresh token. It never touches local spaces or
   the person's own-repository spaces. Those are the person's files on their
   computer, not the account's.
2. **One signal.** An app is told only in the answer to a refused refresh, over
   TLS from the pinned origin (and once in the exchange answer, §6.3): `copies`,
   with `keep`, `release` or `remove`, and `remove`, a list of single spaces.
   They are the same two members a personal token gets on the device routes.
   Nothing else (no push, no deep link, no page) can start a removal. A single
   space can also be named in the answer to a sync (`remove` in heads).
3. **An answer without `copies` never removes anything.** An unknown token leaves
   the copies read-only.
4. **Confirmation.** After deleting, the device posts the receipt to
   `POST /oauth/device/wiped` (§9.6). The device becomes `wipe = done`, the
   audit row `device_wiped` is written, and the person gets a notice, unless the
   account is gone. The copies of organizations' spaces on it are marked as
   removed, so their consoles stop waiting. It is the same audit kind for a
   token's device. A device that never comes back stays
   `requested`. The list says "Waiting for the device to connect", so nobody is
   told data is gone when it is not.
5. **Unsynced count.** The app reports it through `POST /api/app/device` only:
   when the number changes, and at the handoff. Applies do not carry it. It is
   always the device's last report, for the whole device. The numbers per space,
   which the offline design shows, come with the heads call.
6. **Copies are keyed by person, install and space**, not by grant or device,
   because both change when the person signs in again.
7. **Device ID in tokens.** App access tokens carry `did` (the device ID), so
   the sync routes can log and limit per device without a query.
8. **A signed-out device writes nothing.** Revocation stops the access tokens at
   once (the grant cache), so a sync started after it is refused. Unsynced
   changes stay on the device, read-only, until the person signs in there again
   (they then sync) or asks for the data to be removed.
9. **Organization administrators** see and remove copies of their own
   organization's spaces (server-spaces-offline.md §3.7). They still see no list
   of a person's devices.
10. **The offline work does not wait for this one.** It is built on personal
    tokens; slice A3 adds the app's sign-in to its credential interface.

### 6.5 Audit rows and notifications

New audit kinds (in `internal/auditlog/kinds.go`, all with `user`, `device`,
`platform` and `client`):

| Kind | Category | When |
|---|---|---|
| `device_added` | signins | A new device's grant was made. The row has `method` and `provider` of the sign-in, and the browser's address as every sign-in row does. |
| `device_reauthorized` | signins | A known device signed in again (§5.5) |
| `device_signed_out` | security | Ended from Devices or by an account event (`by: self`, `admin` or `system`), or by the app itself (`by: device`) |
| `device_wipe_requested` | security | "Remove data" was asked for (§6.3) |
| `device_wiped` | security | The device confirmed that it removed the data (§6.4). The offline design uses the same kind for a device with a personal token. |
| `device_expired` | security | The sweep ended an idle grant (written once per device) |
| `app_token_reuse` | security | §5.2 |
| `app_access_refused` | signins | `apps.access` or `apps.platforms` refused an authorization or entry into an organization (§7) |

The existing `grant_created` and `grant_revoked` are not written for app
grants. Device rows replace them, so one act is never two rows.

Notifications (a new kind, `device_added`, in-app and mailed, not optional):
"A new device signed in to your account: PetalBook for Windows on
NORA-LAPTOP, 2026-12-21 10:04 UTC. If this was not you, sign it out in
Settings → Security → Devices and change your password." The mail is **security
mail**: it is kept in the outbox until sent, is not held to the hourly
allowance, and is sent even when the person turned other mail off. The existing
account notice is held to that allowance and dropped when it is spent, so it is
not used. Mail goes only to a verified address, and only where mail is set up;
the in-app notice always appears. The device that just signed in does not show
the notice to itself. Other notices: `device_reauthorized` (§5.5, in-app only),
`device_reuse` (§5.2) and `device_wiped` (§6.4).

## 7. Organization and site policy

### 7.1 Settings

New keys in `internal/settings/registry.go`. Each has the layers and the
`allow`/`tighten`/`restrict`/`lock` rule of every layered key:

| Key | Kind | Layers | Default | Stricter |
|---|---|---|---|---|
| `apps.access` | choice `allow` < `refuse` | S, T | `allow` | `order` |
| `apps.platforms` | list of `desktop`, `ios`, `android`, or `["*"]` | S, T | `["*"]` | `subset` |
| `apps.idleDays` | limit, 1–90 | S, T | 90 | `lower`; default rule `tighten` |
| `apps.maxDays` | limit, 1–3,650, or none | S, T | none | `lower`; default rule `tighten` |

Ninety days is both the default and the longest `apps.idleDays`: the owner's rule
is 90 days without use, which the site and organizations may only shorten.

**What a site value does.** It governs everything: `apps.access: refuse` at
the site makes `/oauth/authorize` for the `app` resource show "Apps are turned
off on this server." and issues no grant. `apps.idleDays` and `apps.maxDays`
at the site (the personal home's layer) are the grant's lifetimes.

**What an organization's value does.** It governs entering that organization
from an app, never the person's own sign-in (owner 2026-11-29; "Security rules
per organization" in api.md). An app session whose request acts in an
organization that has:

- `apps.access: refuse`, or a platform not in its `apps.platforms`: the
  answer is `403 app_refused` with `tenant`. The web shows "Acme does not
  allow the PetalBook app. Open Acme in your browser." with
  `link.openExternal`. Its spaces in the app's lists are shown as such, not
  hidden. The person's other places keep working.
- a longest age or an idle time that the grant's proof for it has passed (§7.3):
  the gate treats the proof as expired. The web offers "Verify with Acme's
  sign-in", which runs `account.reauthenticate` with `tenant`. Only that
  organization asks; the app stays signed in.

The site's administrators may lock any of them, as for every key. Like every
sign-in-related key they are read from the settings cache with no query per
request.

**No setting for consent or step-up.** Every authorization shows a page, except
right after `prompt=login` (§5.5), and approving always needs a fresh session,
by the existing rule for approving a grant. There is nothing to turn off, so
there is no key.

Offline copies have their own key, `features.offline`, in the offline design. It
is not duplicated here.

### 7.2 Single sign-on only organizations

The rule is the one browser sessions have, applied to the grant's per-tenant
proofs by the same gate (§5.4). The grant rule of api.md ("Tokens and grants
under an organization's single sign-on") is not enough: it knows a single proof,
and neither `passkeyRoles` nor an age.

- The person's own sign-in into the app follows the site, as on the web.
- Entering an organization with `signin.ssoOnly` needs that organization's
  single sign-on in the grant's proofs. If it is missing, the answer is
  `403 tenant_sso_required` with `start`, and the web offers
  `account.reauthenticate` with `tenant`. The browser goes to the
  organization's single sign-on, and the device's new grant carries the
  proof.
- The same holds for offline sync, which uses the access token and no window.
- Turning `ssoOnly` on later takes effect at the next request, with no query.
  Turning it off lets the same grant in again. Nothing is revoked.

**The Apple button and organizations.** Apple is a site social provider like
Google and GitHub, so `signin.social` (`subset`) already decides where it is
offered:

- The site's own sign-in page, which the app opens when no `tenant` is given,
  lists Apple beside Google and GitHub (§8.1.1).
- An organization's page lists only what its `signin.social` keeps. A
  `signin.ssoOnly` organization lists none, as now.
- An organization that keeps Google or GitHub but drops Apple from its own
  page gets a warning on its settings page: "The app stores require Sign in
  with Apple wherever another social sign-in is offered." It is not refused,
  because the requirement applies to the app as a whole, and the app's entry
  is the site's page. The site may lock `signin.social` to keep Apple
  everywhere.

### 7.3 Session lengths: who caps what

A browser session ends after 30 days without use and after 90 days in any case,
by default (`sessions.idleDays`, `sessions.maxDays`). For an app the second one
would end daily use, against the owner's answer. So `sessions.*` applies to apps
**when it was set explicitly**, by the site or by the organization, whatever the
value: an explicit 90 counts, and so does an explicit 120. An untouched default
does not. The settings service cannot tell the two apart for the site's value
today; A3 adds that marker.

| Thing | Bounded by |
|---|---|
| The device grant, idle | `apps.idleDays` of the personal home's layer, and `sessions.idleDays` there when set explicitly; the shorter one |
| The device grant, longest age | `apps.maxDays` there, and `sessions.maxDays` there when set explicitly; the shorter one |
| The window's app session | 24 hours, and the grant |
| An organization's proof, longest age | `apps.maxDays` of the organization, and its `sessions.maxDays` when set explicitly **or when the organization requires its own single sign-on** (the open question of §16); the shorter one |
| An organization's proof, idle | `apps.idleDays` of the organization, and its `sessions.idleDays` when set explicitly; the shorter one |
| Entering an organization at all | Its `apps.access`, `apps.platforms`, `ssoOnly` and `passkeyRoles` |

**Idle time is judged at refresh.** Each window session is new, so it cannot show
how long someone was away. At a refresh that comes more than 24 hours after the
last one, every organization whose idle time has passed loses its proof on the
grant.

**App sessions are counted apart from browser sessions.** A person keeps their 50
newest sessions, and an app makes a new one every day, so a few devices would
push out every browser. A grant keeps at most two window sessions, and they do
not count toward the 50.

## 8. Platform and store requirements

Sources were checked on 2026-12-21. They are cited by number and link, so
that a reviewer can check again before each submission, because these texts
change.

### 8.1 Apple (App Store, iOS and a possible Mac App Store build)

#### 8.1.1 Guideline 4.8, Login Services

The rule: an app that uses a third-party or social login for the primary
account must also offer a login service that:

- limits the data it collects to name and email address;
- lets the person keep their address private;
- does not collect interactions for advertising without consent.

The exceptions are: an app that uses only the company's own accounts; an
alternative marketplace; an education, enterprise or business app with an
existing organization account; a government ID; and a client of a specific
third-party service
([App Review Guidelines 4.8](https://developer.apple.com/app-store/review/guidelines/#login-services)).

**We fall under it.** The official server offers Google and GitHub, and none
of the exceptions applies to a general notes app.

**We pick Sign in with Apple** as a built-in social provider of the official
server, shown wherever Google and GitHub are. It meets all three conditions,
reviewers know it, and the server already has the template
(`internal/auth/templates.go`, form_post, the `.p8`-signed client secret),
kept for this purpose (owner, 2026-11-23). We
rejected writing our own "equivalent" login, because nothing about it would
be cheaper or more private than email and password, which we already have.

Server work, in slice A8 (§15):

1. **Turn Apple on for the official site.** Register a Services ID with the
   return URL `<origin>/api/auth/oidc/apple/callback` and the team's key.
   This is operations work, but it needs the Apple Developer account (the
   open signing-identity question in apps.md §13).
2. **Private relay.** Apple relays mail to `@privaterelay.appleid.com`
   addresses only from registered sending domains with SPF and DKIM. Register
   the official mail domain in the developer account. The server already
   marks relay addresses (`email_relay`), so a relay address never claims or
   moves an account by its address. Mail to an address that Apple says is
   disabled is skipped and shown as "Not delivered: forwarding is off at
   Apple" in the account (a new column on addresses, `undeliverable`, §10).
3. **Server-to-server notifications.** `POST
   /api/auth/apple/{slug}/events` receives Apple's signed events. The server
   verifies the JWS against Apple's keys (`iss` `https://appleid.apple.com`,
   `aud` our Services ID), and handles each event once by its subject, type
   and time (Apple may repeat them). The handling:
   - `email-disabled`: mark the address undeliverable.
   - `email-enabled`: clear the mark.
   - `consent-revoked`: unlink the Apple identity from the account, end the
     sessions and device grants whose sign-in was this Apple identity, audit
     `identity_unlinked` with `by: apple`, and notify the person. The account
     and its data stay: Apple tells us the person stopped using Apple with
     us, not that they asked us to delete anything.
   - `account-deleted` (Apple ID deleted): the same as `consent-revoked`.

   Apple's own technote names the event strings inconsistently
   (`account-delete` and `account-deleted` both appear). The handler accepts
   both, and records an unknown type without acting on it
   ([Processing changes for Sign in with Apple accounts](https://developer.apple.com/documentation/signinwithapple/processing-changes-for-sign-in-with-apple-accounts),
   [TN3194](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)).
4. **Keep Apple's refresh token** from each Apple sign-in, sealed like the
   other provider secrets, in the identity link's existing `refresh_enc` column
   (`linked_accounts`). The loop that renews repository tokens must skip these
   rows. On deletion of the PetalBook account, and when the person unlinks
   Apple, the server calls Apple's `/auth/revoke` through a retried job, so a
   deletion never waits for Apple. TN3194 expects this on account deletion.
5. **No native Apple button in the first iOS release.** Apple's web flow runs
   in `ASWebAuthenticationSession` like every other provider. If review asks
   for the native sheet, the iOS app can later send Apple's identity token
   and code to a token-exchange grant of ours. It is reserved, not designed.

#### 8.1.2 Guideline 5.1.1(v), account deletion inside the app

The rule: an app that lets people create an account must let them start
deleting it inside the app. Apple's support page adds:

- a link to a web page may complete the process;
- deactivation alone is not enough;
- deletion may take time if the person is told how long and told when it is
  done;
- a later date may be offered only beside an option to delete now.

([Guidelines 5.1.1(v)](https://developer.apple.com/app-store/review/guidelines/#data-collection-and-storage),
[Offering account deletion in your app](https://developer.apple.com/support/offering-account-deletion-in-your-app/).)

**We meet this with the deletion of one's own account** (Core #206, Server #327;
"Deleting your own account" in api.md). It is the person's own management, not
administration, so the app has it: Settings → Account → Delete account, the same
web page in the window. It takes effect after 7 days, or at once when the person
chooses that, and signing in within the 7 days cancels it. Those are the terms
Apple asks for: a later date beside an option to delete now, with the length
said.

What it means for devices is in §6.3: asking for the deletion ends every device,
a refresh or a handoff never cancels it, and once the account is gone the devices
remove their copies. The one part still to be built is the call to Apple's
revoke (above).

#### 8.1.3 System browser or `ASWebAuthenticationSession`

The guidelines do not name a sign-in API. 5.1.1(vii) asks that
`SFSafariViewController` be visible when used, and 2.5.6 asks for WebKit for
browsing. On iOS we use `ASWebAuthenticationSession`: it is the system's
sign-in session (Safari's cookies, passkeys and password manager), it is
not an embedded webview, and Google accepts it. On macOS the desktop app uses
the default browser (RFC 8252). `ASWebAuthenticationSession` is only needed if
a sandboxed Mac App Store build cannot listen on loopback (§4.3).

#### 8.1.4 Review demo account (2.1(a))

Review needs a working demo account and a live server
([Guidelines 2.1](https://developer.apple.com/app-store/review/guidelines/#app-completeness)).

- We keep an ordinary password account on the official server, in a
  dedicated organization `app-review`, with a sample space. It has no
  special code path and no flag, so review sees exactly what people get.
- Its password is rotated after each review and kept in the release
  secrets.
- Review may test account deletion on it. The release checklist re-creates
  it from a script after each submission.

### 8.2 Google Play and Google sign-in

- **Account deletion** ([Play Console Help, account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111)).
  An app that lets people create an account needs two things:
  - an in-app path to delete the account and its data (a link from the app
    to the web resource is allowed);
  - a web link, entered in the Data safety form, where people can request
    deletion without the app. The page must name the app or developer as on
    Play.

  Data kept for security, fraud prevention or the law must be disclosed. The
  deletion itself exists (§8.1.2). A8 adds a public page,
  `<origin>/account/delete`. Signed in, it is the delete page. Signed out, it
  explains the process and asks the person to sign in, which works without
  the app. The privacy statement (5.15) lists what is kept after deletion:
  the audit rows, for their retention period.
- **Data safety form.** Sign-in collects:
  - name, email address and user IDs (account);
  - the device name, platform and app version (the device record);
  - IP addresses in the audit log of sign-ins (security, fraud prevention);
  - crash reports only when the person presses "Send report" (apps.md §13).

  No advertising and no sharing. The form is filled in from this list, and a
  change to the device record or the audit's fields updates it.
- **Google sign-in in an embedded webview is blocked**
  ([Google Developers Blog, 2021](https://developers.googleblog.com/2021/06/upcoming-security-changes-to-googles-oauth-2.0-authorization-endpoint.html):
  `disallowed_useragent`). Our Google sign-in is a step on our own web page
  in the system browser: Auth Tab or Custom Tabs on Android, the default
  browser on desktop, `ASWebAuthenticationSession` on iOS. It is never in a
  webview, so it is not affected. We do not use Credential Manager's native
  "Sign in with Google", because the account is ours and Google is one of
  several ways in. It could be added on Android later through the same
  token-exchange reservation as Apple's native sheet.
- **App Links.** The Android redirect needs `assetlinks.json` on the official
  host (§2.1) and, for Auth Tab, its verification
  ([Auth Tab guide](https://developer.chrome.com/docs/android/custom-tabs/guide-auth-tab)).

### 8.3 Microsoft Store, macOS notarization, Linux

- **Microsoft Store** ([Store Policies 7.20](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies),
  effective 2026-10-22):
  - 10.3.1: a working demo account in the certification notes (the same
    review account);
  - 10.3.2: the server must be live;
  - 10.5: a privacy policy URL, and personal information sent securely.

  There is no requirement for account deletion or a particular login
  service. WAM (Windows' account broker) is optional and not used, because
  our accounts are not Microsoft accounts. The loopback redirect works
  unchanged in a packaged (MSIX) app (**to verify** that the loopback
  listener needs no extra capability in the package). The first release is
  the NSIS installer (apps.md §6.7 S3), outside the Store.
- **macOS notarization** of the `.dmg` has no sign-in rules. Guideline 4.8
  and 5.1.1(v) apply only if we later ship through the Mac App Store, and
  then they are met by the same server work.
- **Linux** has no store rules for sign-in. The one sign-in concern is the
  credential store (§5.6). A Flathub build, if ever, needs the Secret Service
  portal permission (**to verify**).

### 8.4 Mainland China (note only)

A mainland-China launch is a separate deployment (owner 2026-11-23), so a
separate build flavour with its own origin constant (§2.1), its own client IDs
and associations, and WeChat and phone-number sign-in when they come. Guideline
4.8 applies there too: WeChat is a third-party login, so Apple stays offered.
China's app stores have rules of their own (filings, real-name rules) that are
out of scope here. Nothing in this design assumes one origin per codebase.

## 9. Endpoints

These follow docs/api.md's conventions. The OAuth endpoints answer in OAuth's
shape (`error`, `error_description`); the `/api` ones in the API's
(`error`, `message`). The text below goes into api.md's "OAuth for MCP
clients" section, renamed "OAuth: MCP clients and apps", and a new section,
"Apps and devices".

### 9.1 Discovery

- `GET /.well-known/oauth-authorization-server` adds
  `revocation_endpoint` (`/oauth/revoke`) and
  `revocation_endpoint_auth_methods_supported: ["none"]`.
- `GET /.well-known/oauth-protected-resource/api/app`:
  `{"resource": "<origin>/api/app", "authorization_servers": ["<origin>"],
  "bearer_methods_supported": ["header"]}`.
- `GET /oauth/clients/{desktop|ios|android}`: the client ID metadata document
  of the first-party client, made from `--public-url`:

  ```json
  {"client_id": "https://app.petalbook.app/oauth/clients/desktop",
   "client_name": "PetalBook for desktop",
   "redirect_uris": ["http://127.0.0.1/callback", "http://[::1]/callback"],
   "grant_types": ["authorization_code", "refresh_token"],
   "response_types": ["code"], "token_endpoint_auth_method": "none"}
  ```

  In this milestone only `desktop` is offered. `ios` and `android` answer `404`
  and are refused until their association flags are set (§2.1). Then `ios` lists
  `<origin>/app/callback/ios` and `app.petalbook.ios:/callback`.
  `android` lists `<origin>/app/callback/android`. The documents are served
  for transparency; the server never fetches its own.
- `GET /.well-known/apple-app-site-association` and
  `GET /.well-known/assetlinks.json`: from `--apple-app-id` and
  `--android-app`, otherwise `404`.
- `GET /app/callback/{ios|android}`: when the system did not hand the link to
  the app, a page saying "Open PetalBook to finish signing in." with no
  script. The code in the address is useless without the app's verifier.

### 9.2 `GET /oauth/authorize` for apps

The parameters are those of §4.1. In addition to today's checks:

- `client_id` is one of the three first-party IDs, and `redirect_uri` is one
  of that client's forms (loopback with any port for desktop). Otherwise the
  error page shows `invalid_request` and nothing is redirected.
- `resource=<origin>/api/app` with any other client: the error page shows
  `invalid_target` (§2.3).
- `scope` is ignored for apps. The grant is the person.
- `device_name`: 1–80 characters after trimming, control characters removed.
  If missing, the page uses the platform's name ("Windows computer").
  `device_os` is one of the client's systems.
- `tenant`: a slug. It selects the organization's sign-in page and which
  organization's gate is checked for its proof. A browser that is already
  signed in is checked against that gate too, and the consent page offers its
  verification (§9.3). An unknown slug is ignored, as `?tenant=` is on the
  sign-in page.
- `prompt=login`: the existing browser session is not enough. The browser goes to
  `/login?reauth=1&since=<signed start time>&return=…`, and the flow goes on only
  after a newer sign-in or re-verification (§5.5).
- A restricted session and a session for one organization only are refused here,
  each with its own page (§4.2).
- `apps.access: refuse` at the site, or the client's platform not in the
  site's `apps.platforms`: the error page says "Apps are turned off on this
  server" (`access_denied`, shown, not redirected), and the row
  `app_access_refused` is written.
- The existing caps hold: 20 requests waiting per person, 1000 per server.
  An authorization without a session sends the browser to
  `/login?return=…&tenant=…`. Today only `return` is sent; `tenant` is new.

### 9.3 Consent and the token answer

`GET /api/oauth/consent?req=…` answers, for an app request:

```json
{"kind": "app", "client": {"name": "PetalBook for Windows", "id": "https://app.petalbook.app/oauth/clients/desktop"},
 "device": {"name": "NORA-LAPTOP", "platform": "desktop", "os": "windows", "known": false},
 "tenant": {"slug": "acme", "name": "Acme", "code": "tenant_sso_required", "start": "…"},
 "redirectHost": "127.0.0.1", "user": {"id": "01JD3K7A2M", "name": "Nora"}}
```

`device.known` is true for a known device (§5.5) and selects the page with one
button. `tenant` is there when the request named an organization. Its `code` and
`start` are there while its gate is closed; the page then offers that
verification, and a way to go on without it.

There are no `spaces`, `tenants` or `scopes`. `POST /api/oauth/consent`
takes `{"req", "approve"}` and may also carry `"deviceName"`, so the person
can rename the device here. The rules are the existing ones: a session, no
token, the cross-site rules, `reverify_required` when the session is not
fresh, `403 passkey_required` for a held session, and a refusal for the sessions
`/oauth/authorize` does not let through (§4.2). In addition, `409 device_limit`
applies when the person has 20 active devices; the page lists them with "Sign
out" beside each.

`POST /oauth/token` is unchanged in form. For an app grant the `200` answer
adds:

```json
{"access_token": "…", "token_type": "Bearer", "expires_in": 600, "refresh_token": "pbr_…",
 "petalbook_device": "01JF0D3V1C"}
```

When the exchange was made with the ID of a device that had ended while a removal
was waiting, the answer also carries that removal, as a refused refresh would:
`"copies": "remove"` or `"remove": […]`, and `wipe_receipt`. It is about what the
app kept before this sign-in. The app deletes it and confirms before it does
anything else (§6.3).

A refused refresh of an app grant answers `400 invalid_grant` with extra
members, whenever the token is one the server knows:

```json
{"error": "invalid_grant", "error_description": "This device was signed out.",
 "petalbook_reason": "device_wipe", "copies": "remove", "remove": [], "wipe_receipt": "pbw_…"}
```

- `copies` is `keep`, `release` or `remove`, by the shared table
  (server-spaces-offline.md §3.6).
- `remove` lists single spaces whose copies are to be removed (left out when
  there are none).
- `wipe_receipt` is there when either asks for something to be deleted and the
  token may confirm it (§6.3).

`petalbook_reason` is one of:

- `device_signed_out`;
- `device_wipe` (always with `copies: "remove"`);
- `account_disabled`;
- `account_deleted` (always with `copies: "remove"`, and with a receipt like any
  removal: the person is gone, but an organization may be waiting for the
  confirmation, server-spaces-offline.md §3.7);
- `expired`;
- `reuse_detected`;
- `replaced`;
- `app_refused` (the site turned apps off).

All of these members are absent for an unknown or malformed token, and the app
then deletes nothing. Telling the holder of a once-valid refresh token why it
stopped working tells it nothing it could not try.

The access token's claims add `did` (the device ID) and `kind: "app"`.

### 9.4 `POST /oauth/revoke` (RFC 7009)

The body is `application/x-www-form-urlencoded`, with `token` (a refresh token
or an access token), optional `token_type_hint`, and `client_id`. The answer
is `200` with an empty body, whatever the token was, as RFC 7009 asks. For an
app grant it ends the grant and its sessions, and marks the device
`signed_out` by `device`. MCP clients may use it too. It takes no cookies
and answers every origin, like `/oauth/token`.

### 9.5 The handoff

**`POST /api/app/session`** takes an app access token as the bearer and the
body `{"to": "/s/01JD3K8Q7Z", "tenant": "acme"}` (both optional). It answers
`200 {"ticket": "pbt_…", "expires": "…"}` with `Cache-Control: no-store`.

- The ticket is 32 random bytes, kept as a SHA-256 hash in memory for 60
  seconds, used once, and bound to the grant and the `to`.
- `to` must be a local path (`/` and not `//`, no scheme). Otherwise the
  answer is `400 invalid`.
- `426 client_too_old` (with `download`) when `PetalBook-Client` is below the
  minimum (apps.md §10).
- `401 token_*` as for every token.

**`POST /app/enter`** takes `application/x-www-form-urlencoded`
`ticket=pbt_…`.

- **Where the request comes from is judged by `Sec-Fetch-Site` first.** `none`
  (typed, or opened by the program itself) and `same-origin` are accepted;
  `same-site` and `cross-site` get `403 forbidden`, whatever `Origin` says. A
  shell's `loadURL` with post data sends `none`, and may send `Origin: null` with
  it, which is accepted only with `none`. Without a `Sec-Fetch-Site`, as from a
  shell-side fetch, a request that carries an `Origin` other than the server's
  own is refused. A page on another site that posts a form sends `cross-site`.
  This is what stops a login CSRF that would sign the victim's browser into an
  attacker's account. The headers Electron really sends are checked with a small
  program before A3 freezes this route (**to verify**).
- With a valid ticket it makes a session (`client = 'app'`, `grant_id`,
  `device_id`, the grant's proofs), sets the session cookie with `Max-Age` 24
  hours, and answers `303` to `to`. With `Accept: application/json` it answers `204` and
  the cookie, which the shell uses to renew without reloading (§12.4).
- **Freshness.** The new session is fresh for step-up only within 10 minutes of
  the sign-in or re-verification time in its proofs. The handoff itself never
  makes it fresh.
- A grant keeps at most two window sessions; making a third ends the oldest.
- A ticket that is not good (unknown, used, late, its grant ended) gets `303`
  to `/app/signed-out` (a page that calls `account.changed` and shows "Signing
  in again…"). With JSON it gets `401 ticket_invalid`.
- When the window already has a session of another account, it is replaced.
  The window is the app's own partition, so no browser session of the person
  is touched.

### 9.6 The device, seen from the app

- `GET /api/app/device` (app token): `{"id", "name", "state", "platform",
  "os", "user": {"id", "name", "avatar"}}`, for the shell's account menu
  without loading the web.
- `POST /api/app/device` (app token): `{"name"?, "unsynced"?}`. It renames
  the device or reports the unsynced count, and answers `204`. It is the only
  way the count is reported: when it changes, and at the handoff. It is limited
  as in §11.
- `POST /oauth/device/wiped`: form `receipt=pbw_…`. It needs no token (the
  grant is gone), and the receipt is the proof. It confirms what the answer that
  carried it asked for, single spaces included. The answer is `200`, also for a
  receipt already used.
  - The receipt is not stored. It is the device's ID, the time of the latest
    removal request and an HMAC of both with the server's key. The same refresh,
    asked again, gets the same receipt.
  - Because of the time in it, a receipt cannot confirm a removal that was asked
    for after it was given.

### 9.7 The person's devices and sessions

- `GET /api/account/devices`: `{"devices": [Device]}`, active ones first,
  then ended ones for as long as they are kept (§6.3). `current` is true for the device
  whose session made the request.

  ```json
  {"id": "01JF0D3V1C", "name": "NORA-LAPTOP", "platform": "desktop", "os": "windows",
   "appVersion": "0.4.0", "created": "…", "lastSeen": "…", "state": "active",
   "ended": null, "endedBy": null, "wipe": "none", "unsynced": null, "unsyncedAt": null, "supersededBy": null, "current": false}
  ```

- `PATCH /api/account/devices/{id}`: `{"name"}`. `204`.
- `DELETE /api/account/devices/{id}?wipe=1`: `204`. With `wipe=1` it answers
  `reverify_required` unless the session is fresh. It is `404 not_found` for
  a device that is not the caller's. It works on the current device too (the
  app then signs out at once). With `wipe=1` it is also accepted for a device
  that has already ended, and refused with `409 conflict` for a superseded one
  (§6.3).
- `GET /api/account/sessions`: the caller's **browser** sessions: `{"id",
  "method", "userAgent", "created", "lastUsed", "current"}`. `DELETE
  /api/account/sessions/{id}` ends one, and `DELETE /api/account/sessions` ends
  all but the current one (`reason: signed_out_elsewhere`). Neither touches an
  app's window sessions, which end with their device. Neither asks for step-up:
  they only end things.
- For site administrators: `GET /api/users/{id}/devices` and `DELETE
  /api/users/{id}/devices/{device}?wipe=1`. These are under the existing rule
  for acting on an account (site key and step-up). An organization's
  administrator gets `403 account_not_held`.
- A token gets `403 token_scope` on all of these, and an app session gets the
  account ones (they are the person's own).

### 9.8 New error codes

They go into `web/src/i18n/errorCodes.json`, with copy in both languages:

| Code | Status | Meaning |
|---|---|---|
| `app_session_scope` | 403 | An app session asked for administration |
| `app_refused` | 403 | The organization (with `tenant`) or the site does not allow apps, or this platform |
| `device_limit` | 409 | 20 active devices; the answer lists them |
| `ticket_invalid` | 401 | A handoff ticket that is not good (JSON form of `/app/enter`) |
| `client_too_old` | 426 | The app is below the minimum version (apps.md §10) |

## 10. Tables and indexes

These are edits to `internal/store/schema.sql`, which is one file for SQLite
and PostgreSQL, edited in place in v0. A database made from an older
baseline is refused with "recreate it", and the demo is recreated after the
pull request. There is no migration code. Every new table or column follows
the file's rules: `TEXT COLLATE "C"` and `BIGINT` only, times as Unix
milliseconds, and booleans as 0 or 1.

```sql
-- One installed app that signed in (native sign-in). grant_id is the grant it holds, or held when it ended;
-- a person's devices are listed by app_devices_user. The row is kept 90 days after it ends (400 while its data
-- is to be removed), then the hourly sweep deletes it by app_devices_ended. key_thumbprint and push_token are reserved (proof of possession,
-- phone push); nothing writes them yet.
CREATE TABLE app_devices (
  id             TEXT COLLATE "C" PRIMARY KEY,
  user_id        TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform       TEXT COLLATE "C" NOT NULL,          -- desktop | ios | android
  os             TEXT COLLATE "C" NOT NULL,          -- windows | macos | linux | ios | android
  name           TEXT COLLATE "C" NOT NULL,
  app_version    TEXT COLLATE "C" NOT NULL DEFAULT '',
  grant_id       TEXT COLLATE "C" NOT NULL DEFAULT '',
  created        BIGINT NOT NULL,
  last_seen      BIGINT NOT NULL,
  state          TEXT COLLATE "C" NOT NULL DEFAULT 'active', -- active | signed_out | revoked | expired
  ended          BIGINT NOT NULL DEFAULT 0,
  ended_by       TEXT COLLATE "C" NOT NULL DEFAULT '',  -- device | self | admin | system
  end_reason     TEXT COLLATE "C" NOT NULL DEFAULT '',  -- '' | reuse_detected | expired | account_deleted
  superseded_by  TEXT COLLATE "C" NOT NULL DEFAULT '',  -- the newer record of the same installed app
  wipe           BIGINT NOT NULL DEFAULT 0,            -- 0 none, 1 requested, 2 done
  wipe_asked     BIGINT NOT NULL DEFAULT 0,
  wipe_done      BIGINT NOT NULL DEFAULT 0,
  unsynced       BIGINT,                               -- NULL: never reported
  unsynced_at    BIGINT,
  key_thumbprint TEXT COLLATE "C" NOT NULL DEFAULT '',
  push_token     TEXT COLLATE "C" NOT NULL DEFAULT ''   -- sealed, when phone push exists
);
CREATE INDEX app_devices_user ON app_devices(user_id, state, last_seen);
CREATE UNIQUE INDEX app_devices_grant ON app_devices(grant_id) WHERE grant_id <> '';
CREATE INDEX app_devices_ended ON app_devices(ended) WHERE ended > 0;
```

**When a person is purged**, `ON DELETE CASCADE` does not run at once: their row
in `users` stays as a tombstone. `PurgeUserData` deletes all of the person's
grants today. It will delete only the MCP ones. The app grants, those that had
ended before included, get `account_deleted`, the proofs and the device names
are erased, and the devices get `wipe = requested`.

The cascade would run later. The daily `SweepTombstones` deletes the tombstone
once nothing names the person, usually when the audit log's 90 days are over,
and the devices and grants would go with it, long before the 400 days of §6.3.
So the sweep gets one more condition: a tombstone stays while a row of
`app_devices`, `oauth_grants` or `offline_copies` names it. Each is one lookup by
an index that starts with the person. The hourly sweep deletes those rows when
their time is over, and the next daily sweep the tombstone.

`oauth_grants` gains:

- `kind TEXT COLLATE "C" NOT NULL DEFAULT 'mcp'` (`mcp` or `app`);
- `device_id TEXT COLLATE "C" NOT NULL DEFAULT ''`;
- `ended BIGINT NOT NULL DEFAULT 0` and `end_reason TEXT COLLATE "C" NOT NULL
  DEFAULT ''`: ended app grants are kept (§6.3). Ended MCP grants are deleted, as
  now;
- `refresh_prev_hash TEXT COLLATE "C" NOT NULL DEFAULT ''` and `refresh_prev_gen
  BIGINT NOT NULL DEFAULT 0`: the replaced token that is still good (§5.2);
- `proofs TEXT COLLATE "C" NOT NULL DEFAULT '{}'`, the per-tenant map of §5.4.
  In an app grant `proof_provider` holds the provider of the sign-in, so that
  deleting a provider finds the devices it signed in. For `mcp` grants the three
  `proof_*` columns stay. Folding them into
  `proofs` is a clean-up for later, not part of this work.

Index: `oauth_grants_user_kind ON oauth_grants(user_id, kind, created)` takes
the place of `oauth_grants_user`, so `GET /api/account/grants` (MCP only) and
the devices sweep use one index. The idle sweep of app grants reads
`oauth_grants_used`.

`sessions` gains `grant_id TEXT COLLATE "C" NOT NULL DEFAULT ''` and
`device_id TEXT COLLATE "C" NOT NULL DEFAULT ''`, with `CREATE INDEX
sessions_grant ON sessions(grant_id) WHERE grant_id <> ''`. Ending a grant
ends its sessions by that index, in the same transaction. The existing
`client` column becomes `app` for handed-off sessions.

`oauth_grant_saml` is new: the columns of `saml_sessions`, keyed by the grant and
the provider, with an index on `(provider_id, name_id)`. It is how a provider's
logout finds the devices its sign-in made (§6.3).

Account addresses gain `undeliverable BIGINT NOT NULL DEFAULT 0` (§8.1.1), in
slice A8. Apple's refresh token needs no column: the identity link
(`linked_accounts`) already has a sealed `refresh_enc`.

**PostgreSQL points.** The judge checks these:

- partial indexes are identical on both databases (both support `WHERE`);
- the `UNIQUE` on `grant_id` excludes `''`;
- ending a grant and its device and sessions is one transaction;
- the `kind = 'app'` refresh path takes the grant's row lock as the MCP path
  does (`refreshlock_test.go` covers both kinds);
- the hourly sweep deletes in bounded batches;
- the exchange locks the person's row, so that two at once cannot pass the limit
  of 20 devices;
- no `LIKE` and no text comparison depends on the locale.

**Cost per request.** An app access token is checked as an MCP token is
today: a signature, then the grant cache (30 seconds; at once in-process),
with no query. A handed-off session is an ordinary session. `last_seen` and
`app_version` are written at most once an hour, at refresh or handoff, never
per request.

## 11. Rate limits

They use the same in-memory tables as sign-in (10,000 keys, the oldest
dropped). Addresses are counted as in "Conventions".

| Route | Limit | Over it |
|---|---|---|
| `POST /oauth/token`, app grants | 10 successful refreshes a minute per grant. Failed codes and unknown refresh tokens count in the token failure table (10 a minute per address, as for API tokens). A refresh refused with a reason does not count as a failure. There is no limit on successes per address: an office with a few hundred devices behind one address would be locked out. | `429 temporarily_unavailable` with `Retry-After` |
| `POST /oauth/revoke`, `POST /oauth/device/wiped` | 30 a minute per address | `429` |
| `GET /oauth/authorize` (app) | The existing pending caps (20 per person, 1000 per server) | Error page |
| `POST /api/app/session` | 30 a minute per grant | `429 rate_limited` |
| `POST /app/enter` | 30 a minute per address. A bad ticket counts as a token failure. | `429` |
| `POST /api/app/device` | 6 a minute per device | `429` |
| `POST /api/auth/apple/{slug}/events` | 600 a minute in all. A bad signature is dropped without work after the first key check. | `429` |
| New devices | 20 active per person, and 10 new devices a day per person | `409 device_limit`; the daily limit is shown on the consent page |

## 12. The desktop shell's side

This is PetalBook-Desktop's milestone S2 (apps.md §6.7), with the details
fixed here.

### 12.1 Opening the browser

`shell.openExternal(authorizeURL)` is called only with the URL the main
process built from the constant origin (§2.1). The authorization URL never
comes from the web content. `account.signIn` takes only `{tenant?}`, and
`tenant` is checked as a slug (`[a-z0-9-]{1,63}`). One flow at a time: a
second `account.signIn` cancels the first and closes its listener. While the
browser is open the app shows "Continue in your browser", with Cancel and
"Open the browser again".

### 12.2 The loopback listener

- It binds `127.0.0.1`, port 0, before the browser is opened, and listens for
  at most **5 minutes**. Then it closes, and the app shows "Sign-in timed
  out. Try again."
- It answers only `GET /callback`. Everything else (a favicon, a probe) gets
  `404` and does not end the flow.
- It checks:
  - the `Host` header is `127.0.0.1:<port>`;
  - `state` equals the stored one (constant-time comparison);
  - `iss` equals the origin (RFC 9207, against mix-up);
  - `code` is present, or `error` is present (then it shows the error and
    ends).
- A request with a wrong `state` or `iss` gets a page "This sign-in was not
  started by this app" and does **not** end the flow, so a local process
  cannot cancel the person's sign-in by guessing first. Only the right
  request ends it.
- The answer is a static page, with no script and nothing loaded from
  elsewhere, and these headers: `Cache-Control: no-store`,
  `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src
  'none'`. Then the listener closes. The code is exchanged at once, so a
  copy of the URL in the browser's history is useless (single use, 60
  seconds, PKCE).
- The verifier and `state` live in memory only, and are dropped at the end of
  the flow.

### 12.3 Keeping the credential

`account.json` in the app data directory holds:

```json
{"version": 1, "deviceId": "01JF0D3V1C", "refresh": "<safeStorage-encrypted, base64>",
 "user": {"id": "…", "name": "…", "avatar": "…"}}
```

- The `user` member is for the account menu before the network answers. It
  is not a secret.
- The file is written atomically (a temporary file, then rename) after every
  rotation, before the new token is used. If the app is killed between the
  answer and the write, the next start sends the old token. Its successor was
  never presented, so it is still good and gets a new one (§5.2). Nobody is
  signed out.
- The Linux fallback is in §5.6.
- After the device was signed out from elsewhere the file stays, marked as signed
  out. The dead token is kept to learn of a later "Remove data" (§6.3).
- One account for now. Version 2 of the file may hold several, keyed by user
  ID (reserved).

### 12.4 Handing the session to the window

The account place has its own partition (`persist:account`), so its cookies
and storage are separate from the local place's and can be cleared alone.

- **At launch and after sign-in**: refresh if the access token is missing or
  older than 8 minutes, then `POST /api/app/session` with `to`, then
  `win.loadURL(origin + '/app/enter', {postData: [{type: 'rawData', bytes:
  'ticket=…'}], extraHeaders: 'Content-Type:
  application/x-www-form-urlencoded'})`. The ticket is never in a URL or in
  the history.
- **Renewal without reloading**: when the web gets `401` from a session whose
  `client` is `app`, it calls `account.renew`. The shell makes a new ticket
  and calls the partition's own `session.fetch` on `/app/enter` with `Accept:
  application/json`, which sets the cookie in the window's jar. The web then
  retries the request. Typing in the editor is not lost.
- **The page never sees a token.** The cookie is HttpOnly. The bridge's
  `account.*` calls return only `{ok}`. The preload exposes nothing about the
  credential. The access token stays in the main process and the engine.
- `account.changed` tells the web when the account signs in, fails to renew,
  or signs out.

### 12.5 The engine's use of the token

None of this exists in the engine yet. Today it accepts only a bare
43-character secret line on stdin. The JSON handshake, the origin and the lines
below are part of the desktop step.

- **The pinned origin.** The engine learns the origin once, in the
  `--app-launch` handshake line on stdin
  (`{"secret": "…", "origin": "https://app.petalbook.app"}`). It syncs with no
  other host, and it follows no redirect to another host.
- **Getting a token.** The shell writes the access token to the engine's stdin
  as a line, `{"type": "token", "access": "…", "expiresIn": 590}`, after
  each refresh. When the engine has none, or gets `401` from the server, it
  writes `{"type": "need_token"}` to stdout. The shell refreshes
  (single-flight) and answers.
- **The engine never holds the refresh token**, never writes a token to disk,
  and never logs one (the log filter of apps.md §11 includes `Bearer`).
- **Sign-out and removal.** On sign-out in the app the shell sends `{"type":
  "signed_out"}`, and the engine stops syncing the account's spaces and removes
  their copies (§12.6). On a refused refresh the
  shell passes on what the server said, `{"type": "ended", "copies": "…",
  "remove": […]}`. The engine applies it (server-spaces-offline.md §3.6). When
  something was to be removed, it answers `{"type": "removed"}` once it is gone,
  and the shell posts the receipt.

### 12.6 Sign-out in the app

Before anything else, the app asks when copies have unsynced changes: "Send and
sign out", "Export and sign out", "Sign out and discard", "Cancel"
(server-spaces-offline.md §3.4). Signing out here removes the copies. That is
the difference from a sign-out made elsewhere, which keeps them, read-only.

1. `POST /oauth/revoke` with the refresh token. If the network is down it is
   retried at the next start; the token is kept encrypted until then, marked
   for revocation, and not otherwise used.
2. `POST /api/logout` in the partition, which ends the window's session.
3. `session.clearStorageData()` on the partition.
4. The engine gets `signed_out` and removes the account's copies.
5. `account.json` is deleted, except for a pending revocation.

## 13. Security review points

1. **Redirect interception.** PKCE S256 binds the code to the app that
   started the flow. Loopback is reachable by other local users, but without
   the verifier a stolen code is useless. Phones use claimed `https` links,
   not schemes, wherever the system allows.
2. **Mix-up and CSRF at the callback.** `state` is checked in constant time,
   and `iss` must equal the pinned origin. A wrong `state` does not end the
   flow (§12.2).
3. **Login CSRF into the window.** `/app/enter` is POST only, its ticket is
   bound to the grant, single use and 60 seconds, and it is refused for a
   cross-site request, judged by `Sec-Fetch-Site` first (§9.5).
4. **Open redirect.** `to` is a local path only. The authorize errors before
   consent never redirect (existing, RFC 9700 §4.11.2).
5. **Client impersonation.** The app resource is only for the server's three
   IDs and their redirect forms. There is no dynamic registration and no
   foreign metadata document for it (§2.3).
6. **Token theft at rest.** Only the refresh token is stored, and only through
   the system's credential store. There is no plain-text fallback on Linux.
   Rotation with reuse detection ends the grant of a copied token once both
   copies have been used (§5.2; this rule needs the closest review). Proof of possession is reserved (§5.6).
7. **Token theft in transit.** TLS to the pinned origin only. Tokens are never
   in URLs, argv, the environment or logs. The engine gets tokens only through
   its stdin pipe.
8. **Page JavaScript.** It cannot reach any token: HttpOnly cookie, bridge
   calls without secrets, sender checks (apps.md §7.3).
9. **Privilege.** App sessions get no administration from the server itself.
   App tokens reach only the handoff, device and sync routes, and are refused
   everywhere else. Both enter spaces only as a member (§5.3). A handler that
   checks for an administrator inside an ordinary route is not caught by the
   route table; the review of A3 looks for those.
10. **Organization gates.** The browser session's own gate, `GateOf`, for app
    sessions and app tokens alike, with per-tenant proofs. Nothing about an app session bypasses `ssoOnly`,
    `passkeyRoles` or a session length an organization has set. A session for one
    organization only makes no device, and an emergency proof is never copied.
11. **Revocation reach.** Ending a grant stops its access tokens at once in
    process (within 30 seconds for another process), ends its sessions in the
    same transaction, and the next refresh learns why.
12. **Integrity of a removal.** It is started only by the server's answer over
    TLS to that device's refresh or exchange, and never by an unknown token. It
    never touches local spaces. Only the holder of the last live token can
    confirm it, and it is a request: a device that stays offline keeps its data.
13. **Enumeration.** `petalbook_reason` is given only to a holder of a token
    that was valid. Unknown and malformed tokens get the bare error.
14. **Notification abuse.** New-device mail is security mail, outside the hourly
    allowance. The daily device limit (10) bounds it, so nobody can flood a
    person's inbox by signing in repeatedly. A known device that signs in again
    gives an in-app notice and no mail.
15. **Apple events.** The JWS is verified with Apple's keys, `aud` and `iss`
    are checked, each event is handled once, and an event can only unlink and
    sign out, never delete data or sign anyone in.
16. **Privacy.** The device record keeps no IP address and no hardware
    identifier. The device name is the person's to change. When the account
    is deleted for good, the name and the proofs are erased at once. The rest of
    the record (platform, system, app version, times), under an id that names
    nobody any more, is kept for up to 400 days so that the device can still be
    told to remove its data, and is then deleted (§6.3, §10). The privacy statement
    and the stores' data forms must say so.

## 14. Tests

Server, in `internal/api`, `internal/oauth` and `internal/store`. Every test
that touches the store runs on SQLite and PostgreSQL (`make test-postgres`,
and the contract run on both):

- **The fake-shell end-to-end test** (`app_signin_flow_test.go`):
  - a test HTTP listener on `127.0.0.1:0` plays the shell's loopback;
  - a cookie-jar client plays the browser: it signs in with a password,
    follows `/oauth/authorize`, approves consent, and follows the redirect to
    the listener;
  - the shell part checks `state` and `iss`, exchanges the code, calls
    `/api/app/session`, posts `/app/enter` with a second jar (the window),
    and reads `GET /api/session` (`client: app`, the device listed).

  Variants:
  - passkey (with the existing WebAuthn test helper);
  - OIDC and SAML through `internal/auth/testidp`;
  - a held session, which makes no device until the passkey is registered;
  - a disabled account's restricted session, which cannot approve;
  - `tenant=` with an organization's page;
  - the address-first page on and off: single sign-on found by the address, a
    mailed code, sign-up by the code, the password; `return` and `tenant` survive
    each;
  - a known device in a signed-in browser, which always sees the page with one
    button;
  - a device whose grant expired: consent, a new record, `device_added`, and the
    old record superseded;
  - `prompt=login` on a known device, which replaces the grant without the page,
    does not loop, and refuses a forged start time.
- **Rotation and reuse**: for an app grant, a refresh rotates; the last
  replaced token within 60 seconds gets the same answer; the same token 10
  minutes and one restart later, its successor never presented, gets a new pair;
  after that the first successor ends the grant; an older one ends the grant,
  revokes the device (`reuse_detected`), ends the sessions, and
  writes the audit row and the notice. Two concurrent refreshes, one wins
  (extend `refreshlock_test.go` to `kind = 'app'`).
- **Scope**:
  - app token on `/api/spaces/…` → `403 token_scope`;
  - app token on `/mcp` → `401`;
  - MCP token and API token on `/api/app/session` → refused;
  - an app session on every `/api/admin/*` route and on view-as →
    `403 app_session_scope`. This is a table test over `Routes()`, so a new
    administration route is covered by itself;
  - an administrator who is not a member of a space, by app session and by app
    token → `404` on every space route.
- **Client restriction**: a dynamically registered client, and a foreign
  metadata document, asking for the `app` resource → `invalid_target`, with
  no redirect. A first-party client with a non-loopback redirect is refused.
- **Handoff**:
  - a ticket used twice, a late ticket, a ticket after its grant ended;
  - `/app/enter` with `Sec-Fetch-Site: cross-site` or a foreign `Origin` →
    `403`;
  - `to=//evil` and `to=https://…` → `400`;
  - `Origin: null` with `Sec-Fetch-Site: none` accepted, with anything else
    refused;
  - the cookie's `Max-Age` capped at 24 hours; the handoff does not make a
    session fresh;
  - 60 daily renewals on several devices: all browser sessions survive.
- **Devices**:
  - list, rename, sign out;
  - sign out and remove data → `reverify_required` when not fresh;
  - every row of the table in §6.3, with its reason and its value of `copies`,
    on both databases;
  - refresh after a removal → `device_wipe`, `copies: remove` and a receipt; the
    same refresh again → the same receipt;
  - the receipt once → `done`; again → `200`;
  - a removal asked for after the refresh answer was lost: the token before
    learns of it and confirms; an older token learns of it and gets no receipt;
  - "Remove data" on day 5 for a device signed out on day 1; for one that was
    away for 80 days;
  - signed out, signed in again: a removal on the old record is refused, and the
    new device is untouched; a removal already waiting comes in the exchange
    answer;
  - an unknown token gets no `copies`;
  - the 20-device limit and the 10-a-day limit;
  - the 90-day sweep;
  - an account purged, its audit rows gone after 90 days, the tombstone sweep
    run: on day 150 the refresh still answers `account_deleted`, `copies: remove`
    and a receipt, and the receipt confirms; after day 400 the devices, the grants
    and then the tombstone are gone;
  - an account restorable for 365 days, purged at the end: a device that was
    ended on the first day still learns of the removal;
  - a site administrator may, an organization administrator gets
    `account_not_held`.
- **Policy**:
  - `apps.access: refuse` at the site → error page, no grant;
  - at an organization → `403 app_refused` only inside it;
  - `apps.platforms` without `desktop`;
  - `apps.maxDays` at an organization shorter than the proof's age →
    `tenant_sso_required` or re-verification;
  - `sessions.maxDays` explicitly 90, explicitly 120 under a site value of 365,
    and untouched (still open after 91 days of daily use, except where the
    organization requires its single sign-on);
  - a person removed from an organization and added again does not get the old
    proof back;
  - a verification made in the window is still there after the renewal;
  - a provider's SAML logout ends the device it signed in, or drops its proof;
  - `signin.ssoOnly` turned on after the device was made → refused in that
    organization, accepted again when turned off.
- **Revocation**: `/oauth/revoke` with a refresh token and with an access
  token; an unknown token → `200`; the sessions end in the same transaction.
- **Apple events** (slice A8): a signed fixture JWS for
  each type; a bad signature; a wrong `aud`; a repeated event; an unknown
  type recorded without acting.
- **Benchmarks** (efficiency first): an app token check is a cache hit with
  no query; the handoff costs one insert. Explain tests for the new indexes,
  as `db_explain_test.go` does.

Core (web), with the fake bridge:

- `account.renew` on a 401 retries the request once;
- administration is hidden in a shell, and the "administration is on the
  web" page appears;
- the Devices section (list, current, rename, sign out, the removal dialog with
  the unsynced count unknown, zero, three and old, reverify; no removal on a
  superseded row), checked at 375 px and 768 px;
- the consent page's app form, and the page with one button;
- `app_refused` and `client_too_old` texts in both languages.

PetalBook-Desktop (S2), in TypeScript:

- the loopback listener: a wrong `state` keeps listening, a wrong `iss`, the
  `Host` check, the 5-minute timeout, `404` for other paths, the headers of
  the answer;
- single-flight refresh with two callers and the engine asking at once;
- the write-before-use of `account.json`;
- the `basic_text` fallback writes nothing;
- the engine protocol lines (`token`, `need_token`, `signed_out`, `ended`,
  `removed`).

The end-to-end run against a real server and a real browser is a written
checklist per system in the S2 report, as S1's kill tests are.

## 15. Milestones, pull requests and parallel work

| Slice | Where | What | Waits for |
|---|---|---|---|
| **D0** | Core | This design and server-spaces-offline.md, corrected together | |
| **A1** | Core | The contract: api.md, types and mock; what an app does on each refusal; the exchange answer that carries a removal | C1 of the offline work (both edit api.md and the types) |
| **A2** | Server | App grants: the three clients, authorize, consent, exchange, refresh, revoke, the page with one button, the shared function that ends a device, all of §10 except what A8 needs | A1, and S2 of the offline work |
| **A3** | Server | App tokens and window sessions: one authenticator, the ticket and `/app/enter`, spaces only as a member, `GateOf` for apps, `sessions.*` when set explicitly, sessions counted apart. Adds the app's sign-in to the credential interface of the offline routes | A2 |
| **A4** | Server | Ending devices: every trigger of §6.3, the routes, receipts, notices and mail, SAML logout, the sweep | A3 |
| **A5** | Core (web) | Signing in for an app: `reauth=1`, the consent forms, the device limit, the refusal pages | A1 |
| **A6** | Core (web) | Devices, browser sessions, the `apps.*` settings, and the web inside an app session (renewal on 401, hidden administration) | A5, and W2 of the offline work |
| **A7** | both | The whole flow against the real server, recorded shapes, measurements, the demo | A2 to A6 |
| **A8** | both | Store readiness: Apple on, relay, events and revoke, `undeliverable`, the association flags, the public deletion page, the review account script | A7; needed before the first store submission, not for the desktop beta |
| **Desktop S2** | Desktop | §12 | A7 in a Core release; S1 done |

Each slice is reviewed before merge. State tests run on SQLite and PostgreSQL.

### 15.1 Beside the offline copies and the to-do reminders

- **The offline copies do not wait for this work, and come first.** They are
  built on personal tokens. Only the app's own use of them waits: A3 and the
  desktop shell.
- **One slice at a time edits the server's schema**, routes, settings registry
  and kinds. The order is S1, S2, A2, A3, A4, A8. Core's contract slices go C1,
  then A1; its web slices W2, then A6.
- **The open pull requests merge first**: the address-first sign-in and own
  account deletion (Core #206, Server #327 and #329) and the to-do reminders
  (Core #205, Server #330). All of them touch the sign-in page, api.md or the
  schema.
- **Lists both repositories compare** (registries, error codes and their texts)
  change in a small Core change paired with each server slice and merged just
  before it.
- **Phone push.** The reminders reserve it, and this design reserves
  `app_devices.push_token` for it, so the reminders' push design needs no device
  table of its own.

## 16. The owner's answers, and one open question

Answered on 2026-12-21:

1. **"Sign out and remove data" also removes unsynced changes** on that device.
   The number is shown first. A lost or stolen device cannot be trusted to send
   its last changes, so the server cannot take them after the sign-out. Plain
   "Sign out" is a separate action and keeps the data on the device (§6.2).
2. **An app stays signed in until it has not been used for 90 days**, with no
   fixed end. The site and organizations may only shorten that (§7). An app that
   runs in the background and syncs counts as used.
3. **Deleting one's own account** takes effect after 7 days, or at once when the
   person chooses that, and signing in cancels it within the 7 days. It is built
   that way (§8.1.2).

**Open.** It does not hold up the start; the answer is needed before A7 ends.

**When an organization requires its own single sign-on and has not changed the
session length, should the app ask for that sign-on again every 90 days, as the
browser does?**

- *Yes (recommended, and what A3 builds).* Someone who was disabled at the
  company's identity provider loses that organization's spaces within 90 days,
  even if nobody removed them here. Only that organization asks; the app stays
  signed in.
- *No.* Someone who uses the app every day is never asked again, unless the
  organization sets a limit.

The choice is one condition in the gate (§7.3), so changing it later is cheap.
