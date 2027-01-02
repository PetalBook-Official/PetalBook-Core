# Reports, blocking and content filtering

English | [简体中文](moderation.zh-CN.md)

Decided by the owner on 2026-12-21: people can report content, block a person,
and content is checked before it is made public. Both app stores ask for these.
They are built after to-dos (Core #205, Server #330). This is the design. When a
slice is built, its contract moves into `docs/api.md` and that file is then the
authority. The contract of slices 1 and 2 is there ("Reports and content rules"),
and that of slice 3 ("Blocking, and invitations to a space"); sections 16 to 19
list what changed on the way.

Paths under `internal/` and `cmd/` are the server's repository; `web/`,
`engine/`, `client/` and `docs/` are this one.

## 1. Summary

- **Reports.** Anyone who can read something another person made can report it:
  a public page or who publishes it, a page in a shared space, a shared space
  itself, a person. A report keeps a copy of what the reporter saw. An
  organization's administrators handle what happens inside it; the site's
  administrators alone handle public pages, the personal home and whatever is
  sent to them. Space owners do not receive reports.
- **Blocking.** In the personal home, where strangers meet, a blocked person
  cannot find the blocker or invite them to a space. Inside an organization a
  block silences notifications and does not change who works with whom.
- **First contact.** In the personal home, being added to a space becomes an
  invitation that the person accepts (section 6.5).
- **Filtering.** Text is checked only when it becomes public or becomes a name
  others see. Private notes and pages of shared spaces are never checked. The
  check is a short word list on this server; nothing is sent elsewhere.
- **Terms and contact.** Agreeing to terms exists already. A contact address
  and the content rules do not, and are added.

Two facts found in the code shape the design: **there are no comments and no
mentions today**, and **a stranger can add any person of the personal home to
a space, at once and without asking**. The personal home is the default tenant:
the people who are in no organization, and the site's administrators.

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
  target of our own from a setting, 72 hours by default (section 15, 1).
- **What counts as posting.** Neither text says whether a private note or a
  document shared with chosen people must be filtered. We read "posted" as
  *made public or shown to people who did not choose it*. The invitation of
  section 6.5 is what makes this true of shared spaces: without it a stranger's
  pages reach people who chose nothing. A reviewer may still read it more
  widely (section 15, 2).
- **What blocking must do.** Apple writes "the ability to block abusive users
  from the service", which can also mean that the operator removes them. We do
  both: `disable_account`, and a block between two people.
- **Blocking on public pages: not met.** Google asks apps that give access to
  public content to let people report content and people, and block people. A
  reader can report a public page and its publisher, but cannot block the
  publisher from there. Public pages do not name who publishes them, and a
  block made there would reveal it: the blocker could try names until one is
  refused as blocked. It would also hide nothing, since anyone can read the
  page signed out and the app lists no public pages of others. People can be
  blocked everywhere the app names them (section 15, 2).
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
| **Public pages** (`internal/pubsite`, `engine/publish`): `/p/{space}/{page}` | Title, body, cover, listed fields and attachments, to anyone. Off by default | The page or its publisher | No (section 2) | Yes |
| **GitHub Pages** | The same pages, pushed to a repository of the owner's | To GitHub. A takedown here also removes what we pushed | No | Yes, the same check |
| **Shared spaces** | Pages, files, history and editors' names, to the members. Members come from the space's own organization, or the personal home | Yes, by a member | Section 6 | No |
| **Being added to a space** (`POST …/members`, `…/members/batch`) | Takes effect at once. The person gets the notification `invite` with the space's name and the adder's name | The space or the person | Yes, in the personal home; elsewhere the notification | The space's name |
| **A group added to a space** (`POST …/groups`) | Everyone in the group, at once. Groups of the personal home are made by the site's administrators | The space | No (section 6.3) | – |
| **People search** (`GET /api/people`, and `GET /api/spaces/{space}/people` in the dialog for members) | Id, username and name of everyone in one's organization. In the personal home, of **everyone** in it, from two characters | The person | Yes, in the personal home | Names |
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
| `public_page` | Anyone who opens `/report` from the page's footer; signed-out visitors with a captcha | The page exactly as it is served |
| `publisher` | A signed-in person, from the same place | The site's public title and address, and the space's owners. The reporter is shown no name the page does not show |
| `page` | A signed-in person who can read it now | Title and text as last saved, never a draft |
| `space` | A member | Name, icon, owners |
| `person` | A signed-in person who has their id. Ids cannot be guessed, and the app gives one only beside a name: member lists, search, an invitation | Name, username, picture |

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
| A page, space or person in the personal home, or a person of another organization | The site's administrators |
| A public page or its publisher, whatever the space | The site's administrators only |
| `child_safety`, wherever it is | The site's administrators, always: the operator has legal duties the organization cannot take over |

- **Space owners receive no reports.** The owner is often the author, and
  telling them would point at the reporter. Owners can already remove pages
  and members, and they are told when something is done to their space.
- **The reporter may choose the site** instead of the organization, as in
  feedback, because an organization's administrator can be the problem. The
  site then sees the copy the reporter chose to send and nothing else of the
  organization.
- **Nobody handles their own case.** A report is hidden from the person it is
  about and from every owner of the reported space: list, detail, copy, closing
  and notification. This is asked when they read, so a later change of owner
  counts. When an organization has nobody left who can handle a report, it goes
  to the site, at once or at the next daily cleanup. The only administrator of
  a site is the one exception: nobody else is there. An administrator who is a
  plain member of the space can still handle it; leaving them out would leave
  small organizations with nobody, and the reporter can choose the site.
- **Public pages are the site's.** The organization is not shown these reports,
  so its administrators neither learn who reported nor can bury the report by
  taking the page down, closing it and publishing again. It learns of an action
  from the notice to the owners and from its audit log, where takedowns are
  already recorded. Its members can report the same page to it as a `page`.
- **What the site does, only the site undoes.** A takedown or a disabled space
  records whether the site or the organization did it. Today an organization's
  administrator could lift either; for one the site made, they get
  `409 site_decision`. An action by someone who holds the key across the site
  counts as the site's. An organization's takedown or disabling never replaces
  the site's.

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
- **Images:** the first 10 raster images the page shows, 20 MiB together, shown
  as a gallery beside the copy. Other files, and images past the limit, are
  listed by name and size as not kept; images on other sites by their address,
  as plain text.
- **Who wrote it.** The name of the last editor is kept as text, marked "from
  the page's history, not verified". Git history holds a name and no account,
  anyone who pushes from a remote can set it, and the last editor may only have
  fixed a typo. So a page report accuses nobody.
- **Several versions.** Reports of the same revision share one copy. A report
  of a changed page adds another. Signed-in and signed-out reports each have
  room for 3: the first stays, and when full the newest replaces the one before
  it. Neither side can crowd out the other's evidence.
- **Cleaning.** Invalid UTF-8 and NUL are replaced before storing, since
  PostgreSQL refuses them and a page from a remote may hold them.
- **Files** are in `DATA/reports/`, mode 0600, under the server's own names.
  Past 2 GiB in all, new copies keep the text only and say so.
- **Reading a copy** is audited (`report_viewed`, once an hour for a person and
  a report). The HTML is served with `Content-Security-Policy: sandbox;
  default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'`, so it
  runs nothing and loads nothing, images included. The gallery stays hidden
  until "Show images" is pressed.

An administrator who needs more than the copy uses the existing audited view of
a space, with its own permission and reason.

### 5.4 One report per target, against floods

Reports of the same target to the same handlers join **one open report**: each
adds an entry (who, category, text), and the list shows a count.

- One entry per signed-in person, always stored; sending again replaces their
  text. The texts of the first 50 are kept. Signed-out reports have their own
  room, 20 entries; after that only the count goes up.
- **After "no action",** a report of the same revision in the same category is
  counted on the closed report and opens nothing if it is signed out or from
  someone who reported it before; they are told it was reviewed. A new
  revision, another category or another signed-in person opens a new one.
- **Signed in:** 20 reports in 24 hours per person.
- **Signed out:** a captcha every time (the built-in image captcha by default,
  which sends nothing to others), 5 an hour per address (an IPv6 /64 counts as
  one), and 100 an hour for the whole server that open a new report. Joining an
  open one does not count there. Past the last limit, visitors are shown the
  contact address. Signed-in reports are not affected.
- Signed-out reporting works only while `legal.contact` is set, so that a
  visitor always has another way. `moderation.publicReports` turns it off;
  `/report` then offers the contact address and signing in.

### 5.5 What each side is told

| | When | What |
|---|---|---|
| **Reporter** | On sending | It was received, who will see it, and the target time |
| | On closing | Notification `report_closed`: action was taken, or none was. Never which action, or against whom |
| | Signed out | That it was received, on the page. No address is asked for and no mail is sent; who wants an answer signs in or writes to the contact address |
| **Handlers** | A report opens | Notification `report_received` and mail, at most one an hour each, with a count. `child_safety` is sent at once |
| **Reported person** | A report arrives | Nothing |
| | Closed without action | Nothing |
| | Action | Notification `moderation_notice` and mail to a verified address: what was done, the category, the administrator's note, and where to object. About a page or a space it goes to the space's owners, about a person to that person |

The reported person is never told who reported them, or how many did. Handlers
**do** see the name of a signed-in reporter, and the dialog says so. The audit
log would undo this, since other administrators read it: `report_received` is
written without the reporter's name or address. The audit rows of a report the
site handles belong to the site, not to the organization.

**Objecting.** The notice names `legal.contact`, or Feedback when none is set.
A closed report can be marked **overturned**: the handler first undoes the
action with its own control, then marks it; the person is told, and the report
no longer counts against them.

### 5.6 What a handler can do

Closing a report takes a list of actions, empty for "no action", and a note.
Each action also needs the permission it needs today, so handling reports gives
nobody new power over spaces or accounts. Up to 50 reports can be closed in one
step with the same actions and note, which a spammer with 200 pages needs.

| Action | For | Needs also | Exists |
|---|---|---|---|
| `warn` | everything | – | New: sends the note only |
| `unpublish_page` | `public_page` | `tenant.spaces.manage` | New: one page, until lifted |
| `unpublish_space` | `public_page`, `publisher`, `space` | `tenant.spaces.manage` | Yes, the takedown |
| `disable_space` | everything about a shared space | `tenant.spaces.manage` | Yes |
| `suspend_member` | a person, in an organization | `tenant.users.manage` | Yes |
| `clear_profile` | a person, by the site | `tenant.users.manage` across the site, and re-verification | New: removes the picture and sets username and name to a neutral generated one. The notice says how to sign in |
| `disable_account` | a person, by the site | the same | Yes |

- **An action about a person needs a person.** A `person` report has one. On any
  other report the handler chooses the account when closing, with the space's
  owners and members listed first. Only then does the report count as one about
  that person.
- **A personal space is never disabled through a report.** That would shut a
  person out of their private notes because of one public page; the two
  takedowns already remove everything others can see.
- **An organization never acts on an account.** It suspends the membership.
- After `clear_profile` the person can choose a name again. A repeat is answered
  by `disable_account`; no list of refused names is kept.
- **Disabling an account does not take down its public pages** today; they are
  the space's. The dialog therefore offers "Take down this space's public
  pages" beside it and ticks it for a public page.
- **There is no action on one page of a shared space.** Withholding it would
  have to be known to every reader of the space: search, links, history,
  exports, Git and MCP. An administrator warns the owners; if they do nothing,
  takes the space over, with a reason and an audit row as today, deletes the
  page and hands the space back; or disables the space.
- Actions run first and are safe to repeat; then the report is closed. If one
  fails, the report stays open and says which.

`unpublish_page` is needed because today's takedown covers a whole space, and
one page should not take a handbook down. Like that takedown it is stored apart
from the page's row, so publishing the page again does not lift it. The call
removes the page's file, the index and the sitemap before it answers, as turning
a page off does.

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
- Deleting an organization deletes the reports it handled. Merging moves them;
  where both organizations have an open report of one target, the entries and
  copies are joined into the older one first. A report that goes from an
  organization to the site joins in the same way.

## 6. Blocking a person

### 6.1 In the personal home

When A has blocked B:

| | |
|---|---|
| B searches for people, in either search | A is not found, also by `@name` |
| B invites A to a space by username, singly or by batch | `404 user_not_found` / `not_found`: the same answer as for a name nobody has. If A is a member already, the answer is that, as for anyone |
| B invites an address of A's to a space | The answer and the waiting row of any address, with no mail and no notice, and A cannot see or accept it |
| B's open invitations to A | By username removed. One to an address stays in B's list, where its going would say whose the address is, and is not shown to A |
| B shares a page with A, from a space where A is not an active member of the organization | By id or username the same answer as for nobody; by address the same answer and waiting row, with no mail and no notice, and A cannot see or accept it |
| A invites B | By username `409 blocked_person`: "You blocked this person. Unblock them first." By address B is invited, and nothing is said |
| Spaces they already share | Nothing changes by itself. After blocking, A is shown those of the personal home, with "Leave", or "Remove from space" where A may do that, and the pages B shared with A by name, with "Remove" |
| B's pages in a shared space | Stay visible: a shared space is one document set, and hiding parts would mislead |
| B's public pages | Stay visible: anyone can read them signed out (section 2) |
| B is told | No. B can guess it from the answers above; no product avoids that |

The check is part of the statement that writes the invitation, so a block made
at the same moment is not missed. A batch also asks for the whole chunk while it
resolves the names, with one query, before it looks for duplicates or fills in
any id, username or name. Otherwise a dry run would answer `ok`, or a row would
carry the name of a person said not to exist. When the statement finds a late
block, those fields are cleared too.

It covers only what B does as a person: a site administrator acting through the
administration is not stopped by it.

**Where a block starts:** a member's row menu, for every member whatever one's
own role; the notification `invite`; an invitation to a page and the notification
`page_shared`; the confirmation after reporting a person; and "Block someone" in
Settings, by whole username (`@name`). Not by e-mail address: a block has to show
whom it is about, and so whose the address is (section 15, item 4). As for a report,
having the person's id is enough, so someone who has left the space can still be
blocked.

### 6.2 Inside an organization

The organization decides who works in its spaces, and a block must not let one
member lock out another. So in an organization B can still find A, add A to a
space and edit the same pages. This holds where A is an active member of the
space's organization; where B reaches A as an outsider, as with a page shared
from an organization A is not in, the block works in full (6.1). Inside, what the
block does is silence: A gets no notification caused by B (`invite` and
`page_shared`, the two kinds a person causes). The space still appears in A's list. The dialog says
so and offers "Report" as well. A block belongs to the account, so the rest of
it takes effect if both are later people of the personal home.

### 6.3 Limits

- At most 1,000 people. Blocks belong to the account and are not a setting.
- **Blocks are private.** They are not audited, and no administrator can list
  them. They are in the person's own account data export.
- A third person can still bring both into one space. A can decline or leave.
- **Groups.** B can add a group that A is in, and A cannot leave a space reached
  only through a group. In the personal home groups are made by the site's
  administrators, who can take A out; A can report the space. Accepted: a
  server open to strangers should make no groups there.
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

### 6.5 First contact in the personal home

Today anyone who registers on an open server can list its accounts by typing two
letters, and can add any of them to a space. Blocking helps only after the first
unwanted contact. Two changes, both decided by the owner on 2026-12-21.
Organizations keep today's behavior.

**Being added becomes an invitation.** In a space of the personal home, adding a
person writes an invitation; they become a member when they accept. Until then
they see the space's name, the role and who invites them, and nothing of its
pages. The notification offers "Accept", "Decline", "Block" and "Report". The
inviter sees "Invited" in the member list and can withdraw it. Accepting uses
today's `AddMember` with its checks. There is one open invitation for a person and
space, at most 1,000 for a space, and no mail for one by username. An administrator acting through the
administration still adds at once.

**An address is invited unseen.** Whoever types a whole e-mail address gets one
answer, "invited", whether or not an account has it. The invitation is to the
address, as page sharing has it: nobody looks up the holder before the answer, and
nothing found afterwards (an account, a block, a member) goes back to the inviter.
The address gets a mail; whoever proves that they hold it finds the invitation, also
after registering. The mail has no words of the inviter's but their name, a day has
few of them for one address, and the address can refuse them all. Section 19 has the
reasons.

**The people search shows less.** The setting `people.homeSearch`:

- `all`: everyone, as today.
- `known`: the direct members of the spaces one is a direct member of (not those
  reached through a group, which would list the server again), and anyone whose
  **whole** username is typed, as `@name`. The default.

With either, a whole address finds nobody; it can be invited.

Looking up or adding a person one does not know, and inviting an address, counts against a budget for each
person and hour, the one of page sharing (`sharing.newPeoplePerHour`): without it
`known` could be walked through with a dictionary.

This and the block sit in the one function both searches use (`searchPeople`),
when its scope is the personal home. A search made to manage a group, or a space
through the administration, is exempt; in their own spaces site administrators
are treated like anyone.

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

**One verdict for one version.** Pages are rendered for other reasons than a
change of their text: a linked page's address, a setting, an update of the
server. So the verdict is stored with the page's revision and the list of
fields shown, and reused for as long as both are the same. Publishing the page
again always checks it. `publishing_withheld` is sent when a page stops being
served, not again for each later version that is withheld too.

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
  organization's `refuse` and `flag` add to the site's. **Only the site has
  `allow`**: where people may create organizations, the publisher is the
  administrator, and could otherwise switch the built-in list off word by word.
- **Matching:** Unicode NFKC, lower case, zero-width characters removed. Latin
  entries match whole words, so "Scunthorpe" and "Essex" pass; Chinese entries
  match anywhere, in both scripts. Altered spellings are not chased.

### 7.3 False positives

- The person is shown the words that matched and where. It is their own text.
- They can change it, or write to the contact address. A site administrator adds
  the word to `allow`, and the person publishes again.
- `flag` is for words whose meaning depends on the context. After "no action",
  the page's later versions open no new report while they match no other word.
  Reports by people keep the rule of section 5.4.
- Changing the list does not check existing public pages again, so a new word
  never takes a site down by surprise. The stored verdict is what holds this.

### 7.4 Services and pictures

No service is used, and none is built in this step.

- **Text services** would send a person's writing to a third party. Google's
  Perspective API [ends on December 31, 2026](https://perspectiveapi.com/).
  OpenAI's [moderation endpoint](https://developers.openai.com/api/docs/guides/moderation)
  is free and takes text and images, but does not say which languages it
  supports.
- **Pictures are not checked before publishing.** Reports cover them. This is
  the weakest point against Apple's text and is stated so that nobody is
  surprised (section 15, 2).
- If a service is added, it will be a site setting, off by default, for public
  pages only, named in the privacy policy, and called by the background
  rendering and never by a save.

### 7.5 What it costs

One pass over text already in memory, no query. The budget is 5 ms for 1 MiB of
text, measured by a benchmark in slice 4. A page is checked once for each public
version. 50,000 private pages cost nothing.

## 8. Terms, rules and contact

| | Exists | Missing |
|---|---|---|
| Links to terms and privacy policy | `legal.termsUrl`, `legal.privacyUrl` | – |
| Agreeing at sign-up | Yes, once a link is set, also with a mailed code | Without a link nobody agrees to anything. The same box then names the content rules at `/rules`, and the status page warns when registration is open or a space is public and no terms are set |
| Agreeing for people who come by invitation, single sign-on or an administrator | Only when `legal.version` is set: then every request answers `403 terms_required` until they agree | The console does not say this. It will warn when a link is set without a version |
| Terms that define and forbid objectionable content | The text is the operator's | **Content rules** in the app, at `/rules`, for terms to refer to; an operator with a page of their own gives its address under Administration → Links, and the links and `/rules` lead there |
| Published contact details | Nothing | **`legal.contact`**: an e-mail address or `https` page |

- **`legal.contact`** is shown under the sign-in form, in the account menu's
  help entry, on `/rules`, on the report page and in every `moderation_notice`.
  While it is empty and registration is open or a space is public, the status
  page warns.
- **For the official server** before review: set the two links, a version and the
  contact; have the terms include the rules below; give both stores a support
  address and **two** demo accounts of the personal home, in no organization,
  with a shared space, an open invitation and a public page. Blocking and
  invitations can only be seen there.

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
| `POST /api/reports` | signed in | `{"to"?, "target": {"kind", "space"?, "page"?, "user"?, "url"?}, "category", "text"?}` → `201 {"to", "respondHours"}`; `200` with `"reviewed": true` as well when it was counted on a closed report. `url` is the public address, for `public_page` and `publisher` |
| `POST /api/public/reports` | public, captcha `report` | `{"url": "/p/handbook/intro", "category", "text"?, "captcha"}` → `202 {"received": true, "respondHours"}` |
| `GET /api/account/blocks` | signed in | `{"blocks": [{"user": {"id", "username", "name"}, "created"}]}` |
| `POST /api/account/blocks` | signed in | `{"user": "@name"}`; answers as `PUT` |
| `PUT /api/account/blocks/{user}` | signed in | `200 {"block", "shared": [{"id", "name", "canLeave", "canRemove"}], "pages": [{"space", "page", "title"}]}`; again is `200` |
| `DELETE /api/account/blocks/{user}` | signed in | `204` |
| `GET /api/account/space-invites` | signed in | `{"invites": [{"space": {"id", "name"}, "role", "by": {"id", "username", "name"}, "created", "email"?}]}`, `email` for one to an address of theirs |
| `POST`, `DELETE /api/account/space-invites/{space}` | signed in | Accept; decline. `204` |
| `DELETE /api/spaces/{space}/invited/{id}` | `members` | Withdraws the invitation of an address. `204` |
| `POST /api/spaces/{space}/invited/{id}/resend` | `members` | The mail again. `200` with the row |
| `POST /api/mail/stop` | public, by the token of a message | `{"token", "stop": bool}`: no more invitations by mail to an address, or again. `204` |
| `GET /api/admin/reports?state=&space=&person=&cursor=` | either reports key | `{"items": [Report], "next", "overdue": n}`, 50 a page, by `due`: open ones the earliest first, closed ones the latest first |
| `GET /api/admin/reports/{id}` | the same | The report with `entries`, `copies`, `owners`, `members`, `earlier`, `actions` |
| `GET /api/admin/reports/{id}/copies/{n}` and `…/copies/{n}/files/{m}` | the same | The copy; an image |
| `PATCH /api/admin/reports/{id}` | the same | `{"held": bool}` or `{"overturned": true, "note"?}` |
| `POST /api/admin/reports/close` | the same, and each action's own | `{"ids": [up to 50], "actions": ["unpublish_page"], "person"?, "note"}` → `{"results": [{"id", "error"?, "action"?, "username"?}]}`: each is closed or refused by itself |
| `POST`, `DELETE /api/admin/spaces/{space}/pages/{id}/takedown` | `tenant.spaces.manage` | `{"reason"}`; `204`. As the space's takedown, for one page |

```json
{"id": "019a…", "kind": "public_page", "state": "open", "category": "spam", "count": 4,
 "title": "Intro", "url": "/p/handbook/intro", "space": {"id": "6FAVM4ZE32", "name": ""},
 "person": null, "organization": null,
 "created": "…", "last": "…", "due": "…", "held": false, "outcome": null}
```

- `space.name` is empty for a public page: the space's private name is not
  public. `person` is the person reported, or the one the handler chose when
  closing; `null` otherwise. A copy of a page has `editor`, the unverified name.
- `child_safety` is due at once, so it comes first in the list.
- `text` has at most 2,000 characters, `note` 1,000. `note` is required with any
  action. The person reads it.
- `earlier` counts earlier reports about the same person or, without one, the
  same space, by outcome. Overturned ones are left out.
- Changed answers: `GET /api/auth/providers` and `GET /api/settings` gain
  `contact`; `GET …/publishing` gains `withheld: [{"id", "title", "words"}]`,
  and its pages `takenDown: {"at", "reason", "by": "organisation" | "site"} |
  null`, as the space's takedown does. The notification `invite` gains `byId`,
  from single and batch adding.
- In a space of the personal home, `POST …/members` takes `username` or `email` and answers
  `202 {"invited": true}`, a batch row `invited` instead of `ok`, also in a dry
  run; `GET …/members` gains `invited`, with two shapes, a person and an address, and
  `adding`; `DELETE …/members/{user}` withdraws the invitation of a person.
- An invitation to a page and the notification `page_shared` gain `byId`.

### 9.2 Errors

| Code | Status | When |
|---|---|---|
| `invalid` | 400 | Unknown kind or category; `other` without a text; oneself; an action that does not fit the kind |
| `not_found` | 404 | A target the caller cannot see, or a page that is not public. The same answer for all |
| `captcha_failed` | 400 | As elsewhere |
| `rate_limited` | 429 | Section 5.4, with `Retry-After` |
| `content_refused` | 422 | `{"field", "words"}`, at most 5 words |
| `page_taken_down` | 409 | Publishing a page that was taken down; `{"reason"}` |
| `blocked_person` | 409 | Adding or sharing with someone the caller has blocked; `index` on a page |
| `already_invited` | 409 | An open invitation is there already |
| `address_cannot_own` | 409 | Inviting an address as owner |
| `invites_full` | 409 | `{"limit": 1000}` invitations of a space, none of them ended |
| `blocks_full` | 409 | `{"limit": 1000}` |
| `site_decision` | 409 | An organization lifting a takedown, or enabling a space, when the site did it |
| `conflict` | 409 | The report is closed already |

### 9.3 Settings

| Key | Kind | Layers | Default | Rule below |
|---|---|---|---|---|
| `moderation.filter` | choice `off` < `flag` < `refuse` | S, T | `refuse` | `tighten` |
| `moderation.words` | document `{"refuse", "flag", "allow"}`, 1,000 entries each; `allow` for the site only | S, T | empty | `allow` |
| `moderation.publicReports` | boolean | S! (the site handles these reports) | on | – |
| `moderation.respondHours` | limit, 1 to 720 | S, T | 72 | `allow` |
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
  note), `report_held`, `report_overturned`, `page_taken_down`,
  `page_takedown_lifted`, `profile_cleared`. Actions that have a row of their own
  keep it; disabling a space has none. `report_closed` and `profile_cleared` are sensitive.
- **Notifications:**

| Kind | To | Payload |
|---|---|---|
| `report_received` | up to 50 handlers | `{"to", "count"}` |
| `report_closed` | the signed-in reporters | `{"kind", "title", "action": bool}` |
| `moderation_notice` | the space's owners, or the person of an action about a person | `{"actions", "kind", "title", "category", "note", "contact", "overturned", "username"?}` |
| `publishing_withheld` | the space's owners | `{"space", "page", "title", "words"}` |

  `unpublish_space` through a report sends `moderation_notice` in place of
  `publishing_taken_down` (section 16).
- **Mail:** `report_received`, `moderation_notice`. Fixed texts through the
  outbox, within the limits per address that exist. `space_invite`, to an address
  that is invited to a space, has limits of its own (section 19).

## 10. Tables

Edited into `internal/store/schema.sql` in place. Nothing has launched, so there
is no migration.

```sql
-- One report: a target and everyone who reported it to the same handlers.
-- space_id, page_id and person have no foreign key: a report outlives them.
-- person is the reported person, or the one the handler chose; never from Git.
CREATE TABLE reports (
  id            TEXT COLLATE "C" PRIMARY KEY,            -- sorts by time, as feedback's
  to_kind       TEXT COLLATE "C" NOT NULL CHECK (to_kind IN ('organisation', 'site')),
  tenant_id     TEXT COLLATE "C" NOT NULL REFERENCES tenants(id), -- the handlers' (default tenant: the site)
  kind          TEXT COLLATE "C" NOT NULL CHECK (kind IN ('public_page', 'publisher', 'page', 'space', 'person')),
  space_id      TEXT COLLATE "C" NOT NULL DEFAULT '',
  page_id       TEXT COLLATE "C" NOT NULL DEFAULT '',
  person        TEXT COLLATE "C" NOT NULL DEFAULT '',
  target_key    TEXT COLLATE "C" NOT NULL,               -- kind and ids in one string
  title         TEXT COLLATE "C" NOT NULL DEFAULT '',
  url           TEXT COLLATE "C" NOT NULL DEFAULT '',    -- /p/{space}/{page}
  space_name    TEXT COLLATE "C" NOT NULL DEFAULT '',
  org_id        TEXT COLLATE "C" NOT NULL DEFAULT '',    -- the organization it is in
  category      TEXT COLLATE "C" NOT NULL,               -- the first entry's; child_safety wins
  entries       BIGINT NOT NULL DEFAULT 1,
  last_at       BIGINT NOT NULL,
  due_at        BIGINT NOT NULL,                         -- child_safety: when it was made
  state         TEXT COLLATE "C" NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'closed')),
  actions       TEXT COLLATE "C" NOT NULL DEFAULT '',
  note          TEXT COLLATE "C" NOT NULL DEFAULT '',
  closed_by     TEXT COLLATE "C" NOT NULL DEFAULT '',
  closed_at     BIGINT NOT NULL DEFAULT 0,
  overturned    BIGINT NOT NULL DEFAULT 0,               -- when, 0 for no
  overturned_note TEXT COLLATE "C" NOT NULL DEFAULT '',
  held          BIGINT NOT NULL DEFAULT 0,
  expires       BIGINT NOT NULL DEFAULT 0,               -- 0 while open or held
  created       BIGINT NOT NULL
);
CREATE UNIQUE INDEX reports_open ON reports(to_kind, tenant_id, target_key) WHERE state = 'open';
CREATE INDEX reports_target ON reports(target_key, id);
CREATE INDEX reports_list ON reports(to_kind, tenant_id, state, due_at, id);
CREATE INDEX reports_space ON reports(space_id, to_kind, tenant_id, state, due_at, id) WHERE space_id <> '';
CREATE INDEX reports_person ON reports(person, to_kind, tenant_id, state, due_at, id) WHERE person <> '';
CREATE INDEX reports_expires ON reports(expires) WHERE expires > 0 AND held = 0;

-- What one reporter said. user_id is '' for a signed-out one and for the filter.
CREATE TABLE report_entries (
  id        TEXT COLLATE "C" PRIMARY KEY,
  report_id TEXT COLLATE "C" NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  user_id   TEXT COLLATE "C" NOT NULL DEFAULT '',
  category  TEXT COLLATE "C" NOT NULL,
  body      TEXT COLLATE "C" NOT NULL DEFAULT '',
  sends     BIGINT NOT NULL DEFAULT 1,                   -- how often it was sent
  last_at   BIGINT NOT NULL,                             -- the last time
  created   BIGINT NOT NULL
);
CREATE INDEX report_entries_report ON report_entries(report_id, id);
CREATE UNIQUE INDEX report_entries_once ON report_entries(report_id, user_id) WHERE user_id <> '';
CREATE INDEX report_entries_user ON report_entries(user_id, last_at) WHERE user_id <> '';

-- What was reported, as it was: format html (a public page), markdown (a page) or facts (JSON).
CREATE TABLE report_copies (
  report_id TEXT COLLATE "C" NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  n         BIGINT NOT NULL,
  rev       TEXT COLLATE "C" NOT NULL DEFAULT '',
  visitor   BIGINT NOT NULL DEFAULT 0,                   -- 1: uses the room of signed-out reports
  editor    TEXT COLLATE "C" NOT NULL DEFAULT '',        -- the last editor's name in Git, unverified
  format    TEXT COLLATE "C" NOT NULL CHECK (format IN ('html', 'markdown', 'facts')),
  body      TEXT COLLATE "C" NOT NULL,
  files     TEXT COLLATE "C" NOT NULL DEFAULT '[]',      -- [{name, type, bytes, file}]; file '' when not kept
  created   BIGINT NOT NULL,
  PRIMARY KEY (report_id, n)
);

-- The owners a report keeps, who never see it: those when it was sent, and when its space was deleted or moved.
CREATE TABLE report_owners (
  report_id TEXT COLLATE "C" NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  user_id   TEXT COLLATE "C" NOT NULL,
  PRIMARY KEY (report_id, user_id)
);
CREATE INDEX report_owners_user ON report_owners(user_id);

CREATE TABLE person_blocks (
  user_id TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created BIGINT NOT NULL,
  PRIMARY KEY (user_id, blocked),
  CHECK (user_id <> blocked)
);
CREATE INDEX person_blocks_blocked ON person_blocks(blocked);

-- An invitation by username to a space of the personal home, until it is answered.
CREATE TABLE space_invites (
  space_id   TEXT COLLATE "C" NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id    TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT COLLATE "C" NOT NULL,
  invited_by TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created    BIGINT NOT NULL,
  PRIMARY KEY (space_id, user_id)
);
CREATE INDEX space_invites_user ON space_invites(user_id, created);
CREATE INDEX space_invites_by ON space_invites(invited_by, user_id);

-- share_invites, page sharing's table of invited addresses, also has those invited
-- to a whole space: page_id is ''. It gains an index for the purge of an inviter.
CREATE INDEX share_invites_by ON share_invites(invited_by);

-- The invitation mails of an address, and whether it refused them. key_hash is a MAC of
-- the address's key, so the table alone does not tell an address, not even by guessing.
CREATE TABLE invited_addresses (
  key_hash TEXT COLLATE "C" PRIMARY KEY,
  day      BIGINT NOT NULL,
  sent     BIGINT NOT NULL,
  refused  BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX invited_addresses_day ON invited_addresses(day) WHERE refused = 0;
```

- `publish_takedowns` gains `layer` (`organisation` or `site`) and `page_id`
  (`''` for the whole space); its key becomes `(space_id, page_id)`, and its
  existing readers add `page_id = ''`.
- `spaces.disabled` holds 2 when the site disabled the space. Its readers already
  compare with 0.
- `public_pages` gains `checked` (the revision and shown fields the filter's
  verdict is for) and `matched` (the words, `''` for none).
- **A page that is taken down keeps its row and its address.** `PublicPages`
  still returns it, with a flag, because addresses are given out over all rows:
  leaving it out would give its address to another page, break the unique key
  and stop the whole space from rendering. Rendering, the index, the sitemap,
  links and the GitHub Pages build skip flagged and withheld pages; what serving
  asks (`PublicPageBySlug`, `PublicSlugOf` for redirects, `AnyPublicPage`)
  answers as if they were not public.

**Cost.** Making a report is one insert or update by a unique index, and one
file read for the copy. The list is one range of one index. A block is one
primary-key lookup when a member is added or invited, one for each row a people
search returns, and one query for 200 rows of a batch. No other request does
anything new (slice 3 adds two statements for each 200 rows of a batch, and `known`
reads the members of the caller's own spaces). Inviting addresses is one insert for
200 of them and no lookup; each mail is one upsert by the key of `invited_addresses`,
whose rows go after two days unless the address refused. The daily cleanup reads `reports_expires` and the open reports of
organizations. Files are written before the row, and files no row names are
swept, as feedback does.

`PurgeUserData` deletes a person's blocks and invitations in both directions
explicitly, because a purge keeps the `users` row.

## 11. Screens

Controls are at least 44 px on touch; nothing scrolls sideways at 375 px; dialogs
are bottom sheets on phones, as the feedback dialog is.

| Screen | 375 | 768 | Desktop |
|---|---|---|---|
| **Report dialog.** From the page's "…" menu, a member's row menu and the space's menu | Sheet; categories as full-width rows; button fixed at the bottom | Dialog, 512 px | Dialog, 512 px |
| **`/report?page=…`** on the app's host. Signed in: the page or its publisher. Signed out: the captcha form, or the contact address and signing in | One column, 16 px margins | Centered, 480 px | Centered, 480 px |
| **Block dialog** (opened from the places in section 6.1) and the list of shared spaces after it | Sheet; a space per row, its button below the name | Dialog | Dialog |
| **Settings → Security → Blocked people** | "Block someone", rows with "Unblock" | The same | The same |
| **Invitation**, in the notification and above the list of spaces | Name, who invites, two buttons in a row; "Block" and "Report" in "…" | The same | The same |
| **Administration → Reports**, after Feedback, with the number overdue beside the entry | List with checkboxes, then the report as its own page; the close button fixed at the bottom | List, then page | List left, report right |
| **Publishing panel** | "Not shown" group with the reason | The same | The same |
| **`/rules`** (forwards to the address given under Links) | Reading column | The same | The same |

The public footer reads "Made with PetalBook · Report this page"
(「使用 PetalBook 制作 · 举报此页面」 on a Chinese page). It is a plain link: public
pages allow no forms or scripts, and their own host serves nothing else. It is
always there, whatever `moderation.publicReports` says. Pages
on GitHub Pages do not have it, since GitHub hosts those.

Copy (new terms for `copy.md`: report 举报, block 屏蔽, content rules 内容规则):

| | en-US | zh-CN |
|---|---|---|
| Menu | Report… | 举报… |
| Title | Report this page / its publisher / this space / this person | 举报此页面 / 发布者 / 此空间 / 此用户 |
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
| Sent to | Goes to: administrators of {org}, or this site's if none of them can handle it / this site's administrators | 发送给：{org}的管理员；如无人可处理，则发送给本站点的管理员 / 本站点的管理员 |
| Privacy | A copy of this page is sent with the report. The administrators see your name. The person you report does not. | 举报会附上此页面的副本。管理员可以看到你的姓名，被举报的人看不到。 |
| Child safety | Reports of this kind go to the site's administrators. | 此类举报会发送给站点管理员。 |
| Send | Send report | 提交举报 |
| Sent | Report received. The administrators aim to review it within {n} hours. | 已收到举报。管理员会尽量在 {n} 小时内处理。 |
| Reviewed before | You reported this version before. It was reviewed, and no breach of the content rules was found. | 你曾举报过此版本。经处理，未发现违反内容规则的情况。 |
| Too many | Too many reports right now. Write to {contact}. | 当前举报过多，请联系 {contact}。 |
| Closed, action | Your report of "{title}" was reviewed. Action was taken. | 你对「{title}」的举报已处理，并已采取措施。 |
| Closed, none | Your report of "{title}" was reviewed. No breach of the content rules was found. | 你对「{title}」的举报已处理，未发现违反内容规则的情况。 |
| Block | Block {name}? | 屏蔽 {name}？ |
| Block, home | {name} will not be able to find you or invite you to spaces. {name} is not told. | {name} 将无法找到你，也无法邀请你加入空间。对方不会收到通知。 |
| Block, organization | In {org}, {name} can still add you to spaces and edit the same pages, but you get no notifications about it. To raise a problem there, report it. | 在{org}中，{name} 仍可将你加入空间，并编辑相同的页面，但你不会收到相关通知。如需反映问题，请使用举报。 |
| Invitation | {name} invites you to the space "{space}" as {role}. Accept / Decline | {name} 邀请你以{role}身份加入空间「{space}」。接受 / 拒绝 |
| Invited | Invited | 已邀请 |
| Shared spaces | You still share these spaces with {name}: | 你与 {name} 仍共同使用以下空间： |
| Unblock | Unblock | 取消屏蔽 |
| Refused | This text cannot be made public. It contains: {words}. Change it and try again, or write to {contact} if this is a mistake. | 此内容无法公开，其中包含：{words}。请修改后重试；如认为判断有误，请联系 {contact}。 |
| Name refused | This name cannot be used. Choose another one. | 此名称无法使用，请更换。 |
| Withheld | "{title}" is not shown publicly. The latest version contains: {words}. | 「{title}」当前未公开显示。最新版本包含：{words}。 |
| Taken down | An administrator took this page down: {reason} | 管理员已将此页面下线：{reason} |
| Notice | An administrator took action on "{title}": {action}. Reason: {category}. {note} To object, write to {contact}. | 管理员对「{title}」采取了措施：{action}。原因：{category}。{note} 如有异议，请联系 {contact}。 |
| Overturned | The decision on "{title}" was withdrawn. {note} | 关于「{title}」的处理决定已撤销。{note} |
| Site's decision | This site's administrators did this. Only they can undo it. | 此操作由本站点的管理员执行，只有站点管理员可以解除。 |
| Administration | Reports; Open; Closed; Overdue; Hold; Mark as overturned | 举报；待处理；已关闭；已超时；保留；标记为已撤销 |
| Last editor | Last edited by {name} (from the page's history, not verified) | 最后编辑者：{name}（来自页面历史，未经核实） |
| Copy | Copy made {time}. The page may have changed since. | 副本保存于 {time}，此后页面可能已更改。 |
| Close | Close report… / No action | 关闭举报… / 不采取措施 |
| Note | Note to the person. They will read it. The reporter is not named. | 给对方的说明。对方会看到此内容，但不会看到举报人。 |

When no contact is set, the clause with `{contact}` is left out; in a notice it
becomes "To object, use Feedback." (「如有异议，请通过「反馈」提出。」).

## 12. Threats

| Threat | Answer |
|---|---|
| A crowd reports a page to have it removed | Nothing is removed automatically, whatever the count. One target is one report |
| A signed-out flood | Captcha, limits per address and for the server, one mail an hour for a handler |
| Filling a report with harmless versions or empty entries, so that the real evidence finds no room | Separate room for signed-in reports; the first and the newest copy always stay |
| Filling the disk with copies | One copy a revision, 6 a report, a cap of 2 GiB |
| Reading what one may not, through a report | The target must be readable by the reporter at that moment; every other case is the same `404` |
| A site administrator reading private notes through reports | The copy is what the reporter could read. Handling opens nothing. A public copy is the public rendering, without private links |
| Script or tracking in a copy | Sandboxed, no scripts, nothing loaded from outside; Markdown is shown as plain text |
| Finding out who reported | Not in the notice, the audit log or the count shown to the person. An administrator can still tell them; the dialog says administrators see the name |
| An organization buries a report on its public page, or undoes the site's action | It is not shown the report, and cannot lift what the site did |
| An administrator judges their own case | Hidden from the reported person and from the space's owners |
| Blaming a page on whoever saved it last, or on a forged name | A page report names no account; the name from the history is marked unverified |
| Publishing again after a takedown | Refused: the takedown is stored apart. A copy as a new page is possible; the answer is the takedown of the space |
| Finding out whether one is blocked | Batch rows, dry runs and duplicates answer as for an unknown name. Inference stays possible in the personal home. Accepted |
| Finding out whether an address has an account, by inviting it | It is not looked up before the answer; the list, the limits, a block and withdrawing are the same for every address (section 19) |
| Invitations used to send words to strangers, or many mails to one address | The mail has only the inviter's name, without links; 2 a day from one inviter, 5 from everybody; the address can refuse them |
| Finding out who publishes a page | Reporting the publisher reveals no name, and blocking from a public page is not offered |
| An organization's administrator switches the filter off for their own pages | `moderation.filter` can only be tightened, and only the site has `allow` |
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
  right count and one notification a handler. After "no action", a repeat by a
  visitor or by the same person opens nothing; another person's does. With the
  signed-out room full, a signed-in report still keeps its text and copy.
- **Handlers:** an organization never sees another's reports or the site's,
  public pages of its own included; an administrator who owns the space cannot
  list, read or close its report; a report nobody in the organization can handle
  goes to the site, also when the last one leaves later; `child_safety` goes to
  the site and comes first.
- **The site's decision:** the site takes down a page and a space and disables
  one; the organization cannot lift, enable or overwrite any of them.
- **Silence:** no notification, mail or audit row names the reporter.
- **Actions:** each without its own permission is refused, and the report stays
  open; `disable_account` asks for re-verification; two administrators closing
  at once close it once; one refused report of a batch does not stop the others;
  `disable_space` is refused for a personal space; an overturned report leaves
  `earlier`.
- **Takedown of a page:** page, attachments, redirects, sitemap, list and
  GitHub Pages copy are gone when the call answers, for the home page too;
  unpublishing and publishing again does not bring them back; other pages stay,
  and a second page of the same title keeps its address and still renders.
- **Blocks:** single and batch adding, dry runs, both searches; the JSON of a
  blocked row equals that of an unknown name, also as a duplicate; a
  block made during an add; in an organization only the notification is missing;
  no effect through the administration; purging either person; the account
  export; each place a block starts.
- **Invitations:** no page, member or search result before accepting; accept,
  decline, withdraw; accepting after the space is disabled or the role removed;
  organizations still add at once.
- **Invited addresses:** for nobody, an account, a member, a disabled or deleted
  account, an address held but not verified, and a block either way: status, body, headers, list,
  what is left of the budget, audit rows and the tenant's mail count are equal, for a
  single add, a batch, a dry run, sending again, withdrawing and inviting again.
  Registering in another browser finds the invitation. The limits of mail, refusing
  and allowing it again.
- **Filter:** a table of texts that must pass (medical, legal and place names,
  both languages) as long as the list of those that must not; full-width and
  zero-width forms; a save of a public page succeeds while its version is
  withheld; a push from a remote is checked; private and shared pages are never
  passed to it. A new word changes nothing for an unchanged page that is
  rendered again; showing another field checks again; one notice for several
  withheld saves; a cleared `flag` stays cleared; an organization's words cannot
  lift a built-in one.
- **Keeping:** expiry, hold, orphan files, deletion of organizations, and a merge
  where both have an open report of the same person. A page with NUL and invalid
  UTF-8 can be reported.
- **Web:** both languages complete; each screen at 375, 768 and 1280 without
  sideways scrolling; keyboard and screen reader through the report dialog; the
  report page signed out, with Firefox and WebKit.

## 14. Slices

After #205 and #330 are merged. Each is one change in Core (contract, web, mock)
and one in the server, and can be shipped alone. The order puts what the stores
check first.

1. **Contact and rules.** `legal.contact`, `/rules`, agreeing to them at sign-up
   when no terms are set, the console warnings.
   Core: `docs/api.md`, `docs/design/copy*.md`, `web/src/pages/RulesPage.tsx`,
   `web/src/components/auth/AuthLayout.tsx`, `web/src/App.tsx`,
   `web/src/i18n/moderation*`. Server: `internal/settings/registry.go`,
   `internal/api/settings.go`, `internal/api/signin.go`,
   `internal/auth/emailflows.go`, `emailcode.go`.
2. **Reports by signed-in people, and the administration.** Tables, copies,
   closing with the actions that exist, `clear_profile`, the site's decisions
   that an organization cannot undo, notifications, mail, cleanup. Public pages
   get the footer link, and `/report` works for signed-in people; signed out it
   shows the contact address. Until slice 5 a public page is taken down with its
   space. Core: `client/userstate/notifications.go`, `engine/publish/theme.go`
   (footer), `web/src/pages/ReportPage.tsx`, `web/src/components/moderation/`,
   `web/src/components/admin/ReportsPanel.tsx`, `adminNav.tsx`, `PageMenu.tsx`,
   `MembersPanel.tsx`, `web/src/i18n/notify/`. Server:
   `internal/store/reports.go`, `publish.go`, `admin.go`, `internal/pubsite/`
   (the footer's address joins the rendering fingerprint, so pages are rendered
   again once), `internal/api/public.go`, `internal/moderation/`,
   `internal/api/reports.go`, `internal/spaces/reports.go` (cleanup),
   `internal/authz/keys.go`, `internal/auditlog/kinds.go`,
   `internal/notify/notify.go`, `internal/mail/templates.go`,
   `internal/store/userdelete.go`, `tenants.go`, `tenantmove.go`.
3. **Blocking, invitations and the people search.** Core:
   `web/src/components/settings/BlockedPanel.tsx`, `sections.ts`,
   `AddPeopleDialog.tsx`, `MembersPanel.tsx`, `web/src/components/notifications/`,
   `web/src/components/moderation/`, `web/src/components/spaces/`. Server:
   `internal/store/blocks.go`, `spaceinvites.go`, `people.go`,
   `internal/spaces/members.go`, `batch.go`, `accountexport.go`,
   `internal/api/blocks.go`, `members.go`, `batch.go` (both searches, `byId`).
4. **The filter.** Core: `PublishingPanel.tsx`, `ProfileDialogs.tsx`, the
   settings page. Server: `internal/moderation/filter.go`, `words/`,
   `internal/store/publish.go`, `internal/pubsite/render.go`, `manage.go`,
   `pages.go`, `internal/auth/` (names), the space handlers of `internal/api`.
5. **Public pages: reports by visitors, takedown of one page.** Core:
   `ReportPage.tsx`, `PublishingPanel.tsx`. Server:
   `internal/api/publicreports.go`, `internal/store/publish.go`,
   `internal/pubsite/`, `internal/settings/captcha.go`, `registry.go`.

Slices 1 to 4 are needed before an app with public or shared content is sent for
review. Slice 5 follows: neither store asks for signed-out reports, and until
then a visitor has the contact address and a public page can be taken down with
its space. Slices 3 and 4 do not depend on each other.

**Not in this step:** comments and mentions, checking pictures and pages of
shared spaces, withholding one page of a shared space (section 5.6), blocking a
publisher from a public page (section 2), outside services, a form for appeals
(the contact address serves), mail to visitors who report, automatic action by
count, statistics, and reports of organizations.

## 15. Owner's decisions


1. **Decided (2026-12-21): reports are answered within 72 hours**, on the
   official server and as the default everywhere. The number is shown to
   everyone who reports. Both developers are site administrators and receive the
   mail; there is one shared contact address.
2. **Decided (2026-12-21): the first review goes in with three known gaps.** The
   filter is a word list that checks only public text and names. Pictures are
   covered by reports, pages of shared spaces are not checked, and a reader
   cannot block the publisher of a public page from that page, which Google's
   text asks for. Nothing leaves the server and private work stays unread. Each
   gap is closed only if a reviewer objects: an outside service for the text and
   pictures of public pages (a third party in the privacy policy); checking
   shared pages of the personal home in the background; showing publishers'
   names on public pages, so that they can be blocked.
3. **Decided (2026-12-21): in the personal home, strangers can neither find
   everyone nor add them to a space at once.** Adding becomes an invitation the
   person accepts, and the search finds only people one already shares a space
   with, or a whole username or address. Organizations stay as they are. Our
   reading of Apple's filter rule for shared spaces rests on the invitation. It
   costs one table and one more step for families and clubs that use the
   personal home; they can set the search to `all`.
4. **Decided (2026-12-25): whoever types a whole address never learns whether it
   has an account.** It is invited, and the search finds nobody by it (this
   replaces "or address" in item 3). An invitation lets nobody register on a server
   that is not open for registration: any member could otherwise get around the
   administrators' setting. Blocking by e-mail address goes away; by username, from
   a list and from an invitation it stays.

## 16. Changed when the contract of slices 1 and 2 was written

2026-12-21, against the code with to-dos, the export page and account deletion
merged. Where the code decides:

- **Sign-up always needs `acceptTerms: true`.** Until now the server asked only
  when a link was set, so without one nobody would have agreed to the content
  rules.
- **`clear_profile` asks for re-verification too.** It changes a username, and every
  change of one by a site administrator already asks.
- **Disabling a space writes no audit row today.** `report_closed` records it, with
  the actions and the space.
- **The list has no `to`.** The console's scope says whose reports are read. The
  personal home is a scope of its own now and has no reports: they are the site's.
- **The app's policy allowed no frame of its own** while a third-party captcha is in
  force. `frame-src` now has `'self'`, for the copy of a public page.
- **Deleted accounts.** People can delete their account now. An account in the
  recycle bin is `404` as a target, and gets no mail. When the last administrator who
  could handle an organization's reports leaves this way, the daily cleanup moves
  them to the site, as for any other way of leaving.

What the design left open or had otherwise:

- **No id in the answer to a report.** Ids sort by time: the id of the report that
  was joined would say that somebody reported it earlier.
- **Limits count sends, not rows.** Sending again replaces an entry, so the entry
  has `sends` and `last_at`, and the day's 20 are their sum.
- **`unpublish_space` through a report sends `moderation_notice`.** The existing
  notice has no category, no contact address and no mail, which section 5.5
  promises.
- **A person is reported with the space they were met in** (`space`), which says
  whose administrators handle it.
- **The detail says which `actions` the caller may take**, so the web keeps no copy
  of the rules, and `members` beside `owners`.
- **Copies of `markdown` and `facts` are JSON answers**, only `html` is a document.
- **`GET /api/admin/status` has `legal`** for the warnings of section 8. It is about
  the site's own values; an organization's console shows none.
- **`disabledBy` and `takenDownBy`** in the list of spaces, so the console can say
  why an organization cannot undo something.
- **The kind is part of the target.** A public page and the page it comes from have
  other readers, other copies and other actions, and may have other handlers.
- **A report keeps the space's owners** (`report_owners`): those when it was sent,
  and when the space is deleted or moved. Asking only for the owners of the moment
  let an administrator step down, or delete the space, and read who reported them.
- **A held report loses no copy**, and joining two keeps a hold on either and every
  copy, so one may have more than three.
- **`report_closed` without action names nobody**: no person, space or note. The
  person concerned may read the log, and section 5.5 tells them nothing.
- **A report of a person stays about that person.** Another `person` when closing is
  refused.
- **On any other report the handler can name any account by its username**, not only
  the owners and members listed: a writer may be neither, and the space may be gone.
- Reports a person sent are not in their account data export, as feedback is not.

## 17. Changed when the contract of slice 3 was written

2026-12-25, against the code with page sharing. The contract is in `docs/api.md`,
"Blocking, and invitations to a space", which is now the authority.

- **A block works in full wherever the blocked person is an outsider** (6.2): page
  sharing came after this design, and reaches people outside an organization.
- **`page_shared` is silenced like `invite`.** By address nothing is said to either
  side, since sharing never tells who holds an address.
- **A whole username is typed as `@name`**, as page sharing has it: otherwise every
  pause in typing would look up a stranger.
- **"Already shares a space" means direct members only.**
- **Unknown people count against a budget**, the existing setting of page sharing.
- **A whole username blocks too** (`POST /api/account/blocks`), and `by`
  carries the username. `page_shared` and a page's invitation carry `byId`.
- **The list after a block** also has the pages shared by name, and only spaces of
  the personal home: an organization's cannot be left because of a person.
- **Added:** `already_invited`, at most 1,000 invitations of a space, and
  invitations hidden while the inviter's account is disabled or deleted. Those by
  username do not expire, and no mail is sent for them.
- **An invitation lasts as long as its sender's right to send it.** Otherwise an
  owner who was removed could come back as an owner through a second account that
  they had invited before.
- **Blocking back tells nothing.** `blocked_person` is answered from the caller's
  own list whatever became of the account. If it were given only for accounts that
  can be found, it would separate "blocked me" from "disabled".
- **Declining is not told and does not forbid another invitation**, so the notices
  are what is limited: one for a space, and twenty from one person.

## 18. Changed when the contract of slice 4 was written

2026-12-25, against the code with blocking and page sharing. The contract is in
`docs/api.md`, "The filter", which is now the authority.

- **Only the public site is "made public"** (7.1). A page opened by a link, also
  one for anyone, is not checked: it is read live from its space, is given to
  chosen people and listed nowhere, and has no version that could be withheld.
- **Every new version is checked where the site and GitHub Pages are built**, not
  in each writer, so no save, push, merge or offline change can be refused,
  delayed or lost. Making a page public is checked before its commit; the sharing
  route does so only when it puts the page on the site or changes its address.
- **The address and, while shown, the folder are read** as the page's text is, and
  the verdict is for them too. A public title that arrived by a pull is checked at
  the rendering; a refused one gives way to the site's `slug` (`titleWithheld`).
- **"Where" is a field, `places`**: a line of the visible text with the word's
  position, one for each word, at most 5.
- **A withheld page is checked again when the words or the setting changed**, at
  the next rendering of its space. A clean page still is not (7.3).
- **One notice for one rendering**, with a `count`: a setting can withhold
  hundreds of pages at once. The page's own share dialog says so too
  (`site.withheld`).
- **A flag of the organization's own words only goes to the organization**, also
  for a public page; built-in and site words go to the site. The entry is marked
  by a column, `report_entries.filter`, since an empty user also means a purged
  account. Its copy is the text the filter read, not the served HTML: taking a
  snapshot needs the space's lock and does not exist for a site on GitHub only.
- **`moderation.words` has routes of its own** (9.3): a list setting is sent
  whole, past the limit of a settings request, the last writer wins, and an
  organization's administrators would read the site's words. The new code
  `words_full` caps a list.
- **A username is never made from a refused name**, also where the name itself is
  not refused (single sign-on, SCIM, an administrator).
- **An organization's `slug` is checked only when the organization is made**: only
  a site administrator changes it later, and theirs is not refused.
- **Tables:** `public_pages` also gains `flags` and `flagged`, the flagged words
  of the version and those a report was sent for, so that a stop between the
  verdict and the report loses nothing; words of an organization's own alone are
  kept apart there, with its id. `space_publish` gains `title_ok`, and `flag_due`,
  which is set with a flagged title or address and emptied once it is reported.
- **"No action" is for the administrators who took it.** An organization that
  flagged a word itself and closed the report would otherwise have switched the
  site's `flag` for the same word off.
- **The built-in list starts with 30 to 80 entries a language**, fewer than 7.2
  said: a false refusal costs a person their page, and reports cover what is
  missing. **Most are only flagged**: insults and offers are quoted in novels,
  history, court rulings, police warnings and news, so only what nobody quotes is
  refused. Texts of each kind are in the tests (`testdata/pass`,
  `testdata/quoted`). Both lists are read by a person before they ship.

## 19. Changed when the contract of inviting an address was written

2026-12-25, against the code with blocking and page sharing. The contract is in
`docs/api.md`, "Inviting an address to a space" and "Invitations by mail", which are
now the authority.

- **The address is stored, not looked up.** Page sharing works this way, and its
  table was made for whole spaces too. An answer that is made without a lookup has
  nothing to tell, in its words or in its time.
- **It holds for people the caller knows.** Otherwise a member could test which of
  the others has an address. The caller's own address is the only one that is read.
- **Usernames keep their answers.** They are public ids.
- **An address and a username of one person are two rows**, and nothing compares them
  for the inviter. When the person joins, only the invitation they accepted goes;
  those to their other addresses wait on for the inviter until they end.
- **Not as owner.** A mistyped address must not get a space.
- **They end after 30 days**, unlike those by username: an address may be nobody's.
- **Limits are for each row of a batch**, not for the file. Every address costs one,
  so a list of 60 would otherwise be refused whole. A dry run spends nothing on
  addresses. `too_many_new_people` is gone.
- **The mail has no words of the inviter's** but their name: not the space's name, and
  for pages no longer the title. It goes by the site's sender, for pages too.
- **Its limits are its own**, so that no invitation holds back a password reset. They
  are silent for the inviter, so the help says to send it again the next day.
- **Refusing is for the address, by a button** in the page behind the message's link,
  and can be undone there. Only a keyed hash of the address is kept.
- **The registration's link carries no mark of an invitation**, since it may open in
  another browser. The server makes the notifications when the address is proved.
- **Known dead ends:** an address whose account is in the recycle bin gets no mail
  until the purge, and a declined invitation is not revived by "send again". The
  inviter sees an invitation that waits in both.
- **In an organization** a batch by address finds the colleague who is shown with it,
  and nobody while the organization hides addresses.
