# Reports, blocking and content filtering

English | [简体中文](moderation.zh-CN.md)

Decided by the owner on 2026-12-21: people can report content, block a person,
and content is checked before it is made public. Both app stores ask for these.
They are built after to-dos (Core #205, Server #330). This is the design; no
code exists yet. When a slice is built, its contract moves into `docs/api.md`
and that file is then the authority.

Paths under `internal/` and `cmd/` are the server's repository; `web/`,
`engine/`, `client/` and `docs/` are this one.

## 1. Summary

- **Reports.** Anyone who can read something another person made can report it:
  a public page (signed in or not), a page in a shared space, a shared space
  itself, a person. A report keeps a copy of what the reporter saw. An
  organization's administrators handle what happens inside it; the site's
  administrators handle public pages, the personal home and whatever is sent
  to them. Space owners do not receive reports.
- **Blocking.** In the personal home, where strangers meet, a blocked person
  cannot find the blocker or add them to a space. Inside an organization a
  block does not change who works with whom.
- **Filtering.** Text is checked only when it becomes public or becomes a name
  others see. Private notes and pages of shared spaces are never checked. The
  check is a short word list on this server; nothing is sent elsewhere.
- **Terms and contact.** Agreeing to terms exists already. A contact address
  and the content rules do not, and are added.

Two facts found in the code shape the design: **there are no comments and no
mentions today**, and **a stranger can add any person of the personal home to
a space, at once and without asking**.

## 2. What the stores ask

Read on 2026-12-21: Apple's
[App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
(last updated October 16, 2026) and Google's
[User Generated Content policy](https://support.google.com/googleplay/android-developer/answer/9876937).
The wording below is ours.

| Asked | By | Here |
|---|---|---|
| A way to filter objectionable material before it is posted | Apple 1.2 | Section 7 |
| Reporting content, with timely answers | Apple 1.2, Google | Section 5 |
| Reporting people | Google (public content, and closed communities such as a company) | Section 5 |
| Blocking people | Apple 1.2; Google for public content, and for one-to-one contact, which it says includes tagging and mentioning | Section 6 |
| Published contact details | Apple 1.2 and 1.5 | Section 8 |
| Terms accepted before a person creates or uploads, which define and forbid objectionable content | Google | Section 8 |
| Ongoing moderation, with action against offenders | Google | Section 5.6 |
| Deleting the account inside the app | Apple 5.1.1(v) | Built |

What the texts leave open, and how it is read here:

- **How fast "timely" is.** Apple gives no number in this rule. We show a
  target of our own from a setting, 24 hours by default (owner question 1).
- **What counts as posting.** Neither text says whether a private note or a
  document shared with chosen people must be filtered. We read "posted" as
  *made public or shown to people who did not choose it*. A reviewer may read
  it more widely. If so, `moderation.filter` can be extended to shared spaces
  without changing its shape.
- **What the filter must be.** No method is named: no word list, service or
  accuracy.
- **Whether signed-out visitors must be able to report.** The stores speak of
  the app's users. We include visitors because public pages reach them, and
  because EU law asks a hosting service to take notices from anyone
  ([DSA article 16](https://www.eu-digital-services-act.com/Digital_Services_Act_Article_16.html)).
  Whether and how that law applies to the official server is for a lawyer; the
  design only avoids making it hard to follow.
- **Child safety standards.** Google's
  [separate policy](https://support.google.com/googleplay/android-developer/answer/14747720)
  covers apps listed as Social or Dating and anonymous or random chat. A notes
  app is not among them, so the Play category matters: choose Productivity.

## 3. Where one person's content reaches another

Found in both repositories at their `main` of 2026-12-21.

| Path | What reaches whom, today | Report | Block | Filter |
|---|---|---|---|---|
| **Public pages** (`internal/pubsite`, `engine/publish`): `/p/{space}/{page}` | Title, body, cover, listed fields and attachments, to anyone. Off by default | Yes, by anyone | No: anyone can read them signed out | Yes |
| **GitHub Pages** | The same pages, pushed to a repository of the owner's | To GitHub. A takedown here also removes what we pushed | No | Yes, the same check |
| **Shared spaces** | Pages, files, history and editors' names, to the members. Members come from the space's own organization, or the personal home | Yes, by a member | Section 6 | No |
| **Being added to a space** (`POST …/members`, `…/members/batch`) | Takes effect at once. The person gets the notification `invite` with the space's name and the adder's name | The space or the person | Yes, in the personal home | The space's name |
| **People search** (`GET /api/people`) | Id, username and name of everyone in one's organization. In the personal home, of **every account** in it, from two characters | The person | Yes, in the personal home | Names |
| **Names** | Member lists, history, search, notifications | The person | – | Yes |
| **Avatars** | `GET /api/avatars/users/{id}` answers people of the same organization. The web app draws other people's pictures only in the site's administration; member lists show initials | The person | – | No (pictures, section 7.4) |
| **Covers** | A cover is a page's image: it goes where the page goes | With the page | – | No |
| **Notifications and mail** | Facts only. The free text of others in them is names, and reasons and replies written by administrators | Through what they are about | Through what causes them | Names |
| **Invitations to an organization** | Mail with the site's host and a link; no text of the inviter's. Joining needs the person's own act | Not needed | Not needed: ignoring it is enough | – |
| **Organizations** (name, logo) | Their members and invitees | Through the contact address | Leaving | The name |
| **Search** | Only spaces one can already read | The page | – | – |
| **Exports** | Only what the exporter can read | – | – | – |
| **MCP and API tokens** | Read and write in spaces the owner can use. They cannot add members, search people or publish | – | – | At publishing |
| **Drop area** (transfer station) | One's own devices only | Nothing to report | – | No |
| **Welcome pages, daily text** | Chosen by administrators, or from a source they set up | Feedback | – | No |
| **Feedback** | To administrators only | – | – | No |
| **Comments** | **Do not exist** | Section 6.4 | | |
| **Mentions** | **Do not exist.** Only the notification kind `mention` is reserved, and nothing makes it | Section 6.4 | | |

## 4. How close products treat this

Evidence, not a pattern to copy.

- **Google Drive** ([blocking](https://support.google.com/drive/answer/10613533)):
  a block stops sharing in both directions and cuts access to each other's
  files. A person cannot be blocked inside one's own work or school domain.
  The second point supports our rule for organizations. The first is wrong for
  us: a shared space is joint work, and cutting it off would take a person's
  own pages away.
- **GitHub** ([blocking](https://docs.github.com/en/communities/maintaining-your-safety-on-github/blocking-a-user-from-your-personal-account)):
  the blocked person is not told, existing content stays, and activity in
  shared places can still be seen. We do the same.
- **Notion** ([reporting](https://www.notion.com/help/report-inappropriate-content)):
  any visitor of a public page can report it from the page's menu, with a
  reason and a text. Its help page does not say what the reporter is told. We
  say it.

## 5. Reports

### 5.1 What, and by whom

| `kind` | Who may report it | Copy kept |
|---|---|---|
| `public_page` | Anyone. Signed-out visitors through the page's footer link and a captcha | The page exactly as it is served |
| `page` | A signed-in person who can read it now | Title and text as last saved, never a draft |
| `space` | A member | Name, icon, owners |
| `person` | A signed-in person who can see them (the rule of the avatar route) | Name, username, picture |

- An attachment, cover or older version is reported as its page. The text box
  says where to look.
- A person cannot report themselves (`400 invalid`).
- An administrator's view of a space, a view as a person, an API token and an
  MCP client cannot report.
- `category` is one of `spam`, `harassment`, `hate`, `sexual`, `child_safety`,
  `violence`, `privacy`, `copyright`, `other`. `other` needs a text.

### 5.2 Who handles it

| Reported | Handled by |
|---|---|
| A page, space or person inside an organization | That organization's administrators, unless the reporter chooses the site's |
| A page, space or person in the personal home | The site's administrators |
| A public page of any space | The site's administrators; those of its organization see it too |
| `child_safety`, wherever it is | The site's administrators, always: the operator has legal duties the organization cannot take over |

- **Space owners receive no reports.** The owner is often the author, and
  telling them would point at the reporter. Owners can already remove pages
  and members, and they are told when something is done to their space.
- **The reporter may choose the site** instead of the organization, as in
  feedback, because an organization's administrator can be the problem. The
  site then sees the copy the reporter chose to send and nothing else of the
  organization.
- **Nobody handles a report about themselves.** Such a report is left out of
  that administrator's list. When an organization has no other administrator,
  the report goes to the site. The only administrator of a site is the one
  exception: nobody else is there.
- **Public pages and organizations.** An organization can close a report on its
  public page only when the page is no longer served (`409 still_public`
  otherwise). It cannot dismiss a public report on the site's behalf.

### 5.3 The copy

The page may be changed or deleted right after the report, and the person who
handles it usually has no right to read the space. So the server keeps a copy
when the report is made. **Handling a report never opens the space.** This is
what keeps the rule that site administrators do not read personal spaces: a
personal space has no other members, so only its public pages can be reported,
and the copy is of what everyone could already see.

- **A public page: the stored rendering, not the source.** The Markdown source
  holds more than the public page shows, such as the titles and paths of
  private pages it links to. The copy is the HTML file being served.
- **A page of a shared space: its Markdown**, up to 1 MiB, shown as plain text.
  The dialog says that a copy is sent.
- **Images:** the first 10 raster images the page shows, 20 MiB together. Other
  files are listed by name and size.
- **Several versions.** Later reports of the same revision share one copy. A
  report of a changed page adds another, up to 5 for a report.
- **Files** are in `DATA/reports/`, mode 0600, under the server's own names.
  Past 2 GiB in all, new copies keep the text only and say so.
- **Reading a copy** is audited (`report_viewed`, once an hour for a person and
  a report). The HTML is served with `Content-Security-Policy: sandbox;
  default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'`, so it
  runs nothing and loads nothing from elsewhere. Images stay hidden until
  "Show images" is pressed.

An administrator who needs more than the copy uses the existing audited view of
a space, with its own permission and reason.

### 5.4 One report per target, against floods

Reports of the same target to the same handlers join **one open report**: each
adds an entry (who, category, text), and the list shows a count.

- One entry per signed-in person; sending again replaces their text. At most 50
  entries are stored; after that only the count goes up.
- **After "no action",** a signed-out report of the same revision in the same
  category is counted on the closed report and opens nothing. A new revision,
  another category, or a signed-in reporter opens a new one.
- **Signed in:** 20 reports in 24 hours per person.
- **Signed out:** a captcha every time (the built-in image captcha by default,
  which sends nothing to others), 5 an hour per address (an IPv6 /64 counts as
  one), and 100 an hour for the whole server. Past the last limit, visitors are
  shown the contact address. Signed-in reports are not affected.
- `moderation.publicReports` turns signed-out reporting off, which removes the
  link from the public pages.

### 5.5 What each side is told

| | When | What |
|---|---|---|
| **Reporter** | On sending | It was received, who will see it, and the target time |
| | On closing | Notification `report_closed`: action was taken, or none was. Never which action, or against whom |
| | Signed out | The same two messages by mail, if they gave an address; the mail holds no text of theirs |
| **Handlers** | A report opens | Notification `report_received` and mail, at most one an hour each, with a count. `child_safety` is sent at once |
| **Reported person** | A report arrives | Nothing |
| | Closed without action | Nothing |
| | Action | Notification `moderation_notice` and mail to a verified address: what was done, the category, the administrator's note, and where to object |

The reported person is never told who reported them, or how many did. Handlers
**do** see the name of a signed-in reporter, and the dialog says so. The audit
log would undo this, since other administrators read it: `report_received` is
written without the reporter's name or address.

### 5.6 What a handler can do

Closing a report takes a list of actions, empty for "no action", and a note.
Each action also needs the permission it needs today, so handling reports gives
nobody new power over spaces or accounts.

| Action | For | Needs also | Exists |
|---|---|---|---|
| `warn` | everything | – | New: sends the note only |
| `unpublish_page` | `public_page` | `tenant.spaces.manage` | New: one page, until lifted |
| `unpublish_space` | `public_page`, `space` | `tenant.spaces.manage` | Yes, the takedown |
| `disable_space` | `page`, `space`, `public_page` | `tenant.spaces.manage` | Yes |
| `suspend_member` | in an organization | `tenant.users.manage` | Yes |
| `clear_profile` | `person`, by the site | `tenant.users.manage` across the site | New: removes the picture, sets the name to the username |
| `disable_account` | by the site | the same, and re-verification | Yes |

- **An organization never acts on an account.** It suspends the membership.
- **Disabling an account does not take down its public pages** today; they are
  the space's. The dialog therefore offers "Take down this space's public
  pages" beside it and ticks it for a public page.
- **There is no "delete this page" for an administrator.** Removing a page from
  a shared space stays with its members; an administrator warns the owners,
  disables the space or takes it over, as today.
- Actions run first and are safe to repeat; then the report is closed. If one
  fails, the report stays open and says which.

`unpublish_page` is needed because today's takedown covers a whole space, and
one page should not take a handbook down. Like that takedown it is stored apart
from the page's row, so publishing the page again does not lift it.

### 5.7 How long it is kept

- Open reports stay until closed. Those past `moderation.respondHours` are
  marked overdue.
- Closed reports, entries and copies are deleted after `moderation.keepDays`
  (180 by default). The audit rows follow the audit log's own rules.
- **Hold**: a handler can hold a report, which stops its deletion until the hold
  is released. It is for cases where the law or an authority requires it.
- Purging a reporter's account removes their name, address and id from their
  entries; the report stays. Purging the reported person's account leaves the
  copy until its time is up, which the privacy policy should say.
- Deleting an organization deletes the reports it handled. Merging moves them.

## 6. Blocking a person

### 6.1 In the personal home

When A has blocked B:

| | |
|---|---|
| B searches for people | A is not found |
| B adds A to a space, singly or by batch | `404 user_not_found` / `not_found`: the same answer as for a name nobody has |
| A adds B | `409 blocked_person`: "Unblock this person first." |
| Spaces they already share | Nothing changes by itself. After blocking, A is shown these spaces, with "Leave", or "Remove from space" where A may do that |
| B's pages in a shared space | Stay visible: a shared space is one document set, and hiding parts would mislead |
| B's public pages | Stay visible: anyone can read them signed out |
| B is told | No. B can guess it from the answers above; no product avoids that |

The check is part of the statement that adds the member, so a block made at the
same moment is not missed. It covers only what B does as a person: a site
administrator acting through the administration is not stopped by it.

### 6.2 Inside an organization

The organization decides who works in its spaces, and a block must not let one
member lock out another. So in an organization B can still find A, add A to a
space and edit the same pages, and A is told when added. The dialog says so and
offers "Report" instead. A block made in an organization is kept and applies in
the personal home.

### 6.3 Limits

- At most 1,000 people. Blocks belong to the account and are not a setting.
- **Blocks are private.** They are not audited, and no administrator can list
  them. They are in the person's own account data export.
- A third person can still add both to one space. A can leave it.
- A new account is a new person. Reporting is the answer to that.

### 6.4 When comments and mentions are built

They must ship with these rules, since Google asks for blocking where people
can tag or mention one another:

- `comment` becomes a report `kind`; the copy is the comment and its page.
- A mention or reply from a blocked person makes no notification and no mail,
  in organizations too.
- Their comments are folded, with "Show", for the blocker only.
- In the personal home they cannot mention the blocker.

`store.Blocks(ctx, q, by, person)` is the one function all of this asks.

### 6.5 The people search

Today anyone who registers on an open server can list its accounts by typing two
letters, and can add any of them to a space. Blocking helps only after the first
unwanted contact. A new setting, `people.homeSearch`, limits the search in the
personal home. Organizations keep today's search.

- `all`: everyone, as today.
- `known`: people one already shares a space with, and anyone whose **whole**
  username or verified address is typed. Proposed as the default (owner
  question 3).

## 7. Filtering

### 7.1 What is checked, and when

| Text | Checked when | On a match |
|---|---|---|
| A page's title, text, listed fields and slug | It is made public | `422 content_refused`; the page stays private |
| A page that is already public | A new version is rendered, after a save or a push | The save succeeds. The new version is **not served** (`404`), and the owners get `publishing_withheld` |
| A space's public title and slug | They are saved | `422` |
| A person's name and username | They choose or change it | `422` |
| An organization's name and slug; a shared space's name | They are made or changed | `422` |

**Never checked:** private notes, personal spaces, pages of shared spaces,
drafts, attachments, the drop area, feedback and reports. Saving a page never
waits for the filter or fails because of it.

A withheld page answers `404` rather than showing its previous version. The new
version may have removed something private, and the server already treats a page
that became too large in this way.

Names from single sign-on, SCIM or an administrator are not refused, since that
would lock a person out. An unchanged name is not checked again.

### 7.2 The word list

- The server carries **a short list of its own** in English and Chinese
  (`internal/moderation/words/`): slurs, sexual abuse of children, and explicit
  sexual solicitation, and only words with no innocent use. About 100 to 300
  entries a language, each reviewed by a person who reads that language.
- **We do not ship a large public list.** The best known one
  ([LDNOOBW](https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words),
  CC BY 4.0) was made to keep words out of search suggestions, and calls its
  own entries subjective. Used to refuse text it would block medical, legal
  and literary pages.
- Administrators add words in `moderation.words`: `refuse`, `flag` (publish, and
  open a report for a person to look at) and `allow` (never match). An
  organization's words add to the site's. Its `allow` lifts a built-in word but
  not one that the site's administrators added.
- **Matching:** Unicode NFKC, lower case, zero-width characters removed. Latin
  entries match whole words, so "Scunthorpe" and "Essex" pass; Chinese entries
  match anywhere, in both scripts. Altered spellings are not chased.

### 7.3 False positives

- The person is shown the words that matched and where. It is their own text.
- They can change it, or write to the contact address. An administrator adds
  the word to `allow`, and the person publishes again.
- `flag` is for words whose meaning depends on the context.
- Changing the list does not check existing public pages again, so a new word
  never takes a site down by surprise.

### 7.4 Services and pictures

No service is used, and none is built in this step.

- **Text services** would send a person's writing to a third party. Google's
  Perspective API [ends on December 31, 2026](https://perspectiveapi.com/).
  OpenAI's [moderation endpoint](https://developers.openai.com/api/docs/guides/moderation)
  is free and takes text and images, but does not say which languages it
  supports.
- **Pictures are not checked before publishing.** Reports cover them. This is
  the weakest point against Apple's text and is stated so that nobody is
  surprised (owner question 2).
- If a service is added, it will be a site setting, off by default, for public
  pages only, named in the privacy policy, and called by the background
  rendering and never by a save.

### 7.5 What it costs

One pass over text already in memory, no query. The budget is 5 ms for 1 MiB of
text, measured by a benchmark in slice 5. A page is checked only when its public
rendering is made again. 50,000 private pages cost nothing.

## 8. Terms, rules and contact

| | Exists | Missing |
|---|---|---|
| Links to terms and privacy policy | `legal.termsUrl`, `legal.privacyUrl` | – |
| Agreeing at sign-up | Yes, once a link is set, also with a mailed code | – |
| Agreeing for people who come by invitation, single sign-on or an administrator | Only when `legal.version` is set: then every request answers `403 terms_required` until they agree | The console does not say this. It will warn when a link is set without a version |
| Terms that define and forbid objectionable content | The text is the operator's | **Content rules** in the app, at `/rules`, for terms to refer to |
| Published contact details | Nothing | **`legal.contact`**: an e-mail address or `https` page |

- **`legal.contact`** is shown under the sign-in form, in the account menu's
  help entry, on `/rules`, on the report page and in every `moderation_notice`.
  While it is empty and registration is open or a space is public, the status
  page warns.
- **For the official server** before review: set the two links, a version and the
  contact; have the terms include the rules below; give both stores a support
  address and a demo account with a shared space and a public page.

The content rules, the same on every server:

> **Content rules.** Do not publish or share: sexual content involving minors;
> pornography; threats, harassment or bullying; hatred against people for who
> they are; praise of or instructions for violence or self-harm; other people's
> private information; spam, fraud or malware; content you have no right to
> use; anything else that is against the law. Content that breaks these rules
> can be taken down, and accounts that break them can be disabled. Report a
> problem with "Report" on the page or the person.

> **内容规则。**请勿发布或共享：涉及未成年人的性内容；色情内容；威胁、骚扰或欺凌；
> 因身份而针对他人的仇恨内容；宣扬暴力或自我伤害，或提供其方法；他人的隐私信息；
> 垃圾信息、欺诈或恶意软件；你无权使用的内容；其他违反法律的内容。
> 违反规则的内容可能被下线，违反规则的账号可能被停用。
> 如发现问题，请使用页面或用户处的「举报」。

## 9. Contract

Accounts mode only; single-user mode answers `404` on all of it. A token gets
`403 token_scope`, a view as a person `403 view_as_read_only`. The wire keeps
`organisation` where feedback already does.

### 9.1 Routes

| Route | Access | |
|---|---|---|
| `POST /api/reports` | signed in | `{"to"?, "target": {"kind", "space"?, "page"?, "user"?}, "category", "text"?}` → `201 {"id", "to", "respondHours"}` |
| `POST /api/public/reports` | public, captcha `report` | `{"page": "/p/handbook/intro", "category", "text"?, "email"?, "lang"?, "captcha"}` → `202 {"received": true, "respondHours"}` |
| `GET /api/account/blocks` | signed in | `{"blocks": [{"user": {"id", "username", "name"}, "created"}]}` |
| `PUT /api/account/blocks/{user}` | signed in | `200 {"block", "shared": [{"id", "name", "canLeave", "canRemove"}]}`; again is `200` |
| `DELETE /api/account/blocks/{user}` | signed in | `204` |
| `GET /api/admin/reports?state=&from=members\|public&category=&cursor=` | either reports key | `{"items": [Report], "next"}`, newest first, 50 a page |
| `GET /api/admin/reports/{id}` | the same | The report with `entries`, `copies`, `earlier` |
| `GET /api/admin/reports/{id}/copies/{n}` and `…/copies/{n}/files/{m}` | the same | The copy; an image |
| `PATCH /api/admin/reports/{id}` | the same | `{"held": bool}` |
| `POST /api/admin/reports/{id}/close` | the same, and each action's own | `{"actions": ["unpublish_page"], "note": "…"}` → the report |
| `POST`, `DELETE /api/admin/spaces/{space}/pages/{id}/takedown` | `tenant.spaces.manage` | `{"reason"}`; `204`. As the space's takedown, for one page |

```json
{"id": "019a…", "kind": "public_page", "state": "open", "category": "spam", "count": 4,
 "title": "Intro", "url": "/p/handbook/intro", "space": {"id": "6FAVM4ZE32", "name": ""},
 "person": {"id": "01JD…", "username": "tang", "name": "Tang"}, "organization": null,
 "created": "…", "last": "…", "due": "…", "held": false, "outcome": null}
```

- `space.name` is empty for a public page: the space's private name is not
  public. `person` is who last changed the page according to its history, the
  first owner of a space, or the person reported.
- `text` has at most 2,000 characters, `note` 1,000. `note` is required with any
  action. The person reads it.
- `earlier` counts earlier reports about the same person, by outcome.
- `email` is shown to the site's administrators only.
- Changed answers: `GET /api/auth/providers` and `GET /api/settings` gain
  `contact`; `GET …/publishing` gains `withheld: [{"id", "title", "words"}]`,
  and its pages `takenDown: {"at", "reason"} | null`.

### 9.2 Errors

| Code | Status | When |
|---|---|---|
| `invalid` | 400 | Unknown kind or category; `other` without a text; oneself; an action that does not fit the kind |
| `not_found` | 404 | A target the caller cannot see, or a page that is not public. The same answer for all |
| `captcha_failed` | 400 | As elsewhere |
| `rate_limited` | 429 | Section 5.4, with `Retry-After` |
| `content_refused` | 422 | `{"field", "words"}`, at most 5 words |
| `page_taken_down` | 409 | Publishing a page that was taken down; `{"reason"}` |
| `blocked_person` | 409 | Adding someone the caller has blocked |
| `blocks_full` | 409 | `{"limit": 1000}` |
| `still_public` | 409 | An organization closing a report while its page is served |
| `conflict` | 409 | The report is closed already |

### 9.3 Settings

| Key | Kind | Layers | Default | Rule below |
|---|---|---|---|---|
| `moderation.filter` | choice `off` < `flag` < `refuse` | S, T | `refuse` | `tighten` |
| `moderation.words` | document `{"refuse", "flag", "allow"}`, 1,000 entries each | S, T | empty | `allow` |
| `moderation.publicReports` | boolean | S, T | on | `allow` |
| `moderation.respondHours` | limit, 1 to 720 | S, T | 24 | `allow` |
| `moderation.keepDays` | limit, 30 to 3,650 | S, T | 180 | `allow` |
| `legal.contact` | text: an address or an `https` page | S, T | empty | `allow` |
| `people.homeSearch` | choice `all` < `known` | S! (the personal home is the site's own) | `known` | – |

- With `flag`, a match of the built-in list publishes and opens a report. Such a
  report has one entry without a person, in the category `other`, and names the
  words.
- Names of people follow the site's values, since accounts are not an
  organization's. Spaces and public pages follow those of their organization.
- There is no switch for reporting itself. An organization cannot turn it off:
  the stores ask for it in closed communities too.
- There is no space layer: a space's owner must not be able to loosen the check
  on their own public pages, and nothing calls for a stricter one.
- `captcha.contexts` gains `report`, `always` by default, site only.

### 9.4 Permissions, audit and notifications

- **Keys:** `site.reports.manage` and `tenant.reports.manage`: "Read the reports
  sent to … and close them". Built-in administrators hold them. An organization
  can give its key through a custom role.
- **Audit:** `report_received` (no actor, no address: id, kind, category,
  handlers, signed out or not), `report_viewed` and `report_closed` (actions,
  note), `report_held`, `page_taken_down`, `page_takedown_lifted`,
  `profile_cleared`. Actions that exist keep their own rows too. `report_closed`
  and `profile_cleared` are sensitive.
- **Notifications:**

| Kind | To | Payload |
|---|---|---|
| `report_received` | up to 50 handlers | `{"to", "count"}` |
| `report_closed` | the reporter | `{"kind", "title", "action": bool}` |
| `moderation_notice` | the person, or the space's owners | `{"actions", "kind", "title", "category", "note", "contact"}` |
| `publishing_withheld` | the space's owners | `{"space", "page", "title", "words"}` |

  `unpublish_space` keeps its existing `publishing_taken_down` in place of
  `moderation_notice`.
- **Mail:** `report_received`, `report_update` (to a signed-out reporter:
  received, closed), `moderation_notice`. Fixed texts through the outbox, within
  the limits per address that exist.

## 10. Tables

Edited into `internal/store/schema.sql` in place. Nothing has launched, so there
is no migration.

```sql
-- One report: a target and everyone who reported it to the same handlers.
-- space_id, page_id and person have no foreign key: a report outlives them.
CREATE TABLE reports (
  id            TEXT COLLATE "C" PRIMARY KEY,            -- sorts by time, as feedback's
  to_kind       TEXT COLLATE "C" NOT NULL CHECK (to_kind IN ('organisation', 'site')),
  tenant_id     TEXT COLLATE "C" NOT NULL REFERENCES tenants(id), -- the handlers' (default tenant: the site)
  source_tenant TEXT COLLATE "C" NOT NULL DEFAULT '',    -- the organisation of a reported public page
  kind          TEXT COLLATE "C" NOT NULL CHECK (kind IN ('public_page', 'page', 'space', 'person')),
  space_id      TEXT COLLATE "C" NOT NULL DEFAULT '',
  page_id       TEXT COLLATE "C" NOT NULL DEFAULT '',
  person        TEXT COLLATE "C" NOT NULL DEFAULT '',
  target_key    TEXT COLLATE "C" NOT NULL,               -- handlers, kind and ids in one string
  title         TEXT COLLATE "C" NOT NULL DEFAULT '',
  category      TEXT COLLATE "C" NOT NULL,               -- the first entry's; child_safety wins
  entries       BIGINT NOT NULL DEFAULT 1,
  last_at       BIGINT NOT NULL,
  due_at        BIGINT NOT NULL,
  state         TEXT COLLATE "C" NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'closed')),
  actions       TEXT COLLATE "C" NOT NULL DEFAULT '',
  note          TEXT COLLATE "C" NOT NULL DEFAULT '',
  closed_by     TEXT COLLATE "C" NOT NULL DEFAULT '',
  closed_at     BIGINT NOT NULL DEFAULT 0,
  held          BIGINT NOT NULL DEFAULT 0,
  expires       BIGINT NOT NULL DEFAULT 0,               -- 0 while open or held
  created       BIGINT NOT NULL
);
CREATE UNIQUE INDEX reports_open ON reports(target_key) WHERE state = 'open';
CREATE INDEX reports_target ON reports(target_key, id DESC);
CREATE INDEX reports_list ON reports(to_kind, tenant_id, state, id DESC);
CREATE INDEX reports_source ON reports(source_tenant, state, id DESC) WHERE source_tenant <> '';
CREATE INDEX reports_person ON reports(person, id) WHERE person <> '';
CREATE INDEX reports_expires ON reports(expires) WHERE expires > 0;

-- What one reporter said. user_id and email are '' for a signed-out one who left no address.
CREATE TABLE report_entries (
  id        TEXT COLLATE "C" PRIMARY KEY,
  report_id TEXT COLLATE "C" NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  user_id   TEXT COLLATE "C" NOT NULL DEFAULT '',
  email     TEXT COLLATE "C" NOT NULL DEFAULT '',
  lang      TEXT COLLATE "C" NOT NULL DEFAULT '',
  category  TEXT COLLATE "C" NOT NULL,
  body      TEXT COLLATE "C" NOT NULL DEFAULT '',
  created   BIGINT NOT NULL
);
CREATE INDEX report_entries_report ON report_entries(report_id, id);
CREATE INDEX report_entries_user ON report_entries(user_id, id) WHERE user_id <> '';

-- What was reported, as it was: format html (a public page), markdown (a page) or facts (JSON).
CREATE TABLE report_copies (
  report_id TEXT COLLATE "C" NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  n         BIGINT NOT NULL,
  rev       TEXT COLLATE "C" NOT NULL DEFAULT '',
  format    TEXT COLLATE "C" NOT NULL CHECK (format IN ('html', 'markdown', 'facts')),
  body      TEXT COLLATE "C" NOT NULL,
  files     TEXT COLLATE "C" NOT NULL DEFAULT '[]',      -- [{name, type, bytes, file}]; file '' when not kept
  created   BIGINT NOT NULL,
  PRIMARY KEY (report_id, n)
);

CREATE TABLE person_blocks (
  user_id TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created BIGINT NOT NULL,
  PRIMARY KEY (user_id, blocked),
  CHECK (user_id <> blocked)
);
CREATE INDEX person_blocks_blocked ON person_blocks(blocked);
```

`publish_takedowns` gains `page_id` (`''` for the whole space), and its key
becomes `(space_id, page_id)`. Its existing readers add `page_id = ''`.
`PublicPages`, `PublicPageBySlug`, `PublicSlugOf` and `AnyPublicPage` leave out
pages with a takedown, so the page, its attachments and its GitHub Pages copy go
together.

**Cost.** Making a report is one insert or update by a unique index, and one
file read for the copy. The list is one range of one index. A block is one
primary-key lookup when a member is added, and one for each row a people search
returns. No other request does anything new. The daily cleanup reads
`reports_expires`. Files are written before the row, and files no row names are
swept, as feedback does.

`PurgeUserData` deletes a person's blocks in both directions explicitly, because
a purge keeps the `users` row.

## 11. Screens

Controls are at least 44 px on touch; nothing scrolls sideways at 375 px; dialogs
are bottom sheets on phones, as the feedback dialog is.

| Screen | 375 | 768 | Desktop |
|---|---|---|---|
| **Report dialog.** From the page's "…" menu, a member's row menu, the space's menu, and the notification `invite` | Sheet; categories as full-width rows; button fixed at the bottom | Dialog, 512 px | Dialog, 512 px |
| **`/report?page=…`** for signed-out visitors, on the app's host | One column, 16 px margins | Centered, 480 px | Centered, 480 px |
| **Block dialog** and the list of shared spaces after it | Sheet; a space per row, its button below the name | Dialog | Dialog |
| **Settings → Blocked people** | Rows with "Unblock" | The same | The same |
| **Administration → Reports**, after Feedback | List, then the report as its own page; the close button fixed at the bottom | List, then page | List left, report right |
| **Publishing panel** | "Not shown" group with the reason | The same | The same |
| **`/rules`** | Reading column | The same | The same |

The public footer reads "Made with PetalBook · Report this page"
(「使用 PetalBook 制作 · 举报此页面」 on a Chinese page). It is a plain link: public
pages allow no forms or scripts, and their own host serves nothing else. Pages
on GitHub Pages do not have it, since GitHub hosts those.

Copy (new terms for `copy.md`: report 举报, block 屏蔽, content rules 内容规则):

| | en-US | zh-CN |
|---|---|---|
| Menu | Report… | 举报… |
| Title | Report this page / space / person | 举报此页面 / 空间 / 用户 |
| Question | What is the problem? | 存在什么问题？ |
| `spam` | Spam, fraud or malware | 垃圾信息、欺诈或恶意软件 |
| `harassment` | Harassment, bullying or threats | 骚扰、欺凌或威胁 |
| `hate` | Hatred against a group of people | 针对特定群体的仇恨内容 |
| `sexual` | Sexual content | 色情内容 |
| `child_safety` | Sexual content involving minors | 涉及未成年人的性内容 |
| `violence` | Violence or self-harm | 暴力或自我伤害 |
| `privacy` | Private information or impersonation | 泄露隐私或冒充他人 |
| `copyright` | Used without permission | 未经许可使用 |
| `other` | Something else, or against the law | 其他问题或违法内容 |
| Details | Details (optional) | 详细说明（可选） |
| Sent to | Goes to: administrators of {org} / this site's administrators | 发送给：{org}的管理员 / 本站点的管理员 |
| Privacy | A copy of this page is sent with the report. The administrators see your name. The person you report does not. | 举报会附上此页面的副本。管理员可以看到你的姓名，被举报的人看不到。 |
| Child safety | Reports of this kind go to the site's administrators. | 此类举报会发送给站点管理员。 |
| Send | Send report | 提交举报 |
| Sent | Report received. The administrators aim to review it within {n} hours. | 已收到举报。管理员会尽量在 {n} 小时内处理。 |
| Visitor's e-mail | Email (optional). Used only to tell you the result. | 邮箱（可选）。仅用于告知处理结果。 |
| Too many | Too many reports right now. Write to {contact}. | 当前举报过多，请联系 {contact}。 |
| Closed, action | Your report of "{title}" was reviewed. Action was taken. | 你对「{title}」的举报已处理，并已采取措施。 |
| Closed, none | Your report of "{title}" was reviewed. No breach of the content rules was found. | 你对「{title}」的举报已处理，未发现违反内容规则的情况。 |
| Block | Block {name}? | 屏蔽 {name}？ |
| Block, home | {name} will not be able to find you or add you to spaces. {name} is not told. | {name} 将无法找到你，也无法将你加入空间。对方不会收到通知。 |
| Block, organization | In {org}, {name} can still add you to spaces and edit the same pages. To raise a problem there, report it. | 在{org}中，{name} 仍可将你加入空间，并编辑相同的页面。如需反映问题，请使用举报。 |
| Shared spaces | You still share these spaces with {name}: | 你与 {name} 仍共同使用以下空间： |
| Unblock | Unblock | 取消屏蔽 |
| Refused | This text cannot be made public. It contains: {words}. Change it and try again, or write to {contact} if this is a mistake. | 此内容无法公开，其中包含：{words}。请修改后重试；如认为判断有误，请联系 {contact}。 |
| Name refused | This name cannot be used. Choose another one. | 此名称无法使用，请更换。 |
| Withheld | "{title}" is not shown publicly. The latest version contains: {words}. | 「{title}」当前未公开显示。最新版本包含：{words}。 |
| Taken down | An administrator took this page down: {reason} | 管理员已将此页面下线：{reason} |
| Notice | An administrator took action on "{title}": {action}. Reason: {category}. {note} To object, write to {contact}. | 管理员对「{title}」采取了措施：{action}。原因：{category}。{note} 如有异议，请联系 {contact}。 |
| Administration | Reports; Open; Closed; Overdue; From members; Public pages; Hold | 举报；待处理；已关闭；已超时；来自成员；公开页面；保留 |
| Copy | Copy made {time}. The page may have changed since. | 副本保存于 {time}，此后页面可能已更改。 |
| Close | Close report… / No action | 关闭举报… / 不采取措施 |
| Note | Note to the person. They will read it. The reporter is not named. | 给对方的说明。对方会看到此内容，但不会看到举报人。 |

When no contact is set, the clause with `{contact}` is left out.

## 12. Threats

| Threat | Answer |
|---|---|
| A crowd reports a page to have it removed | Nothing is removed automatically, whatever the count. One target is one report |
| A signed-out flood | Captcha, limits per address and for the server, one mail an hour for a handler |
| Filling the disk with copies | One copy a revision, 5 a report, a cap of 2 GiB |
| Reading what one may not, through a report | The target must be readable by the reporter at that moment; every other case is the same `404` |
| A site administrator reading private notes through reports | The copy is what the reporter could read. Handling opens nothing. A public copy is the public rendering, without private links |
| Script or tracking in a copy | Sandboxed, no scripts, nothing loaded from outside; Markdown is shown as plain text |
| Finding out who reported | Not in the notice, the audit log or the count shown to the person. An administrator can still tell them; the dialog says administrators see the name |
| An organization hides a report on its public page | It cannot close it while the page is served |
| An administrator judges their own case | Left out of their list |
| Publishing again after a takedown | Refused: the takedown is stored apart. A copy as a new page is possible; the answer is the takedown of the space |
| Using `/api/public/reports` to mail strangers | Fixed text without the sender's words, and the existing limits per address |
| Finding out whether one is blocked | Possible by inference in the personal home. Accepted |
| A block used against an organization | Has no effect there |
| Avoiding the word list by altered spelling | Accepted: reports cover it |
| Illegal pictures kept as copies | Hidden until asked for, reading audited. The operator needs a written procedure for reporting to the authorities; that is a legal task, not a feature |

## 13. Tests

Each starts as a failing test. Store tests run on SQLite and PostgreSQL.

- **Access:** each kind, by a member, a non-member, someone of another
  organization, signed out, a token, a view as a person. Everything unreadable
  is the same `404`. The new routes join the route access and isolation tests.
- **Copy:** the page is changed, unpublished and deleted, and its space purged;
  the copy stays. The copy of a public page of a personal space holds no title
  or path of a private page it links to. Handling never calls `Acquire`.
- **Joining:** 100 reports at once of one target make one open report with the
  right count and one notification a handler. A signed-out repeat after "no
  action" opens nothing.
- **Handlers:** an organization never sees another's reports or the site's; a
  report about its only administrator goes to the site; `child_safety` goes to
  the site; `still_public`.
- **Silence:** no notification, mail or audit row names the reporter.
- **Actions:** each without its own permission is refused, and the report stays
  open; `disable_account` asks for re-verification; two administrators closing
  at once close it once.
- **Takedown of a page:** page, attachments, redirects, sitemap, list and
  GitHub Pages copy are gone; unpublishing and publishing again does not bring
  them back; other pages stay.
- **Blocks:** single and batch adding, dry runs, the search; a block made during
  an add; no effect in an organization or through the administration; purging
  either person; the account export.
- **Filter:** a table of texts that must pass (medical, legal and place names,
  both languages) as long as the list of those that must not; full-width and
  zero-width forms; a save of a public page succeeds while its version is
  withheld; a push from a remote is checked; private and shared pages are never
  passed to it.
- **Keeping:** expiry, hold, orphan files, deletion and merge of organizations.
- **Web:** both languages complete; each screen at 375, 768 and 1280 without
  sideways scrolling; keyboard and screen reader through the report dialog; the
  report page signed out, with Firefox and WebKit.

## 14. Slices

After #205 and #330 are merged. Each is one change in Core (contract, web, mock)
and one in the server, and can be shipped alone. The order puts what the stores
check first.

1. **Contact and rules.** `legal.contact`, `/rules`, the two console warnings.
   Core: `docs/api.md`, `docs/design/copy*.md`, `web/src/pages/RulesPage.tsx`,
   `web/src/components/auth/AuthLayout.tsx`, `web/src/App.tsx`,
   `web/src/i18n/moderation*`. Server: `internal/settings/registry.go`,
   `internal/api/settings.go`, `internal/api/signin.go`.
2. **Reports by signed-in people, and the administration.** Tables, copies,
   closing with the actions that exist, `clear_profile`, notifications, mail,
   cleanup. A public page can be reported here by signed-in people; until slice 4
   it is taken down with its space. Core: `client/userstate/notifications.go`,
   `web/src/components/moderation/`, `web/src/components/admin/ReportsPanel.tsx`,
   `adminNav.tsx`, `PageMenu.tsx`, `MembersPanel.tsx`, `web/src/i18n/notify/`.
   Server: `internal/store/reports.go`, `internal/moderation/`,
   `internal/api/reports.go`, `internal/spaces/reports.go` (cleanup),
   `internal/authz/keys.go`, `internal/auditlog/kinds.go`,
   `internal/notify/notify.go`, `internal/mail/templates.go`,
   `internal/store/userdelete.go`, `tenants.go`, `tenantmove.go`.
3. **Blocking and the people search.** Core:
   `web/src/components/settings/BlockedPanel.tsx`, `sections.ts`,
   `AddPeopleDialog.tsx`. Server: `internal/store/blocks.go`, `people.go`,
   `spaces.go` (`AddMember`), `internal/spaces/members.go`, `batch.go`,
   `accountexport.go`, `internal/api/blocks.go`.
4. **Public pages: reports by visitors, takedown of one page.** Core:
   `engine/publish/theme.go` (footer), `web/src/pages/ReportPage.tsx`,
   `PublishingPanel.tsx`. Server: `internal/api/publicreports.go`,
   `internal/store/publish.go`, `internal/pubsite/` (the footer's address joins
   the rendering fingerprint, so pages are rendered again once),
   `internal/settings/captcha.go`, `registry.go`.
5. **The filter.** Core: `PublishingPanel.tsx`, `ProfileDialogs.tsx`, the
   settings page. Server: `internal/moderation/filter.go`, `words/`,
   `internal/pubsite/render.go`, `manage.go`, `pages.go`, `internal/auth/`
   (names), the space handlers of `internal/api`.

Slices 1 to 5 are all needed before an app with public or shared content is sent
for review. Slices 3 and 4 do not depend on each other.

**Not in this step:** comments and mentions, checking pictures, outside services,
appeals inside the app (the contact address serves), automatic action by count,
statistics, and reports of organizations.

## 15. Questions for the owner

1. **Who answers reports on the official server, and how fast?** The number is
   shown to everyone who reports. *Recommended: 24 hours, every day, with both
   developers as site administrators receiving the mail, and one shared contact
   address.* A target that cannot be kept at weekends should be 72 hours; a
   missed promise is worse with a reviewer than a longer one.
2. **Is a word list enough as the filter, with pictures covered by reports
   only?** *Recommended: yes for the first review; nothing leaves the server
   and the text of both stores allows it as we read it.* The alternative is to
   send public pages of the official server, text and pictures, to an outside
   moderation service. It covers pictures, costs a third party in the privacy
   policy, and can be added later without changing this design.
3. **May people of the personal home still find everyone by two letters?**
   *Recommended: no. `people.homeSearch` is `known` by default: people one
   already shares a space with, or a whole username or address. Organizations
   stay as they are.* A family or club server that uses the personal home as its
   directory sets it to `all`.
