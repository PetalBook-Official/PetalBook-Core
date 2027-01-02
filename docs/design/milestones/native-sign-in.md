# Native sign-in: apps sign in to the official server

English | [简体中文](native-sign-in.zh-CN.md)

Status: build design, revised on 2026-12-22, after it was checked against the
code and against [server-spaces-offline.md](server-spaces-offline.md), for the
owner's decision that an app signs in inside its own window. The server's
sign-in with the web's own methods is built: `signin` and `finish` (§4.2), the
refresh and `/oauth/revoke`, the settings of §7.1 and the endings of §6.3 that need
no wipe. Built too: a provider or single sign-on inside an app, on phones and on desktop (§4.3),
proving an organization's sign-in and signing in again (§5.5), linking a provider for
sign-in from an app, `POST /api/app/session` (§9.5), the files of §9.1, and the web's side of
the calls (apps.md §7.2). Of A8 the contract (api.md), the web's side and the page
`/account/delete` are there. Not built yet:

- connecting repositories from an app, and Apple's own sheet in the iOS app (A8; the server's part, its tokens and notices
  included, is built);
- all of the desktop shell's side (§12);
- the person's list of devices (§6.2, §9.7), also at the limit of 20: until then a
  person signs out in the app, or everywhere;
- removing a device's data and its receipt (§6.4), and the routes of §9.6;
- the notices and mails of §6.5, and its row `app_access_refused`.

Routes and answers that are built are in docs/api.md, "The sign-in of an app, and the
copies an organization sees". This design turns
[apps.md §8](../apps.md#8-sign-in-for-native-clients)
into something that can be built, and decides where it is more exact;
§6 (the desktop shell), §7 (the bridge) and §11 (security points) stay in
force. Desktop comes first; phones use the same page and the same server
contract, with their own way back from the browser (§4.3). The order of work is
in §15.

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
16. [The owner's answers](#16-the-owners-answers)

## 1. Decisions in short

| # | Decision | Instead of |
|---|---|---|
| 1 | The app shows the sign-in page itself. The system browser opens only for a third-party provider or single sign-on: authorization code with PKCE, loopback on desktop, a claimed `https` link on phones. | The browser for every sign-in |
| 2 | The existing authorization server (the MCP one) gets a second resource, `app`, and three first-party clients it defines itself. It runs for apps whether MCP is on or off. | A second authorization server |
| 3 | App clients are only the server's own. Dynamic registration and foreign client metadata documents can never get an `app` grant. | Open registration |
| 4 | The credential is a device grant: a rotating refresh token in the system's credential store, and 10-minute access tokens in memory. | A long-lived session cookie on disk |
| 5 | The page uses no bearer tokens. The shell trades an access token for a short session cookie, which only its own process sees. | Bearer tokens on every `/api` route |
| 6 | One device record per installed app, listed in the person's security settings. It shows name, platform, version, last seen, and offers Sign out (and Sign out and remove data). | Grants in the developers' list |
| 7 | App sessions never reach administration. The server refuses it (`403 app_session_scope`), and the shell also hides it. | Hiding it in the web only |
| 8 | Org and site rules are layered settings: `apps.access`, `apps.platforms`, `apps.idleDays` and `apps.maxDays`. An organization's single sign-on applies to app sessions and app tokens exactly as it applies to browser sessions. | Rules only for the whole site |
| 9 | Sign in with Apple is a built-in provider of the official server. It covers App Store Guideline 4.8 and includes the private relay and Apple's account notifications. Deleting one's own account, which the stores require, is built (§8.1.2). | Leaving Apple until a phone exists |
| 10 | Official store builds name one server origin, fixed at build time. There is no field, setting or hidden switch for another server. Local no-login mode stays. | A server address field |

## 2. Official builds connect to the official server only

This is settled (owner, 2026-11-23; restated 2026-12-21).

- **What an official build connects to.** An official build (store,
  installer, update feed) signs in to and syncs with the official server only
  (planned: `https://web.petalbook.app`). It has no setting, field,
  environment variable, command-line flag, deep link or hidden switch that
  points it elsewhere. A deep link can only open a path (apps.md §11).
- **How to use another server.** Anyone who wants their own server clones the
  open-source client, changes the build configuration and builds it. The
  official build does not help them do it. This is RustDesk's model, which
  the owner cited.
- **Sign-in methods on the official server.** A code mailed to the address,
  password, passkey, Google, Apple and GitHub. An organization may add its own
  single sign-on. Code, password and passkey run in the app; the others in the
  browser (§4).
- **Local no-login mode stays in official builds.** Local spaces and a
  person's own repository need no account and no server (apps.md §9.2). The first
  start shows sign-in and offers use without an account beside it, smaller
  (apps.md §6.8). Signing in is never a gate to the app.

### 2.1 One origin, everything derived from it

The server origin is one build-time constant in each shell repository:
`build/server.json`, `{"origin": "https://web.petalbook.app"}`. It is read at
build time and compiled into the main process, never read from disk at run
time. No setting, flag or link changes it. Everything else is derived from it,
never configured on its own:

| Derived value | Form |
|---|---|
| Issuer, checked as `iss` (RFC 9207) | `<origin>` |
| Authorization endpoint, token endpoint, revocation endpoint | `<origin>/oauth/authorize`, `/oauth/token`, `/oauth/revoke` |
| Client ID per platform | `<origin>/oauth/clients/desktop`, `…/ios`, `…/android` |
| Resource (RFC 8707) | `<origin>/api/app` |
| Desktop redirect | `http://127.0.0.1:<ephemeral port>/callback` (the origin does not appear in it) |
| Phone redirect | `<origin>/app/callback/ios`, `<origin>/app/callback/android` (claimed links) |
| Sign-in and the window's session | `<origin>/api/app/signin`, `<origin>/api/app/session`, the window's allowed origin (apps.md §7.3) |
| Interface updates | `<origin>/app/ui/` (apps.md §10) |
| Engine sync | The shell names the origin when it opens the account in `petalbook-engine account`. The engine syncs with no other origin and has no flag of its own for it (§12.5). |

**Before the official server is online**, official builds show no sign-in and open
this computer's pages. **A development build** is a separate package with its own
name ("PetalBook Dev"), icon mark, id and data folder; its address is also fixed
when built, and only it may use plain http. The release workflow refuses a
development build, any address but the official one, and plain http. The address of
a test server is never committed.

The server derives its side from its own `--public-url` in the same way. Its
three first-party client IDs are `<public-url>/oauth/clients/{platform}`,
answered from code without a fetch. Any server, the official one or a
self-builder's, therefore has working app clients with no registration step.

**The official domain holds the app identities.** The OAuth client IDs and
the claimed-link associations belong to the official origin and are served
by the official server:

- `/.well-known/apple-app-site-association` lists the iOS app's
  `TEAMID.bundle` for `/app/callback/ios` and the paths of deep links, and under
  `webcredentials` for passkeys and saved passwords in the app.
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
5. Their own update feed, their own key for interface updates (apps.md §10) and
   crash-report address, and their own app name and icon. The PetalBook name and
   icon belong to the official builds.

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
machine is outside the threat model (apps.md §11). The app path never uses the
browser's own session, and never a provider's without the person being asked
(§4.3), so such a program cannot borrow either unnoticed.

## 3. What the server has today

Checked in the server repository at `3e877118` (2026-12-21). Merged since, and
counted as existing here: the address-first sign-in page (`signin.emailFirst`)
and deletion of one's own account (both Core #206, Server #331).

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
revocation; a sign-in that an app starts and finishes (§4.2); a session made from
an access token; devices; a person's own view of where they are signed in (today
only a site administrator sees a person's sessions); refusal of administration to
app sessions; a way through a provider that neither uses nor changes the
browser's own session; an answer that proves it is ours (`GET /api/ping`); and
Apple's server-to-server events.

## 4. The flow

### 4.1 Who draws it

**Core's web page, in every app.** Captcha, held sessions, terms, sign-up and
waiting for approval already work there; native views would mean building them
three times. Native parts are the passkey sheet, Apple's sheet, the system's
sign-in sheet and the window frame. The page is part of the interface on the
device (apps.md §6.1), and its words are in apps.md §6.8.

**What is given up.** [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252)
recommends the browser. In the app the person cannot check an address bar, and
passwords saved in a desktop browser are not offered. The mailed code needs none.
The app never shows another company's password field.

| Part | In the app |
|---|---|
| Address first (`signin.emailFirst`), code, password, sign-up by code | As on the web today |
| Failure caps, lockout | As on the web. The app's header earns no relief, because anyone can send it |
| Required passkey or temporary password (a held session, `hold: "passkey"` or `"password"`), changed terms | The existing pages, before `finish` (§4.2). No device is made until the hold lifts |
| Captcha | The server's own image. **A site that serves apps uses it for its own sign-in page**; another company's captcha is not loaded in an app window |
| Forgotten password | A mailed code first; then a new password in Settings. Where codes are off, the mailed link opens in the browser |
| Terms, privacy | Open outside the app |
| Waiting for approval | The page says so; no device is made |
| Google, GitHub, Apple, an organization's OIDC or SAML | In the browser (§4.3) |
| Disabled account | No device is made: "This account is disabled", with the way to one's data on the web. A device whose owner is disabled later gets `invalid_grant` with `petalbook_reason: account_disabled` (§9.3) and works again if the account is enabled |
| An organization's own host (`docs.acme.com`, `acme.<base>`) | The app never loads it; signing in for that organization runs on the official host (§4.4). Links to such a host open in the system browser |
| Step-up (re-verification) | Password, passkey and mailed code work inside the window through the existing `/api/session/reverify/*` routes. Where the app has no passkeys, the page hides that choice. "Verify with your organization's sign-in" calls `account.reauthenticate`, which runs §4.3. For changing the password, a provider verifies the session that asks: `/api/session/reverify/signin/start` gives a ticket, taken to `signin.external` as for a link |

| Passkeys on | How |
|---|---|
| macOS | In the app (Electron `platformPasskeys`); needs a signed build and the official domain |
| Windows | In the app (**to verify**) |
| iPhone, iPad | System sheet, with the `webcredentials` association |
| Android | Credential Manager; the server also accepts the app's own origin |
| Linux, unsigned builds | **The browser.** Someone who must use a passkey is sent no code and could otherwise not sign in |

### 4.2 How the device gets its credential

1. **Start.** The app's process sends `POST /api/app/signin` with client, device
   name, system and any earlier device id. It gets a secret, `pbs_…`, valid for 30
   minutes, which never reaches the page.
2. **Sign in.** The page uses the web's routes. The app adds the secret as a
   header.
3. **Unfinished session.** Success makes a session with `client = 'signin'`. It
   reaches only what a sign-in still needs: session, captcha, passkey setup, new
   password, terms, ending a device at the limit, sign-out.
4. **Finish.** `POST /api/app/signin/finish`, with the secret and that session,
   returns the device and its tokens. The unfinished session ends. A repeat within
   60 seconds gets the same answer.
5. **Open.** `POST /api/app/session` gives a 24-hour session cookie. The page never
   sees a token.

At later launches, and whenever the window's session ends, the shell refreshes and
repeats step 5. The person sees no sign-in page.

- An ordinary browser session cannot call `finish`, so a script in a browser page
  cannot turn a session into a lasting credential.
- A public app cannot prove its identity; the store and the signature do. Code
  mails say when and from which network address the code was requested, and name
  the platform. The new-device mail (§6.5) stays.
- An earlier device id is honored only when the person who signed in owns that
  device (§5.5).

### 4.3 Through the browser and back

This path is for a third-party provider, an organization's single sign-on, and
passkeys where the system offers the app none.

1. The app opens the browser, or the system's sign-in sheet, with PKCE. (On desktop the
   browser is opened at the app's own listener, which leads to this address once: §12.1.) The address
   names the attempt, the provider and the address the person typed:

   ```
   <origin>/oauth/authorize?response_type=code
     &client_id=<origin>/oauth/clients/desktop
     &redirect_uri=http://127.0.0.1:<port>/callback
     &code_challenge=<S256>&code_challenge_method=S256
     &resource=<origin>/api/app&state=<state>
     &attempt=<attempt id>&provider=<provider>&login_hint=<address>
   ```

   The attempt's id is not its secret; the secret is never in an address. The
   server goes straight to the provider, except on desktop where the provider may
   not ask the person (below). For a passkey it shows its own passkey
   page instead.
2. The browser's own PetalBook session is neither used nor changed.
   An invitation goes along as `invite`.
3. The way back:

   | | Opens | Returns by | The person is asked |
   |---|---|---|---|
   | Desktop | Default browser | `http://127.0.0.1:<port>/callback` | Always: by the provider, or by a page of the server before it |
   | iOS | `ASWebAuthenticationSession` | `<origin>/app/callback/ios`, an https callback (iOS 17.4 or later; the minimum is 18) | As the provider does |
   | Android | Auth Tab, else Custom Tabs | `<origin>/app/callback/android`, a verified https link | As the provider does; by a page of the server in a browser that does not say it is on Android |

4. The app exchanges the code **with the attempt's secret**
   (`POST /api/app/signin/code`, §9.5) for the unfinished session of §4.2. Terms
   and similar steps follow in the app, then `finish`. Every way of signing in
   therefore ends in the same place.

Why these forms: any program can register a private-use scheme on desktop, and an
AppImage loses its scheme when moved, so desktop uses the IPv4 loopback literal
(RFC 8252 §7.3 and §8.3; the server accepts any port, and `[::1]` too). An https
callback cannot be claimed by another app. Auth Tab (Chrome 137 and later)
verifies it by Digital Asset Links. A Mac App Store build, if ever, needs the
`com.apple.security.network.server` entitlement for the loopback listener (**to
verify**) or `ASWebAuthenticationSession` through a small native module.

**No silent sign-in on desktop.** Any program on a computer can open this address with an
attempt of its own and listen on a port of its own. While the person has a session with
the provider, it would be signed in without anybody noticing (RFC 8252 §8.6). So for the
desktop's client the person is always asked, and before the provider answers:

- Google, Microsoft and GitHub are sent `prompt=select_account`, with which they show
  their choice of accounts (`login_hint` is left out, because it would skip that choice).
  Apple always asks. The server goes by the address that it really sends the browser to,
  not by the name of the provider, so an organization's single sign-on at Google or
  Microsoft counts too. An attempt that verifies keeps `prompt=login` where it has it.
- For every other way (another OIDC or OAuth 2.0 provider, SAML) that cannot be relied
  on. The server shows a page of its own **before** it leaves for the provider: "Continue
  in PetalBook for desktop?", with the device, its system and the provider, Continue and
  Cancel. The browser gets the provider's address and the cookies of the attempt only
  after Continue. Cancel sends `error=access_denied` to the app.

Nothing is asked after the return. **A program on a computer may call itself an app of a
phone**, for which nothing is asked. So:

- iOS: the sheet ends at the callback and gives it to the app; the server is never asked for that
  address. When it is, no app has taken the code, which stands in an ordinary browser: the
  server makes it void and shows a page.
- Android: its callback page has to hand the address on, for a Custom Tab may not open the
  app by itself. So there the page above is shown when the browser's `User-Agent` does not
  name Android. This is a limit and no proof: a program that only opens an address cannot change
  it, but one of the person's own can start their browser with a `User-Agent` of its choice, and is
  then not held up here. A phone has no further
  click. A browser that asks for a computer's pages (many large tablets, a Chromebook) has one.

This holds for every attempt of the desktop: signing
in, again, verifying and linking. A page that names the account cannot be shown in the
browser, as the account is looked up only when the app presents the code (below).

**Verifying for an organization** uses the same path, started with the app's token.
The proof is added to the existing sign-in (§5.5).

**Linking a provider** for sign-in uses the same path. The page, in a session that is
fresh enough, gets a ticket (`POST /api/account/links/{provider}/start`) and gives it to
the app, which begins the attempt with it. Linking completes only when the app that asked
presents the code; otherwise a stranger's link could attach someone's Google account to the
stranger's account. **Connecting repositories** opens Settings in the browser until it has
a slice of its own.

**Where the account is looked up.** The callback of the provider only keeps the answer. The
account is found, made, linked or refused when the app presents the code
(`POST /api/app/signin/code`), so an address opened by somebody else changes nothing.

**Google** forbids embedded windows for its sign-in; this path complies (§8.2).
**Apple:** §8.1.1, item 5.

### 4.4 An address whose organization has single sign-on

The apps and the browser show the same step (owner, 2026-12-21 and 2026-12-22).

1. Continue learns this from the domain alone, so nothing about an account is
   revealed. The first step therefore has no single sign-on button, and the old
   entry `/login/sso` leads to `/login`. With more than three other ways in, the first
   step shows three and "More ways to sign in" opens the rest. Google and Apple always
   show where they are on, as large as the others, as both companies ask.
2. **Where it is optional,** the step shows the address with Change, the main button
   "Sign in with {organization} SSO", and a quiet button "More ways to sign in". That opens one
   list of the other ways, in the style of the first step: mailed code, password, Google, GitHub, Apple,
   passkey, each only where it is on.
3. **Where it is required,** the transition starts at once. After Cancel, a timeout
   or a provider error the step shows the reason, the same main button, and one quiet
   button, "Sign in with a password", with no remark about who may use it. The
   organization's requirement holds the entry to that organization, not the account: a
   right password signs the person in to their own account, and entering the
   organization then asks for its single sign-on (`403 tenant_sso_required`). Only the
   site's own `signin.ssoOnly` refuses the password (`403 local_login_refused`), from
   everyone but the server's administrators. It says so only after the password is sent;
   otherwise anyone could learn from an address which accounts those are. While the
   identity provider fails, an emergency account signs in here like any other and then
   enters its organization by emergency access. A refusal names the reason and leads back to the
   main button.
4. The answer gains `organization: {name}` (§9.5; the server does not send it yet). Anyone who types an address of
   that domain can see this name.
5. **An existing personal account linked by the domain rule** is signed in for that
   organization only, as in the browser. The personal space and account settings
   stay closed, and a bar offers sign-in to the whole account. The server limits
   the device's credential the same way (§5.4), so whoever runs the identity
   provider gains nothing.

### 4.5 The transition

- PetalBook's mark, the destination's mark, and a short line moving between them.
  An organization gets a neutral building mark, because only its name is known.
- **At least 1.2 seconds**, so that the name can be read. The connection check
  runs meanwhile.
- **At most 5 seconds.** If the check has not succeeded, the browser stays closed
  and the page says why.
- Then the same card changes to "Continue in your browser", for up to 10 minutes.
  On phones the system sheet covers it.
- With reduced motion everything stands still. Cancel is always there and holds the
  focus. The text is read out once.

### 4.6 Cancel and failure

| Case | Result |
|---|---|
| Canceled, or the sheet closed | Back to the step before, address kept, no error. Where single sign-on is required: the step of §4.4, item 3 |
| Browser closed or forgotten | The app keeps waiting; after 10 minutes "not completed in time" |
| Provider refuses | The web's sentence for that code |
| App closed midway | Start again; nothing was made |
| 20 devices already | The list, with Sign Out beside each |

### 4.7 Alternatives considered

- **Native sign-in views on each platform.** Rejected for the reason in §4.1.
- **The browser for every sign-in** (the design until 2026-12-21). It gives the
  address bar and the browser's saved passwords, but the person leaves the app
  even for a mailed code. Replaced by the owner's decision.
- **A separate authorization server for apps.** It would duplicate PKCE,
  rotation, reuse detection, `iss` and their tests, for two differences (no tenant
  binding, a device). Rejected: those differences are columns (§10).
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
| Access token (ES256 JWT, existing) | Memory of the shell's main process, and of the engine for sync | 10 minutes | The window's session (`POST /api/app/session`), the device routes, the offline-copy sync routes, `/oauth/revoke` |
| App session (cookie, `client = 'app'`) | The account's partition; on iOS the native part | At most **24 hours**, ending with its grant | Everything the web does |
| Sign-in secret (`pbs_…`) | Memory of the shell's process | 30 minutes | One sign-in |

Why a refresh token and not a long-lived app session: a cookie jar on disk is
the browser engine's, readable by anything that reads the profile, and it is
sent automatically. A refresh token stays encrypted by the system's
credential store, is sent only by the shell to one endpoint, and detects
copying through rotation. The 24-hour cap on the window's session bounds what
a copied cookie jar is worth. It costs one refresh and one new session a day,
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

- `POST /api/app/session` (the window's session), and starting a verification for an
  organization (`POST /api/app/signin`, §9.5);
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
- **One organization only.** A grant made by one organization's single sign-on
  through the domain rule carries that organization's id. It opens only that
  organization, as the browser's session does.

### 5.5 Signing in again on a known device

The app sends its earlier device id when it starts a sign-in. If the person who
signed in owns that active device, `finish` makes a new grant, moves the device to
it and ends the old one, with reason `replaced`; for each organization the newest
proof is kept, except emergency proofs. Verifying for an organization
(`account.reauthenticate`) adds the proof to the existing grant.

The audit row is `device_reauthorized`, and after a new sign-in the person gets an
in-app notice, without mail: "NORA-LAPTOP signed in again." A sign-in after the
grant expired is another case: that device has ended, and the next paragraph
applies.

A device ID that is not the person's is treated as absent. For an ID that is the
person's own but whose device has ended (signed out, revoked or expired), a new
device record is made, with `device_added` and its mail, and the old record is
marked **superseded** by it. In both cases the install id of the
offline design stays the same, so the copies on the device keep their rows
(server-spaces-offline.md §5.3).

### 5.6 Storage on each platform

| Platform | Refresh token | Fallback |
|---|---|---|
| Windows | Electron `safeStorage` (DPAPI), the encrypted value in `account.json` | None needed |
| macOS | `safeStorage` (a Keychain-held key) | None needed |
| Linux | `safeStorage` with a real Secret Service or KWallet backend | When `safeStorage.getSelectedStorageBackend()` reports `basic_text` (exact behaviour **to verify**, apps.md §14), nothing is written. The person signs in at each launch, and the app says why once. |
| iOS | Keychain, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` (not in backups, not synced) | None |
| Android | Encrypted with a non-exportable Android Keystore key | None |

Access tokens and the sign-in secret are never written to disk on any platform.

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
- `lastSeen`: at a refresh and at a new session, written at most once an hour;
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
| A site administrator ends all of the person's sessions or sets a temporary password, or the operator sets a password on the command line (`petalbook user passwd`) | Ended. Otherwise the app would make itself a new session | `revoked`, by `admin` | `device_signed_out` |
| The person sets a new password through a mailed link | Ended: whoever asks for the link may have lost the account | `revoked`, by `self` | `device_signed_out` |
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
  `SessionIndex`), as it is on a session, and so is an organization's proof made
  later through SAML, so that a logout finds either. Without it the
  app would sign itself in again a minute later.
- **A scheduled deletion of the account** is canceled by a real sign-in only.
  A refresh or a new session is never counted as one.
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
delivered in the answer of `finish` (§9.3), so it works even when the app has lost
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
   TLS from the pinned origin (and once in the answer of `finish`, §6.3): `copies`,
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
   when the number changes, and at a new session. Applies do not carry it. It is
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
10. **The device side of the offline work does not wait for this one.** It is built
    on personal tokens. Its server part (S1, S2) follows A4 and accepts the app's
    sign-in from the start.

### 6.5 Audit rows and notifications

New audit kinds (in `internal/auditlog/kinds.go`, all with `user`, `device`,
`platform` and `client`):

| Kind | Category | When |
|---|---|---|
| `device_added` | signins | A new device's grant was made. The row has `method` and `provider` of the sign-in, and the network address as every sign-in row does. |
| `device_reauthorized` | signins | A known device signed in again, or verified for an organization (§5.5) |
| `device_signed_out` | security | Ended from Devices or by an account event (`by: self`, `admin` or `system`), or by the app itself (`by: device`) |
| `device_wipe_requested` | security | "Remove data" was asked for (§6.3) |
| `device_wiped` | security | The device confirmed that it removed the data (§6.4). The offline design uses the same kind for a device with a personal token. |
| `device_expired` | security | The sweep ended an idle grant (written once per device) |
| `app_token_reuse` | security | §5.2 |
| `app_access_refused` | signins | `apps.access` or `apps.platforms` refused a sign-in or entry into an organization (§7) |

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

#### The mail about a new device

Every way to sign in leads to the same mail, in a browser as in an app: password,
mailed code, passkey, an outside provider and an organization's single sign-on.
It says when (UTC), on which device and system, with which app, and from which
network address. The approximate place is there only when the server's own
database knows it: no outside service is asked, and the mail does not name the
source, unlike the pages that show places (api.md, "Attribution"). A site
administrator can leave the place out (`mail` of `/api/admin/ip-places`). There is
no button and no link. A device name that holds a link is left out, since whoever
signs in writes it.

What counts as a device the account has used:

- **An app** says which device it was (§5.5). The record of a device that signed
  out itself, expired, or was signed out by the identity provider still counts,
  for as long as it is kept. One that was ended from elsewhere does not. The id
  is what the app says, and is no proof: a person who has the password and has
  read the id of one of the devices can pass for it.
- **A browser** has a mark: a cookie, signed by the server, that names the last
  session of each of the last five accounts used in it. It is good for 30 days
  after the last visit, as long as the reason a session ended is kept. It decides
  about this mail only and signs nobody in. A browser that was already signed in
  gets one at its next visit. Signing out writes the mark once more. An
  organization's own host has marks of its own, as it has cookies of its own.
- A session or device ended from elsewhere, or a password set since, makes it a
  new one again: whoever was there before may not have been the owner. The browser
  in which the password was changed stays known; the one in which a password was
  set through a mailed link does not.
- When any session or device of the account is ended from elsewhere, a browser or
  an app that had signed out before that is new too. Otherwise a copy of its mark,
  or its old device id, would be a way around the mail. So a browser of the
  owner's own may be mailed once more. One that is signed in at the time and used
  after it is not affected. Where nothing was signed in to be ended, nothing is
  recorded, and only a new password makes the earlier ones new.

A new address alone is no new device. The first sign-in of an account is not
mailed, nor is one that still needs a new password or a passkey, until it is
complete. An account gets at most ten of these mails in 24 hours. Finding out and
sending happen after the answer, so neither delays or fails a sign-in.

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
the site makes `POST /api/app/signin` answer `403 app_refused`; the page shows
"Apps are turned off on this server." and no grant is issued. `apps.idleDays` and `apps.maxDays`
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

**No setting for consent.** The person signs in inside the app itself, so there is
no consent page. On the desktop's path through the browser the person is always asked
before the provider answers (§4.3). There is nothing to turn off, so there is no key.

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
  organization's single sign-on, and the proof is added to the device's grant.
- The same holds for offline sync, which uses the access token and no window.
- Turning `ssoOnly` on later takes effect at the next request, with no query.
  Turning it off lets the same grant in again. Nothing is revoked.

**The Apple button and organizations.** Apple is a site social provider like
Google and GitHub, so `signin.social` (`subset`) already decides where it is
offered:

- The sign-in page of the app lists what the site's own page lists: Apple beside
  Google and GitHub (§8.1.1).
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
| An organization's proof, longest age | `apps.maxDays` of the organization, and its `sessions.maxDays` when set explicitly; **where the organization requires its own single sign-on, 90 days as well** (§16, 4); the shortest one |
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
   /api/auth/apple/{slug}/events` receives Apple's signed events (api.md,
   "Apple's notices"). The server verifies the JWS against Apple's keys (`iss`
   `https://appleid.apple.com`, `aud` our Services ID or the app's bundle id).
   An event older than the person's latest sign-in with Apple is ignored, and
   handling one again changes nothing. The handling:
   - `email-disabled`: mark the address undeliverable.
   - `email-enabled`: clear the mark.
   - `consent-revoked` and `account-deleted` (Apple ID deleted), for a person
     **who can sign in some other way now**: remove the Apple identity and its tokens,
     end the sessions and device grants whose sign-in was that identity, audit
     `identity_unlinked` with `by: apple`, and notify the person.
     A link that an organization's domain rule made is no other way: it signs in
     to that organization only. Nor is a mailed code: it may not be sent, or may
     lead to another account.
   - The same for a person **with no other way that works now**: keep the link,
     drop the tokens, end the sessions and devices that signed in with Apple, and
     audit `identity_revoked` with `by: apple`. Apple gives the same subject when
     the person authorizes again, so with the link kept they get back to their own
     account; without it they would get a second, empty one and the first could
     never be opened again.
   - When they also **have no other way at all**, not even one that is switched off
     now or an address of their own: end every session and device, and schedule the
     deletion of the account 30 days later (below). Not for a disabled account.

   Apple's own technote names the event strings inconsistently
   (`account-delete` and `account-deleted` both appear). The handler accepts
   both, and records an unknown type without acting on it
   ([Processing changes for Sign in with Apple accounts](https://developer.apple.com/documentation/signinwithapple/processing-changes-for-sign-in-with-apple-accounts),
   [TN3194](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)).
4. **Keep Apple's refresh token** from each Apple sign-in, sealed like the
   other provider secrets, in the identity link's existing `refresh_enc` column
   (`linked_accounts`), one for each client it was issued to. The loop that
   renews repository tokens must skip these rows. On deletion of the PetalBook
   account, and when the person unlinks Apple, the server calls Apple's
   `/auth/revoke` through a retried job, so a deletion never waits for Apple.
   TN3194 expects this on account deletion, and says a deletion without any
   token is still carried out.
5. **Apple's native sheet comes with the store version.** No rule found requires
   it; it is our plan because it is what an iOS person expects. The provider
   list says `native: "apple"`, the app sends Apple's answer to
   `POST /api/app/signin/apple`, and the server checks it for the app's own id
   and nonce (api.md, "Apple's own sheet, in an app"). Test builds use Apple's
   web page in the system's sheet. For a sign-in made in Apple's sheet the app
   also watches Apple's credential state (the revoked notice, and each time it
   comes to the front), as TN3194 asks of apps. A revoked state alone signs
   nobody out, since removing Apple in PetalBook revokes it too: the app renews,
   and signs out when the device has ended or the link it signed in with (its `id`)
   is still on the account.

**The test build and the store's have one bundle id** (owner, 2026-12-25), so
Apple knows one app. Revoking a person's token on the test server probably ends
their consent for the whole app, and Apple tells only the one address that the
app has. While both servers have Sign in with Apple, an unlinking or a deletion
on one can then sign the same Apple Account out of the other. It can also schedule
the deletion there: unlinking Apple on the test server can have the account on the
official one deleted 30 days later, when Apple is the only way in to it. Until the owner
decides otherwise, tests use an Apple Account that is not used on the official
server. An App ID and a Services ID of its own for the test build would end it.

The Human Interface Guidelines ask that the Apple button is no smaller than the
other sign-in buttons and is seen without scrolling. Google stands first and
Apple last of those that show (owner); all rows are the same size, and Apple is
always among those that show, which on a 375 × 667 screen is in view.

**A person with Apple only: the account is deleted 30 days later** (owner,
2026-12-27). TN3194 says that after `consent-revoked` or `account-deleted` the
requirements of account deletion are to be met: the token, the data kept on the
server and the data on the device. For a person with another way to sign in,
removing what came from Apple is enough in our reading: the account is theirs
through that other way. For a person with Apple only the server schedules the
deletion (api.md, "When Apple ends the only way in"):

- It uses the row and the job of the person's own deletion, with a due time and a
  cause of its own, so the mails, the audit log and the administration never say
  that the person asked for it.
- Signing in cancels it, and the person is told. Every session and device ends at
  the notice, so nobody goes on using an account that is about to go.
- A notice sent again, or one older than the latest sign-in with Apple, moves and
  schedules nothing. A deletion the person asked for stays as it is.
- "Only" means that nothing else exists: a password, a passkey, another provider or
  an address of the person's own counts even while a setting keeps it from working.
- The days run only while the person can cancel. They start again when a disabled
  account is enabled or a deleted one restored, and when Sign in with Apple works
  again after it did not.
- When the day comes the server looks again, and once more when it has disabled the
  account and nothing is gone yet. With another way in by then, or a sign-in since,
  the schedule is dropped and the account stays.
- The blockers of an owner of shared spaces and of the last administrator hold: the
  deletion waits, is tried again each day, and stands in the audit log.

After `account-deleted` nobody can sign in with Apple again. A relay address gets no
more mail, and who has another address is not deleted, so nobody is warned by mail.
That is accepted.

Two smaller points are still open. Whether a relay address that is
not the primary one is removed from an account that has another way in (it came
from Apple and gets no mail). And whether the devices ended by these events also
remove their copies: today they keep them, as after any sign-out from elsewhere,
and removing them would discard changes not yet sent.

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

**We meet this with the deletion of one's own account** (Core #206, Server #331;
"Deleting your own account" in api.md). It is the person's own management, not
administration, so the app has it: Settings → Account → Delete account, the same
page as on the web. It takes effect after 7 days, or at once when the person
chooses that, and signing in within the 7 days cancels it. Those are the terms
Apple asks for: a later date beside an option to delete now, with the length
said.

What it means for devices is in §6.3: asking for the deletion ends every device,
a refresh or a new session never cancels it, and once the account is gone the devices
remove their copies. The one part still to be built is the call to Apple's
revoke (above).

#### 8.1.3 System browser or `ASWebAuthenticationSession`

The guidelines do not name a sign-in API. 5.1.1(vii) asks that
`SFSafariViewController` be visible when used, and 2.5.6 asks for WebKit for
browsing. The app's own sign-in page runs in the app (§4.1). For providers and
single sign-on we use `ASWebAuthenticationSession` on iOS: it is the system's
sign-in session (Safari's cookies, passkeys and password manager), it is
not an embedded webview, and Google accepts it. On macOS the desktop app uses
the default browser for them (RFC 8252). There `ASWebAuthenticationSession` is
only needed if a sandboxed Mac App Store build cannot listen on loopback (§4.3).

#### 8.1.4 Review demo account (2.1(a))

Review needs a working demo account and a live server
([Guidelines 2.1](https://developer.apple.com/app-store/review/guidelines/#app-completeness)).

- We keep an ordinary password account on the official server, with a sample
  space. It has no special code path and no flag, so review sees exactly what
  people get: a password signs it in, finishes in the app, verifies again and
  deletes it, with no mailed code, on a new device and from any country.
- The reviewers get the **username**, not the address: an address typed first
  shows the step for a mailed code. The account has no required passkey and no
  temporary password, has agreed to the terms, and meets no third-party captcha.
- Google Play asks for credentials that can be reused and work at any time, and
  reviews come with any update. So the password is changed only together with
  what the stores' forms hold, not on a schedule.
- Review may test account deletion on it. Someone makes it again before the next
  submission. Nothing is built for this.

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
  `<origin>/account/delete`. It names PetalBook, gives the steps, says what is
  deleted, what is kept and when it happens, links the privacy policy and the
  site's contact address, and has one button: signed out it signs the person in,
  which works without the app, and signed in it leads to the section where the
  account is deleted. The privacy statement (5.15) lists what is kept after
  deletion: the audit rows, for their retention period, what backups hold, and
  the records of ended devices (400 days at most, §6.3). Play asks for the periods, and the page names none itself, so
  **before a submission the official server has**:
  - `legal.privacyUrl`, and in that policy each period as it is really set;
  - `legal.contact`: without it a person who cannot sign in is sent to "the site
    administrator", which is no way to reach us;
  - a rule for the audit log that ends. By default a row stays while it is
    younger than 90 days **or** among the newest 100,000, so on a small server
    it stays for longer than any period stated: set `audit.keepMode` to `and`,
    or days for each category.
- **Privacy policy** ([App Review Guidelines 5.1.1(i)](https://developer.apple.com/app-store/review/guidelines/#data-collection-and-storage)).
  Both stores ask for one, and Apple asks for a link inside the app too. The app
  shows it in About and on the sign-in page once `legal.privacyUrl` is set, so
  the official server has it set before a submission.
- **Data safety form.** Sign-in collects:
  - name, email address and user IDs (account);
  - the device name, platform and app version (the device record);
  - IP addresses in the audit log of sign-ins (security, fraud prevention);
  - crash reports only when the person presses "Send report" (apps.md §13).

  No advertising and no sharing. The form is filled in from this list, and a
  change to the device record or the audit's fields updates it.
- **Google sign-in in an embedded webview is blocked**
  ([Google Developers Blog, 2021](https://developers.googleblog.com/2021/06/upcoming-security-changes-to-googles-oauth-2.0-authorization-endpoint.html):
  `disallowed_useragent`). Our Google sign-in runs in the system browser (§4.3):
  Auth Tab or Custom Tabs on Android, the default
  browser on desktop, `ASWebAuthenticationSession` on iOS. It is never in a
  webview, so it is not affected. We do not use Credential Manager's native
  "Sign in with Google", because the account is ours and Google is one of
  several ways in. It could be added on Android later by a route like the one for
  Apple's native sheet (§8.1.1).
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
  {"client_id": "https://web.petalbook.app/oauth/clients/desktop",
   "client_name": "PetalBook for desktop",
   "redirect_uris": ["http://127.0.0.1/callback", "http://[::1]/callback"],
   "grant_types": ["authorization_code", "refresh_token"],
   "response_types": ["code"], "token_endpoint_auth_method": "none"}
  ```

  `ios` and `android` answer `404` and are refused on a server whose association
  flags are not set (§2.1). The flags are built in A2 (§15), so a server can offer
  `ios` as soon as the app has its identifier. Then `ios` lists
  only `<origin>/app/callback/ios`, and `android` only
  `<origin>/app/callback/android`. The documents are served for transparency; the server never fetches its own.
- `GET /.well-known/apple-app-site-association` and
  `GET /.well-known/assetlinks.json`: from `--apple-app-id` and
  `--android-app`, otherwise `404`.
- `GET /app/callback/{ios|android}`: when the system did not hand the link to
  the app, a page saying "Open PetalBook to finish signing in." with no
  script. The code in the address is useless without the app's verifier and
  secret.

### 9.2 `GET /oauth/authorize` for apps

The parameters are those of §4.3. In addition to today's checks:

- `client_id` is one of the three first-party IDs, and `redirect_uri` is one
  of that client's forms. For desktop these are exactly
  `http://127.0.0.1:<port>/callback` and `http://[::1]:<port>/callback`, with a port,
  never `localhost`, and without user info, query or fragment. Otherwise the
  error page shows `invalid_request` and nothing is redirected. The address is kept
  with the attempt, and `POST /api/app/signin/code` compares it: a desktop has to give it, a
  phone may.
- `resource=<origin>/api/app` with any other client: the error page shows
  `invalid_target` (§2.3).
- `scope` is ignored for apps. The grant is the person.
- `attempt`: the id of a sign-in started by `POST /api/app/signin` with the same
  client and still open. Otherwise the error page shows `invalid_request`.
- `provider`: one that the site offers, or the one of the organization the address
  belongs to; the browser goes straight there, or on desktop by way of the question of
  §4.3. `login_hint` is the address.
- The browser's PetalBook session is not read, and none is made in it.
- The question on desktop is answered by `POST /oauth/authorize`, from its own form
  only: the form holds one secret, which is good once, a host-only cookie another, both for
  10 minutes; a request from another site is refused, and the page cannot be framed. It
  belongs to the waiting attempt, not to a browser session.
- The same cookie says which browser opened the address of a desktop. When another opens the
  same one, somebody else has it and nobody can tell who was first: the request is over for both,
  for good. The browser that has the cookie may load it again. An address is known by its
  `code_challenge`, whatever else in it differs, as only that decides whether the app's verifier fits.
  The attempt remembers each one that was opened, 16 at most; one more ends the attempt.
- The `state` sent to a provider ends in the app's platform, so an answer that comes when the
  attempt is gone is told from one of the browser's own sign-in, which it leaves alone.
- An answer for an attempt that is over, replaced or unknown ends, on desktop, on a plain
  page of the server. It is never sent to an address of the request, or to a port
  where the app may have stopped listening and another program may have begun.
- A disabled account is refused when the app presents the code. A sign-in for one
  organization only is let through and limited (§5.4).
- `apps.access: refuse` and `apps.platforms` are judged when the sign-in starts
  (§9.5), again here, and again at Continue.
- The existing cap of 1000 requests waiting per server holds.

### 9.3 The token answers

The page `/oauth/consent` and its route stay as they are, for MCP clients only.

`POST /oauth/token` refreshes an app grant as it refreshes any other. The
exchange of a code for an app is not made there but at `POST /api/app/signin/code`
(§9.5). `finish` gives the first tokens:

```json
{"device": {"id": "01JF0D3V1C", "name": "NORA-LAPTOP"},
 "access_token": "…", "token_type": "Bearer", "expires_in": 600, "refresh_token": "pbr_…"}
```

`409 device_limit` comes from `finish` when the person has 20 active devices; the
page lists them with "Sign Out" beside each.

When the sign-in was started with the ID of a device that had ended while a
removal was waiting, the answer of `finish` also carries that removal, as a refused
refresh would: `"copies": "remove"` or `"remove": […]`, and `wipe_receipt`. It is
about what the app kept before this sign-in. The app deletes it and confirms before
it does anything else (§6.3).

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

`petalbook_idle_days` comes with `expired`: the limit that applied.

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

### 9.5 Signing in and the window's session

- `POST /api/app/signin`: `{client, deviceName, os, device?}`;
  `200 {secret, attempt, expires}`. `attempt` is the id that names the sign-in in
  the browser (§4.3); it is not a secret.
  - `deviceName`: 1–80 characters after trimming, control characters removed. If
    missing, the platform's name is used ("Windows computer"). `os` is one of the
    client's systems.
  - With an app access token it starts a verification for one organization
    (`tenant`), a link (`link`), or without either a new sign-in of the same person
    on the device (§5.5).
  - `403 app_refused` when `apps.access` or `apps.platforms` of the site forbids
    it, with the audit row `app_access_refused`. `426 client_too_old` when
    `PetalBook-Client` is below the minimum (apps.md §10).
- `POST /api/app/signin/code`: the secret, the code and the PKCE verifier; makes the
  unfinished session. `409 signin_failed` has the reason in `code`.
- `POST /api/app/signin/finish`: the secret and the unfinished session; `200` with
  device and tokens. Repeated within 60 seconds: the same answer.
  `409 signin_unfinished` names what is still needed.
- `POST /api/app/signin/apple` (A8): §8.1.1, item 5.
- `POST /api/app/session` (app access token): `204` with the session cookie,
  `Max-Age` 24 hours. The session has `client = 'app'`, `grant_id`, `device_id` and
  the grant's proofs. A grant keeps at most two; a third ends the oldest. The
  session is fresh for step-up only within 10 minutes of the sign-in in its proofs.
  A request with an `Origin` or `Sec-Fetch-Site` of another site gets `403`.
  `401 token_*` as for every token. An app below the minimum version still gets its
  session, so that it can show what is on the device.
- `GET /api/ping?n=…`: no session; `204` with `PetalBook-API: 1` and
  `PetalBook-Ping: n`. Every `/api` answer carries the first header.
- `GET /api/meta` has `publicUrl`, `api` and `clients`; the lowest interface version is
  not built yet.
- `POST /api/auth/discover` and the routed answer of `email/begin` gain
  `organization: {name}` (not sent yet).

### 9.6 The device, seen from the app

- `GET /api/app/device` (app token): `{"id", "name", "state", "platform",
  "os", "user": {"id", "name", "avatar"}}`, for the shell's account menu
  without loading the web.
- `POST /api/app/device` (app token): `{"name"?, "unsynced"?}`. It renames
  the device or reports the unsynced count, and answers `204`. It is the only
  way the count is reported: when it changes, and at a new session. It is limited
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
| `signin_failed` | 409 | A provider's sign-in did not work; `code` says why |
| `app_refused` | 403 | The organization (with `tenant`) or the site does not allow apps, or this platform |
| `device_limit` | 409 | 20 active devices; the answer lists them |
| `signin_unfinished` | 409 | The sign-in still needs a step, which the answer names |
| `client_too_old` | 426 | The app is below the minimum version (apps.md §10) |

## 10. Tables and indexes

**As built, the device and its sign-in are one row of `app_devices`**, not a device and a
row of `oauth_grants`: there is exactly one of each for the other, and every statement
about the grants of MCP clients would have had to leave the apps out. The row has the
proofs of §5.4 (`proofs`), the live refresh token (`refresh_hash`, `refresh_gen`), the one
it replaced (`refresh_prev`), the generation at which the last sign-in on the device began
(`refresh_floor`), and how it ended (`ended`, `ended_by`, `end_reason`, `end_copies`). There
is no `state`: a device is active while `ended` is 0. `oauth_grants` is left as it was, and
what is said of it below holds for `app_devices`. The columns for a wipe, the unsynced
count, a newer record and `sessions.grant_id` come with the slices that use them. Sign-ins
under way are in memory: after a restart of the server the app begins again.

What follows is the plan as it was made.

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
`client` column is `app` for the window's sessions and `signin` for unfinished
ones.

One thing is left to decide: which column of `oauth_grants` holds the organization of a grant for one
organization only (§5.4).

`oauth_grant_saml` is new: the columns of `saml_sessions`, keyed by the grant and
the provider, with an index on `(provider_id, name_id)`. It is how a provider's
logout finds the devices its sign-in made (§6.3).

Account addresses gain `undeliverable BIGINT NOT NULL DEFAULT 0` (§8.1.1), in
slice A8: the time Apple said that forwarding is off, 0 when it is not known to
be. It is in no index. The index of the renewal loop becomes one of the rows
that are renewed (`renew_at > 0`), so that Apple's rows stay out of it. Apple's refresh token needs no column: the identity link
(`linked_accounts`) already has a sealed `refresh_enc`.

**PostgreSQL points.** The judge checks these:

- partial indexes are identical on both databases (both support `WHERE`);
- the `UNIQUE` on `grant_id` excludes `''`;
- ending a grant and its device and sessions is one transaction;
- the `kind = 'app'` refresh path takes the grant's row lock as the MCP path
  does (`refreshlock_test.go` covers both kinds);
- the hourly sweep deletes in bounded batches;
- `finish` locks the person's row, so that two at once cannot pass the limit
  of 20 devices;
- no `LIKE` and no text comparison depends on the locale.

**Cost per request.** An app access token is checked as an MCP token is
today: a signature, then the grant cache (30 seconds; at once in-process),
with no query. The window's session is an ordinary session. `last_seen` and
`app_version` are written at most once an hour, at a refresh or a new session,
never per request.

## 11. Rate limits

They use the same in-memory tables as sign-in (10,000 keys, the oldest
dropped). Addresses are counted as in "Conventions".

| Route | Limit | Over it |
|---|---|---|
| `POST /oauth/token`, app grants | 10 successful refreshes a minute per grant. Failed codes and unknown refresh tokens count in the token failure table (10 a minute per address, as for API tokens). A refresh refused with a reason does not count as a failure. There is no limit on successes per address: an office with a few hundred devices behind one address would be locked out. | `429 temporarily_unavailable` with `Retry-After` |
| `POST /oauth/revoke`, `POST /oauth/device/wiped` | 30 a minute per address | `429` |
| `GET /oauth/authorize` (app) | The existing pending cap (1000 per server) | Error page |
| `POST /api/app/signin` | 30 a minute per address | `429 rate_limited` |
| Sign-ins under way | 100 at once per address, 10,000 on the server. Where there are too many, one in which nobody signed in makes room: one of the same address, or in all one of the address that has the most, the oldest first | `429 rate_limited`, only when a person signed in in each of them |
| `POST /api/app/signin/finish` | 10 per secret | `429 rate_limited` |
| `POST /api/app/session` | 30 a minute per grant | `429 rate_limited` |
| `GET /api/ping` | 120 a minute per address | `429` |
| `POST /api/app/device` | 6 a minute per device | `429` |
| `POST /api/auth/apple/{slug}/events` | 600 a minute in all. A bad signature is dropped without work after the first key check. | `429` |
| New devices | 20 active per person, and 10 new devices a day per person | `409 device_limit`; the page says which limit it was |

## 12. The desktop shell's side

These are PetalBook-Desktop's slices DS2 and, for the browser path, B1 (apps.md
§6.7 and §15 here), with the details fixed here.

### 12.1 Opening the browser

`shell.openExternal` is called only with `http://127.0.0.1:<port>/start/<random>`, an
address of the app's own listener (§12.2) that is good once and says nothing. On Linux the
address is an argument of `xdg-open` and of the browser, which every user of the computer can
read (`/proc/<pid>/cmdline`). Whoever read the authorization URL there could sign in at it as
themselves and bring their answer to the listener, whose `state` and port are in it: the victim's
app would then be signed in, or linked, as somebody else. The listener leads the browser to the
authorization URL, which the main process built from the constant origin (§2.1). It never
comes from the page: `signin.external` takes a provider and an address, and
`account.reauthenticate` a `tenant`, checked as a slug (`[a-z0-9-]{1,63}`). One
flow at a time: a second one cancels the first and closes its listener. Before the
browser opens, the transition is shown and the connection checked (§4.5). While it
is open the card says "Continue in your browser", with Cancel and "Open Browser
Again".

### 12.2 The loopback listener

- It binds `127.0.0.1`, port 0, before the browser is opened, and listens for
  at most **10 minutes**, the life of a provider attempt. Then it closes, and the
  app shows "Sign-in was not completed in time. Try again."
- `GET /start/<random>` (32 random bytes) answers with `302` to the authorization URL, `no-store`
  and without a referrer, once. Only a visit counts: a request that `Sec-Fetch-*`, `Sec-Purpose`,
  `Purpose` or `X-Moz` names as something else gets `404`, and so does `HEAD`.
- A **second** visit before the answer means that two browsers have the address. The attempt
  ends at once: the listener closes, the server is told (`{"code": ""}` with the secret, §9.5),
  the tab shows a page, and the app says that the sign-in is over and offers it again, with a
  new attempt. After the answer the address does no harm: it shows the last page.
- On **Linux** a connection counts only when it is of the same user: the client's end is looked
  up in `/proc/net/tcp` and `tcp6` (open, and with the app's uid). Another user gets `404` for
  every address and ends nothing. So nobody who is quicker than the person's browser gets on, and
  nobody can stop a sign-in. Where the tables cannot be read, the rule of two visits stands alone.
- Otherwise it answers only `GET /callback`. Everything else (a favicon, a probe) gets
  `404` and does not end the flow.
- It checks:
  - the `Host` header is `127.0.0.1:<port>`;
  - `state` equals the stored one (constant-time comparison);
  - `iss` equals the origin (RFC 9207, against mix-up);
  - `code` is present, or `error` is present (then it shows the error and
    ends; `access_denied` is the person's Cancel).
- An attempt that is over does not come back here (§9.2): the browser shows the
  server's page, and the app waits until its own time is up or the person cancels.
- A request with a wrong `state` or `iss` gets a page "This sign-in was not
  started by this app" and does **not** end the flow, so a local process
  cannot cancel the person's sign-in by guessing first. Only the right
  request ends it.
- The answer is a static page, "Signed in. You can close this tab and return to
  PetalBook.", with no script and nothing loaded from elsewhere, and these
  headers: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src
  'none'`. Then the listener closes and the app's window comes to the front. The
  code is exchanged at once, so a copy of the URL in the browser's history is
  useless (single use, 60 seconds, PKCE, and the attempt's secret).
- The verifier and `state` live in memory only, and are dropped at the end of
  the flow.

### 12.3 Keeping the credential

`account.json` in the app data directory holds:

```json
{"version": 1, "active": "<user id or null>", "accounts": [
  {"user": {"id": "…", "name": "…", "email": "…", "avatar": "…"},
   "deviceId": "…", "refresh": "<encrypted>", "tenant": null,
   "state": "active | ended | revoking", "reason": "…",
   "lastPath": "/s/…", "unsent": 0, "copyAsked": false}]}
```

- One account is active at a time. Ended ones stay listed, so a later "Remove data"
  still reaches them.
- `tenant` is set when the sign-in is for one organization only (§5.4).
- `copyAsked` becomes `true` when the first view after sign-in, which holds that
  question, is left (apps.md §6.8).
- Each account has its own browser storage, `persist:account-<user id>`. Sign-in
  uses a temporary one.
- The `user` member is for the account menu before the network answers. It
  is not a secret.
- The file is written atomically (a temporary file, then rename) after every
  rotation, before the new token is used. If the app is killed between the
  answer and the write, the next start sends the old token. Its successor was
  never presented, so it is still good and gets a new one (§5.2). Nobody is
  signed out.
- The Linux fallback is in §5.6.
- After the device was signed out from elsewhere the entry stays, as `ended`. The
  dead token is kept to learn of a later "Remove data" (§6.3).

### 12.4 The window's session

Each account has its own partition. At launch and after sign-in the shell refreshes
if needed, asks for the session cookie with the partition's own `fetch`, and opens
the interface from the device. On `401` the page calls `account.renew` and repeats
the request.

- Renewal does not reload the page, so typing in the editor is not lost.
- **The page never sees a token.** The cookie is HttpOnly. The bridge's
  `account.*` calls return only how they ended (apps.md §7.2). The preload exposes nothing about the
  credential. The access token stays in the main process and the engine.
- `account.changed` tells the web when the account signs in, fails to renew,
  or signs out.

### 12.5 The engine's use of the token

The kept spaces of the signed-in account are served by a process of its own,
`petalbook-engine account`, the phones' engine behind loopback. It is started
with the launch secret on stdin and the ready line on stdout, as the local engine
is, and every request carries that secret as a bearer token. The calls and lines
are in docs/api.md, "The engine of an account".

- **The pinned origin.** The shell names it when it opens the account (`open`).
  The engine syncs with no other host, and follows no redirect.
- **Getting a token.** The engine asks by a line on stdout,
  `{"type": "token", "ask": 7, "fresh": false}`, and the shell answers with the
  `token` call. It asks before every request to the server; after a `401` it asks
  with `fresh`, and the shell refreshes (single-flight) before it answers.
- **The engine never holds the refresh token**, never writes a token to disk,
  and never logs one (the log filter of apps.md §11 includes `Bearer`).
- **An ended sign-in.** On a refused refresh the shell answers the next ask with
  what the server said, `{"ended": {"code": "…", "copies": "…", "remove": […]}}`.
  The engine applies it (server-spaces-offline.md §3.6), and sends the server the
  receipt itself.
- **Before the sign-in can be read** (a locked keychain) the shell answers
  `notNow`, and nothing is concluded from that.

### 12.6 Sign-out in the app

First the unsent text is settled, by the page: it lets the editors finish saving, and if
anything is left in the window's storage it asks whether to send it first, keep it on
this device or delete it (storage-and-sync.md, "Signing out"). Then it calls
`account.signOut`, with `keep` for a shell that lists `account.signOut.keep` (apps.md
§7.2). What is left in the copies (server-spaces-offline.md §3.4) the page asks about in the same
question, and passes the answer on as `changes`. Only then are the steps below taken. Signing out here
removes the copies. That is the difference from a sign-out made elsewhere, which
keeps them, read-only.

The engine goes first (the `signOut` call, or `forget` when no account is open):
it may refuse, with `unsent` for example, and then all is as it was, the sign-in
included.

1. The engine removes the account's copies. It asks for a token once more, to tell
   the server.
2. `POST /oauth/revoke` with the refresh token. If the network is down it is
   retried at the next start; the token is kept encrypted until then, marked
   for revocation, and not otherwise used. **The exception is a system without a key store**
   (§5.6), where the token is never written: signed out there without a network, and quit
   before it is back, the app cannot tell the server any more. The person is signed out on
   this device all the same; the device stays in the list of "Signed-in devices" until it is
   removed there.
3. `POST /api/logout` in the partition, which ends the window's session.
4. `session.clearStorageData()` on the partition; with `keep: true` its cookies, caches
   and databases (the last answers of the server) only, and the texts in its localStorage stay for the same person's next
   sign-in. A sign-out the app was ended in is finished at the next start, and only while nobody else has signed in.
5. The account's entry in `account.json` is deleted, except for a pending
   revocation (`revoking`).

Signing out, or a change of person, cancels the unfinished downloads of that
place and removes them from the list.

### 12.7 Unsent text after an ended sign-in

When a sign-in ends elsewhere, the text that exists only in the account's storage
stays there and does not expire. It has no page of its own (apps.md §6.8), and the
sign-in page does not show it: what stands there is only text that could not be
stored anywhere, until it was copied and dismissed (`RescuedTexts.tsx`). After the same person signs in again:

- the lists mark its pages, and what can be sent is sent by the ordinary path;
- a text whose page is gone, or can no longer be written by them, is shown to them, to copy
  or to discard;
- other texts wait where they were typed, such as a quick note or a template.

When somebody else signs in, an app that keeps spaces on the device counts it in "Content
left by other accounts" in Settings, Storage (apps.md §9.5), without saying whose it is.
Only the person's own Discard, that button, a choice at a sign-out (§12.6) or a removal of
data (§6.4, not built yet) deletes it.

## 13. Security review points

1. **Redirect interception.** PKCE S256 binds the code to the app that
   started the flow, and the exchange also needs the attempt's secret, and on desktop the
   same `redirect_uri`. Loopback is reachable by other local users, but a stolen code alone is
   useless. Phones use claimed `https` links, never schemes.
   **A code that is brought in** is the other half: none of these stops somebody who knows
   the authorization URL from signing in there as themselves and giving the victim's app the
   answer. So on desktop that URL is never an argument of a program, its start address is
   good once, other users of a Linux computer are refused at the listener, and the server
   ends a request that a second browser opens (§9.2, §12.1, §12.2). Programs of the same
   user are not kept out: they can read the app's memory and the browser's as well.
2. **Mix-up and CSRF at the callback.** `state` is checked in constant time,
   and `iss` must equal the pinned origin. A wrong `state` does not end the
   flow (§12.2).
3. **Session fixing.** An unfinished session works only with the secret that its own
   app holds. A browser session cannot call `finish`.
4. **Open redirect.** The browser path returns only to the redirect forms of §4.3.
   The shell follows no redirect of `/api`.
5. **Client impersonation.** The app resource is only for the server's three
   IDs and their redirect forms. There is no dynamic registration and no
   foreign metadata document for it (§2.3). A program that imitates the app cannot
   be told apart by the server; the code mail and the new-device mail name what
   asked (§4.2), and through the browser it gets nothing unless the person is asked
   and agrees (§4.3). One that calls itself the app of a phone is held up too, but for a browser
   that it starts itself as if on Android (§4.3).
6. **Token theft at rest.** Only the refresh token is stored, and only through
   the system's credential store. There is no plain-text fallback on Linux.
   Rotation with reuse detection ends the grant of a copied token once both
   copies have been used (§5.2; this rule needs the closest review). Proof of possession is reserved (§5.6).
7. **Token theft in transit.** TLS to the pinned origin only. Tokens are never
   in URLs, argv, the environment or logs. Nor is what belongs to a sign-in in argv or logs: the
   authorization URL with `state`, the attempt, the invitation and the address typed. The
   server logs paths without their query; a proxy before it has to do the same. In the
   browser's history the URL stays only where the server's question was shown. The engine gets tokens only through
   its stdin pipe.
8. **Page JavaScript.** It cannot reach any token: HttpOnly cookie, bridge
   calls without secrets, sender checks (apps.md §7.3).
9. **Privilege.** App sessions get no administration from the server itself.
   App tokens reach only the session, device and sync routes, and are refused
   everywhere else. Both enter spaces only as a member (§5.3). A handler that
   checks for an administrator inside an ordinary route is not caught by the
   route table; the review of A3 looks for those.
10. **Organization gates.** The browser session's own gate, `GateOf`, for app
    sessions and app tokens alike, with per-tenant proofs. Nothing about an app session bypasses `ssoOnly`,
    `passkeyRoles` or a session length an organization has set. A sign-in for one
    organization only makes a grant that opens nothing else (§5.4), and an emergency
    proof is never copied.
11. **Revocation reach.** Ending a grant stops its access tokens at once in
    process (within 30 seconds for another process), ends its sessions in the
    same transaction, and the next refresh learns why.
12. **Integrity of a removal.** It is started only by the server's answer over
    TLS to that device's refresh or `finish`, and never by an unknown token. It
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

- **The fake-shell end-to-end test** (`app_signin_flow_test.go`), with one client
  that plays the shell and the page:
  - it starts a sign-in, signs in with a password with the secret as a header,
    calls `finish`, then `/api/app/session`, and reads `GET /api/session`
    (`client: app`, the device listed);
  - for the browser path, a test HTTP listener on `127.0.0.1:0` plays the loopback
    and a second client the browser: it follows `/oauth/authorize` to the provider
    and back; the shell part checks `state` and `iss` and exchanges the code with
    the secret.

  Variants:
  - passkey (with the existing WebAuthn test helper);
  - OIDC and SAML through `internal/auth/testidp`; a provider error; Cancel on the
    page before the provider; an answer to that page that is forged, late or repeated;
    the providers that ask by themselves;
  - a held session, changed terms, waiting for approval: `finish` answers
    `signin_unfinished`, and no device is made until the step is done;
  - a disabled account, which gets no device;
  - the address-first page on and off: single sign-on found by the address, a
    mailed code, sign-up by the code, the password;
  - a personal account signed in through an organization's domain rule: that
    organization opens, the personal space and account settings do not;
  - the browser is signed in to another account: its session is neither used nor
    changed;
  - a known device: a new grant, the old one `replaced`; the id of someone else's
    device: ignored; a device whose grant expired: a new record, `device_added`,
    the old record superseded;
  - a verification for an organization adds the proof and keeps the grant.
- **The unfinished session and `finish`**: every route outside its list is refused; a
  browser session, no secret, the secret of another attempt or a late one: refused; a
  repeat within 60 seconds gets the same answer and makes no second device; the
  secret is in no log.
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
- **Client restriction**, on `/oauth/authorize`: a dynamically registered client,
  and a foreign metadata document, asking for the `app` resource → `invalid_target`, with
  no redirect. A first-party client with a non-loopback redirect is refused.
- **A sign-in that is another's**: a second browser at a desktop's address; the desktop without its
  `redirect_uri` at the exchange, or with another; the code at the server's own iOS callback; an
  Android client in a computer's browser; a lost answer beside a sign-in of the browser's own.
- **The window's session**:
  - `Sec-Fetch-Site: cross-site` or a foreign `Origin` → `403`;
  - the cookie's `Max-Age` capped at 24 hours; a new session is not fresh by itself;
  - 60 daily renewals on several devices: all browser sessions survive.
- **Ping**: the value comes back, no query is made, and every `/api` answer, errors
  included, carries `PetalBook-API: 1`.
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
    new device is untouched; a removal already waiting comes in the answer of
    `finish`;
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
  - `apps.access: refuse` at the site → `403 app_refused` at the start, no grant;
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
  no query; a new window session costs one insert. Explain tests for the new indexes,
  as `db_explain_test.go` does.

Core (web), with the fake bridge:

- `account.renew` on a 401 retries the request once;
- administration is hidden in a shell, and the "administration is on the
  web" page appears;
- the Devices section (list, current, rename, sign out, the removal dialog with
  the unsynced count unknown, zero, three and old, reverify; no removal on a
  superseded row), checked at 375 px and 768 px;
- the sign-in page in an app: each step, the single sign-on step where it is optional
  and where it is required (§4.4), the transition and its two time limits,
  reduced motion, cancel, a timeout; every place that starts a provider calls
  `signin.external`; no other company's captcha is loaded;
- what an app opens with (apps.md §6.8), and what is left of a person's text after their sign-in ended;
- `app_refused`, `signin_unfinished` and `client_too_old` texts in both languages.

PetalBook-Desktop (DS2, B1), in TypeScript:

- the loopback listener: the start address once, twice, fetched ahead and by another user; no
  argument of a program holds anything of the sign-in; a wrong `state` keeps listening, a wrong `iss`, the
  `Host` check, the 10-minute timeout, `404` for other paths, the headers of
  the answer;
- single-flight refresh with two callers and the engine asking at once;
- the write-before-use of `account.json`;
- the carrier follows no redirect: a provider that redirects elsewhere (apps.md
  §6.9);
- sign-out with the server stopped after typing: nothing is lost without an answer;
- the `basic_text` fallback writes nothing;
- the account's engine (§12.5): the lines `token` and `changed`, and the answers
  `token`, `notNow` and `ended`; sign-out with each choice, and one that is
  canceled while it sends.

The end-to-end run against a real server and a real browser is a written
checklist per system in the reports of DS2 and B1, as the kill tests of the desktop's
S1 are.

## 15. Milestones, pull requests and parallel work

The slices of the offline copies (C1, W1, W2, E2b, E2c, S1, S2, X1) are in
[server-spaces-offline.md §9](server-spaces-offline.md#9-slices-and-pull-requests).
They are named here where one waits for the other.

| Slice | Where | What | Waits for |
|---|---|---|---|
| **D1** | Core | This design, server-spaces-offline.md and apps.md, revised together | |
| **F1** | Desktop | apps.md §6.7 | The title bar work |
| **A1** | Core | The contract: §9 in api.md, types and mock; the bridge calls of apps.md §7.2; ping and its header; what an app does on each refusal | D1, moderation, the fix for lost typing |
| **V1** | Core (web) | The views of apps.md §6.8 (the switch of the first view is only drawn), the one function that starts a provider. For the browser too: no single sign-on button on the first step, `/login/sso` leads to `/login`, the single sign-on step of §4.4 | D1, moderation, the title bar work; final check after A1 |
| **N1** | Core (web) | The connection rules of apps.md §9.6, the time limits, the misbehaving server; browsers too | The fix for lost typing; A1 for the ping |
| | Core | **A Core release** | A1, V1, N1 |
| **A2** | Server | App grants: the three clients, the association flags and files (§2.1), sign-in start, unfinished session, `finish`, refresh, revoke, grants for one organization only, the shared function that ends a device, all of §10 except what A8 needs. Works with MCP off | A1, moderation in the server |
| **DS2** | Desktop | §12 without the browser path | F1, the Core release; built against a fake server |
| **A3** | Server | App tokens and the window's session (`POST /api/app/session`): one authenticator, no administration, spaces only as a member, `GateOf` for apps, `sessions.*` when set explicitly, sessions counted apart | A2 |
| **B1** | Server, then Core and Desktop | The browser path: sign in and verify (§4.3 to §4.6) | A3, DS2 |
| **U1** | Core, Desktop; one server route after B1 | Signed updates of the interface (apps.md §10) | DS2 |
| **DS3** | Desktop | apps.md §6.7 | DS2 |
| **A4** | Server | Ending devices: every trigger of §6.3, the routes, receipts, notices and mail, SAML logout, the sweep. Whole devices only; the removal of single spaces comes with S1 | The server part of B1 |
| **A6b** | Core (web) | Devices, browser sessions, the `apps.*` settings | The server part of B1; beside A4 |
| **SN1** | Core | Show, then renew (apps.md §9.5) | N1, C1 |
| **DS4** | Desktop, Core | apps.md §6.7 | S2, E2b, E2c, N1, W1, DS3 |
| **A7** | both | The whole flow against the real server, recorded shapes, measurements, the demo | All above, and X1 |
| **LK1** | all | Linking providers and repositories in the app (§4.3) | DS4 |
| **A8** | all | Store readiness: Apple on, its native sheet, relay, events and revoke, `undeliverable`, the public deletion page | A7; needed before the first store submission, not for the desktop beta |

The former A5 and A6a are part of V1 and B1. iOS can start its scheme handler
(apps.md §6.9) at once and takes V1's views from the Core release. It joins sign-in
after A3, and single sign-on and providers with B1, and has its own part of U1 before
its first store version. Testing with one old app version starts with version 1
(apps.md §10).

Each slice is reviewed before merge. State tests run on SQLite and PostgreSQL.

### 15.1 Beside the offline copies and the to-do reminders

- **Sign-in comes before the server part of the offline copies.** The removal of
  single spaces comes with S1; until then `remove` is never sent.
- **One slice at a time edits the server's schema**, routes, settings registry and
  kinds: A2, A3, B1, A4, S1, S2, LK1, A8.
- **The other serial lines:** Core's contract A1, C1; Core's web V1, N1, B1, A6b,
  W1, SN1, W2; the desktop F1, DS2, B1, U1, DS3, DS4.
- **The demo's data** is recreated after A2, and again after S1 and S2.
- **The pull requests this waited for are merged**: the address-first sign-in
  and own account deletion (Core #206, Server #331) and the to-do reminders
  (Core #207, Server #333).
- **Lists both repositories compare** (registries, error codes and their texts)
  change in a small Core change paired with each server slice and merged just
  before it.
- **Phone push.** The reminders reserve it, and this design reserves
  `app_devices.push_token` for it, so the reminders' push design needs no device
  table of its own.

## 16. The owner's answers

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
4. **Where an organization requires its own single sign-on, the app asks for it
   again every 90 days** by default; the organization may set it shorter. Someone who
   was disabled at the company's identity provider loses that organization's
   spaces within that time, even if nobody removed them here. Only that
   organization asks; the app stays signed in (§7.3).
5. **An app signs in inside its own window.** The browser opens only for a
   third-party provider or an organization's single sign-on, after a short
   transition that names the destination (§4).
