# Editor and frontend

## 7. Editor

- WYSIWYG, with a `/` command menu, a formatting toolbar that pops up when text
  is selected, and a handle beside each block to move it.
- Supported: headings, bold, italic, strikethrough, inline code, links,
  bulleted/numbered/task lists, quotes, code blocks (with language
  highlighting), tables, images, attachments, horizontal rules, footnotes, math
  formulas (`$…$` and `$$…$$`, drawn with KaTeX and edited as source, see 7.4).
- Images: paste, drag in, or click to upload; alt text can be filled in.
- People who know Markdown can type it directly: `#`, `-`, `1)`, `- [ ]`, `>`, `> [!NOTE]`, `[words](address)`, `[^1]`,
  `***both***`, and `| a | b |` with Enter for a table. Backspace right after gives the typed text back.
- **Links**: when the cursor is in a link, a small popover appears, where you can
  change the address, change the text, open it, or remove the link. It appears for
  a cursor that was put there (a press, the keyboard), with the focus in the text;
  not as a page is opened or scrolled, nor under a pointer that passes.
- **The editing bar** (where it is goes by the size of the window: 8.6) has the
  tools in one order: `+`; undo, redo; text style; bold, italic, strikethrough,
  code, link; the three lists, outdent, indent; table, picture, code block,
  quote, divider; link to a page, file, formula, formula block, footnote,
  today's date; clear formatting. Where they do not all fit, they leave one at a
  time, the least used first (date, footnote, the formulas, file, page, clearing,
  the blocks, the lists, move down and up, then link, code, strikethrough, redo,
  italic, bold, undo, text style), and are in the "…" menu in the same order; `+`
  never leaves, and no button is ever cut. A wider row never has less in it. Where
  all fit with room to spare, some say what they are beside their icon, a step at
  a time: table and picture; file and formula; page, footnote and date; then code
  block, quote, divider and formula block. "…" is always at the end, with Move up,
  Move down, Duplicate and Delete. In a table, the table tool is the table menu
  (rows, columns, alignment). Pictures are uploaded compressed or as they are by
  the `/` menu's two image items ("Image", "Image, original size"); the choice is
  remembered and is also in the panel of a selected image and in the settings.
  While an on-screen keyboard is up, the bar's menus do not take the focus, so
  it stays up.
- **The `/` menu**: typing `/` at the start of a block or after a space (or `、`
  at the start of a block, which is what a Chinese input method writes for the
  key; after `、` only letters and digits filter, so `、表` stays text) opens a list at the cursor of what the block can be turned into (text,
  headings 1 to 4, bulleted, numbered and task lists, quote, code block) and what
  can be inserted (table, divider, image, file, link to a page, footnote, today's
  date as plain text `YYYY-MM-DD`). What is typed after the slash narrows it: by
  the name in either language, pinyin or its initials, the English word or the
  Markdown token (`bt`, `标题`, `h1` and `#` all find heading 1). Up and down move,
  Enter or Tab chooses, Esc closes (the typed text stays). A choice takes the
  typed text away and does its work as one step of Undo; an item that cannot be
  done there leaves the typed text alone, and what the line already is (its
  heading level, the list or quote it is in) is not listed. In a table cell only
  the inline items are listed, and those buttons are off there too. It does not
  open in code, and while an input method is
  composing it neither opens nor takes keys; once open it follows the letters
  composed after the slash.
  The `+` of a bar opens the same list and writes nothing: no slash, so nothing
  of an open menu is saved, and one that is closed leaves the text and the undo
  history as they were. What is typed from there on narrows the list, and stays
  when it is closed; Backspace with nothing typed closes it.
- **The handle beside a block** (a mouse or trackpad; not on a touch screen): on
  the first line of the block under the pointer, a `+` that adds a block below
  and opens the menu in it (closed with nothing typed, the block goes again), and
  a grip. The grip opens the block's menu
  (turn into, duplicate, move up, move down, delete) and drags the block: a block
  of the page only between the blocks of the page, a list item only between list
  items, with a line where it will land. Ctrl or Command with Shift and the up or
  down arrow move the block with the cursor, and Ctrl or Command with `/` opens its
  menu (on a touch screen with a keyboard of its own too, beside the block with
  the cursor). A move swaps with the neighbor in the same list or page and never
  takes an item out of its list; moving the only item of a list takes the list
  with it. Lists are never merged by a move: two lists left side by side stay
  two lists, as they were in the file, each with its own first number. A drag
  carries the block under a type of its own only, so no other field takes a copy
  of it as text. Every action is one step of Undo. A footnote's definition has no
  handle, and what is in a quote or a table is moved with it.
- **Tables**: add row, add column, delete row, delete column, delete table, set
  column alignment, all from the menu next to the cell. A cell holds only inline
  content (paragraphs of text, marks, links, images, line breaks, footnote
  references), because a Markdown cell is one line: the editor's schema keeps
  lists, headings, quotes, code blocks and rules out of a cell, so typing `- `,
  `# ` or `---`, a list shortcut or a pasted list in a cell leaves the text as
  text (pasted blocks become their text), and the page can always be saved. A Markdown table must
  have exactly one header row, the first row, so the header row cannot be turned
  off; after the header row is deleted, the next row automatically becomes the
  header. Merged cells are not supported.

### 7.0 Three editing modes

Each document can be switched at its top right; the default is WYSIWYG, and the
choice is remembered per user:

1. **WYSIWYG**: the default, and no need to know Markdown.
2. **Markdown source**: edit the text of the whole file directly, including the
   header fields. This is the fallback: content that the editor cannot handle or
   displays wrongly can always be fixed here. It uses a code editor with
   Markdown highlighting (CodeMirror).
3. **Side by side**: source on the left, WYSIWYG on the right, both editable,
   synchronized with each other, with linked scrolling.

Rules:

- What is typed in the source is kept as is, and what is saved is the text you
  wrote.
- Once a change is made from the WYSIWYG side, the body is rewritten into a
  uniform style: the content does not change, but, for example, a `*` list
  becomes `-`, and the separator row of a table is normalized. This happens once
  and is stable afterwards.
- When the header in the source is broken (not valid YAML, `id` deleted), you
  cannot switch back to WYSIWYG; the UI points out which line, and you switch
  after fixing it.
- For large documents in side-by-side mode, synchronization must be debounced (a
  50,000-character document takes about half a second to convert once).
- Features that Markdown cannot express are not provided, to guarantee a
  lossless round trip of the file.
- Phase 2: `[[link]]` to other pages, stored by ID, displaying the title.

### 7.1 Conclusions of the round-trip validation (2026-11-21)

The validation code and full results are in `spikes/markdown-roundtrip/`.

- The editor uses Tiptap, but reading and writing Markdown does not use the
  official extension; we implement "editor document ↔ mdast ↔ Markdown text"
  ourselves on top of remark.
- Of the 116 cases, the official extension passed only 75: bold next to Chinese
  punctuation is lost, a `#` or `-` at the start of a line is not escaped, and an
  image address that contains spaces is written wrongly. The in-house conversion
  layer passed 113. Of the remaining 3, 2 are spaces at the edge of bold being
  moved outside the bold, which the eye cannot see; 1 is a bare URL in the body
  that becomes a link when reopened, which is a visible change, and must be fixed
  by writing bare URLs as `<URL>`.
- The conversion layer handles only the body. The file header has to be cut off
  first and parsed separately, and that part is not written yet.
- Syntax that has no corresponding form in the editor is rewritten once on read:
  a reference-style link becomes an inline link, and a task item inside an
  ordered list becomes unordered.
- Emphasis next to Chinese punctuation uses `remark-cjk-friendly`. This is not
  standard CommonMark: viewing the original file directly on the GitHub web page
  will show the asterisks. Every place in this project that renders Markdown
  (editor, server, public publishing) must use the same rules.
- Content it does not understand is not lost: raw HTML is kept as is as a
  non-editable block; footnotes have a dedicated node.
- On save, things that are invisible and cannot be stored are dropped: spaces and
  line breaks at the end of a paragraph, heading or cell, spaces at the start of a
  cell, and empty paragraphs at the end of the document. Full-width spaces are
  kept.
- Conventional forms: a hard line break uses a trailing backslash, an empty
  paragraph is written as a `<br>` on its own line, tables get no column
  alignment padding, a single `~` is not strikethrough, and underline is not
  provided.
- Performance: 5,000 characters take 74 ms to read in and 20 ms to write out;
  50,000 characters take about 0.5 seconds to read in. Autosave must be debounced,
  with a longest wait: 1.5 seconds after the last edit, and 5 seconds after the
  first one not yet stored, or 20 times the last store's work when that is more
  (at most 30 seconds). Writing out 200,000 characters takes about 0.5 seconds;
  a store does it once and does not read in the draft stored before it. The page's
  file is read in once, at the first store that compares with it, and not again
  until it changes.

### 7.2 Conclusions of the browser measurements (2026-11-21)

Tested in the browser with real keyboard events and paste
(`spikes/markdown-roundtrip/browser/`): typing shortcut syntax, keyboard
shortcuts and rich-text paste all work, and at every step "write out and read
back" is identical. The real implementation has to add three things:

- Write our own input rule for emphasis. Tiptap's built-in one requires a space
  or the start of the line before `**`, and does not fire when a Chinese
  character follows right after.
- A custom plain-text paste: a single line break becomes a line break within the
  paragraph, and only a blank line starts a new paragraph. The default behavior
  turns every line into a paragraph, and lines of a poem or text split into lines
  get broken apart.
- When pasting Markdown source, parse it into formatted content with the
  conversion layer.

### 7.3 Server-side rendering (2026-11-21)

The server renders Markdown with goldmark plus the `goldmark-cjk-friendly`
extension. Comparing the frontend and Go rendering of the 116 Markdown documents
the editor actually wrote, 114 are identical; without the extension it is 106,
and the mismatches are mainly emphasis next to Chinese punctuation. See
`spikes/render-parity/` for details.

The remaining 2 have to be fixed in the conversion layer: when bold and italic
partly overlap, use `_` for italic, to avoid the ambiguity of four asterisks in a
row; and bare URLs in the body are always written as `<URL>`. This comparison test
has to go into CI.

Not yet verified: a full-volume round trip of real texts (the tests use written
samples; this waits until content is imported).
Composition input with Chinese input methods is also not yet verified: automated
tests do not go through an input method, and a real person has to try a pinyin
input method in the lists, tables and inline code of the test page.

### 7.4 Math formulas

Verified before any drawing was built, and the first round trip was not clean:
a formula was plain text to the converter, so Markdown's escape rules ran inside
it (`x\,y` came back `x,y`, `\{` lost its backslash, `*` and `_` gained
escapes), and `\$5` came back `$5`. So the converter reads `$…$` and `$$…$$` as
nodes of their own (`web/src/markdown/math.ts`) and writes the text between the
dollar signs back as it was, byte for byte; the round-trip tests are in
`web/src/markdown/math.roundtrip.test.ts`.

- A single `$` opens a formula only before a non-space, closes it only after a
  non-space and before a non-digit (the rule of Pandoc and of the common Markdown
  math extensions), so `$5 and $6` is text. `\$` is a dollar sign and is kept as
  `\$` (a mark on the text, so it is not confused with a price written bare).
  A `$$…$$` formula may hold anything but `$$`.
- Block form: `$$` on a line, the lines of the formula, `$$` on a line. Two
  dollar signs at the start of a line in ordinary text are written escaped, and
  text the editor holds that would read as a formula is written with its
  opening dollar sign escaped. A formula that holds two dollar signs has a
  longer fence, from three.
- Two dollar signs with a text after them (`$$\begin{aligned}`) open a formula of
  the paragraph when others close it there. They open a block only up to a line
  of dollar signs in the same paragraph, and a fence of three or more opens one
  only when such a line follows; what nothing closes is text. So no formula takes
  in the rest of a page.
- In a table cell a bar is written with a backslash before it, which belongs to
  the table and not to the formula or the code: `$\\|x\\|$` in a cell is the norm
  `\|x\|`. A bar with a backslash before it never ends a cell, however many there
  are (`web/src/markdown/tableBars.ts`), as on GitHub and on the published page.
- The editor draws a formula with KaTeX (bundled, loaded when the first formula is
  shown, no network) and opens its source on a click or Enter; a formula that does
  not draw shows its source and the reason. KaTeX runs with `trust` off.
- The server does not draw: `PlainText` (excerpts, the text searched) leaves
  formulas as written, and the anchor of a heading with a formula is made from
  the formula's source on both sides.
- The published page and the HTML export read formulas by the same rules
  (`engine/publish/math.go`), with one exception: two dollar signs with a text
  after them never open a block there, so where a line of dollar signs alone
  closes them, that line opens the block.
- The published page reads blocks up to 100 deep (a list and its item are two),
  2000 marks of bold, italics or strikethrough and 100 open brackets in a
  paragraph, 2000 footnotes in a page, 5000 definitions of links in a row and
  tables whose short rows are filled up with about 200,000 cells
  (`internal/mdparse`); what is beyond is shown as text. The engine reads the
  links and headings of a page with the same parser. A page given to somebody
  who does not have its space is given empty when it is beyond a limit that can
  hide the address of a link.
- Not done: the engine's search for links does not read formulas as nodes (a link
  written inside a formula is still found as a link).

## 8. Frontend

### 8.1 Technology

React, Vite, Tailwind, shadcn components, TanStack Query, react-router, cmdk,
consistent with Rackbook; the shell and the i18n mechanism are copied over.
refine is not used (it serves table-style admin back ends, and is of no use
here). The UI supports Chinese and English from the first phase.

### 8.2 Layout

- **Left column**: space switcher, quick capture, search (⌘K),
  inbox/recent/favorites, folder tree, tags. Can be collapsed. It starts open from
  1024 px, and on a touch screen from 900 px where the window is more than 480 px
  high; below that, and from 768 px, it starts collapsed. What a person chooses is
  kept in the browser and wins.
- **Middle**: folder view or the editor.
- **Right column** (expanded on demand): properties, outline, backlinks, version
  history.
- **A page of settings** (`components/settings/SettingsParts`) is headings and
  rows of "name, then the control", grouped by the room between them: no rule
  under a heading and none between rows. A section of one field has no heading
  of its own, and on a phone the list the bar is named after shows only how many
  it lists. A line in view under a name or a heading is for what can lose data,
  touch other people or cannot be undone, and for how things stand now (why a
  control is locked); what else the name and the value do not say is in a "?"
  beside the name, and what they do say is not written. A "?" is for what a
  person could not guess and would get wrong, so that a phone's screen has no
  more than about three of them. What is off shows its
  switch and nothing of what it would set. The Save of a field or a form is there
  only with a change (motion.md). An account that is not connected is its name
  and "Connect"; what connecting takes is in the dialog that opens. What is long
  and for few (how to connect an MCP client) is folded away behind its name.
  Blocked people are a part of Security, the groups one administers of
  Organizations, and the home page's text of General: each is there for who may
  have it, and its old address (`/settings/blocked`, `/settings/groups`,
  `/settings/home`) leads to it.
- **What depends on a switch, a role or an ability** (a feature of the site or an
  organization, a permission, what the server or the shell can do, the state of the
  account) has three states: unknown, on, off (`lib/known.ts`, `lib/features.tsx`).
  Unknown is not shown, and nothing stands in for it: nothing is ever there first and
  then gone. The last answer is remembered by person, and by organization or space,
  and is used at once at the next opening, in a browser too; the server is asked
  beside it, and only a real change alters something, with the usual motion, never in
  an open menu and never at or above the row under the pointer. A remembered answer
  decides what is drawn and nothing else: the server refuses what is not allowed any
  more, and where an address leads waits for the server's own answer. Only true and
  false are kept, no names, addresses or contents; they go at a sign-out and when
  another person signs in, and a view as a person and a place without an account have
  none. A field that an answer leaves out can still mean "allowed" (an older server);
  that is not the same as no answer yet. A test (`lib/knownGuard.test.ts`) looks for
  defaults that mix the two up.

### 8.3 Page editing

- At the top is the title, below it a line for the subtitle (shown as a light
  placeholder when empty, and shown by default for the text type), then the tags
  and type properties, then the body.
- The body has a limited width, with line height and letter spacing tuned for
  reading Chinese; two body fonts are offered, sans-serif and serif.
- What stands apart from the text (code, raw HTML, a table, a formula, a diagram, a quote, a
  paragraph with a picture) has the same space above and below it (0.9em of the text), on a
  phone as on a wide window, and wherever a page is shown: editing, reading, a shared page,
  the history and in print. (A quote and a cell end with what stands last in them, and after a
  list within a task there is the space between the tasks as well.)
- The save state is one icon beside the page's title in the top bar: in the title's
  capsule on a phone, after the path on a wider window, at the start of a peek's
  actions, and there while the history is open. A cloud is a server, a laptop this
  computer; the shape, not the color, tells offline from a failure. Offline is only a
  server that cannot be reached: any 5xx answer is a failure. It is said also when
  nothing is unsaved, in place of the label at the bottom of the window
  ([connection.md](connection.md)). What another try can
  change is tried again by itself ([storage-and-sync.md](storage-and-sync.md), 4.4),
  and the sentence says so, with "Try now". For the first 10 seconds or so that is no
  news: the icon says "on its way", unless this device could not keep the text. A try
  is shown only when it takes longer than 0.6 seconds. A press says the
  state in one sentence, with "Try again" or "Resolve…" where there is something to
  do, and leaves the keyboard up. A screen reader hears a failure or a conflict as it
  comes and the save after it, not autosaves and not the tries. A state shows for a
  second at least, so that typing does not make it flicker.
- A version that was asked for and given up, because the text went on, is a message at
  the bottom, "Version not saved" with "Try again", above the bar of tools
  ([storage-and-sync.md](storage-and-sync.md), 4.4).
- That others' changes were merged into the text is said there too, never by a notice
  over the text: another icon, and in one sentence who changed the page: the newest
  person by name, with how many there are when there are several, or that it was the
  person's own change made elsewhere. A
  screen reader hears each merge once. It goes when it has been read, or after 30
  seconds in which it could be seen; a failure or a conflict comes before it, and what
  that hid has not been read. Merges that come before the first was read are said
  together.
- The names are those the answer to the save gives ("Who made the merged changes",
  [../api.md](../api.md)), and nothing else is asked: the history can have any name.
  With any doubt there is no name, only the sentence.
- Focus mode: hide the side columns and leave only the text.

### 8.4 Folder view

- **List**: title, subtitle, tags, updated time.
- **Cards**: suited to short texts; they show `《Title》｜Subtitle` and the body
  directly, many entries can be read in one screen, and the effect is close to
  that Notion page now.
- **Table**: available for a folder bound to a type; the columns are the type's
  properties, it can be filtered and sorted, and enums and dates can be edited
  directly in the cell (reusing Rackbook's approach).
- **Reading in sequence** (phase 2): lay a folder or a series out in order as one
  long article, like leafing through a collection.
- **Board** (phase 2): columns by some enum property, for example status or
  series, and dragging changes the value.
- **Timeline/calendar** (later): laid out by creation date, suited to diaries and
  quick notes.
- **Gallery** (later): uses the first image in a page as the cover.

A view is just a combination of "filter, sort, group, display mode"; the same set
of pages can have several saved views, and the configuration is written in
`space.yml`. Tag pages and search results can use these display modes too.

### 8.5 Quick capture

On any page, a shortcut key or a button pops up a small input box; what is
written goes into the inbox, to be sorted later. On a phone it is New,
the middle entry of the bar at the bottom ([apps.md §7.6](apps.md#76-the-bar-at-the-bottom-of-a-phone)).

### 8.6 Phone

Single column. The left column becomes a drawer, with navigation and quick
capture at the bottom.

Activity and Me have no top bar here: the bar at the bottom says which of them
is open, and they begin under the system's status. Their name is a heading for
screen readers only. "Mark all as read" is a button at the end of the row of
filters. Home's title is its greeting; which space it is, the capsule at the start
of the bar says, and switches from there (apps.md §7.6).

While editing with the on-screen keyboard up (the editor has the focus and the
visible height is more than 120 px less than the window's), the editor's page is
laid out inside what the keyboard leaves in view, and nothing of it is placed by
script while the page scrolls. Its shell (the top bar, the page, and a last row
for the tools) is fixed to the top of the layout viewport and is exactly as tall
as the visual viewport: a CSS variable, `--vvh`, written only when that height
changes (the keyboard opening or closing, the phone turning), never on a scroll.
The page scrolls in a scroller of its own inside the shell (`overscroll-behavior:
contain`), and the bar is the shell's last row, in the normal flow, so the
browser's own scrolling moves nothing of it. The document does not scroll
meanwhile (`html[data-keyboard-shell]` hides its overflow); iOS still pans the
visual viewport to show the cursor as the keyboard opens, and a pan is put back
at once on the viewport's scroll event, the only thing done on a scroll. What
was on the screen stays where it was when the shell comes and goes. All of it is
let go the moment the keyboard closes, the editor loses the focus, the page
becomes read-only or is left. The viewport meta does not ask Chrome on Android to
resize the page for the keyboard (`interactive-widget=resizes-content`): the
keyboard is recognized by the visual viewport being smaller than the window,
which that would hide, every page would be laid out again on each keyboard, and
the shell does not need it.

While the keyboard moves, nothing of the text is cut early (`lib/keyboardMove.ts`,
`keyboardShell.ts`). The shell is laid out down to the window's end for so long, with
the text going on under the bar and the keyboard, and takes its final height when the
keyboard rests, in one step in which nothing on the screen changes place. The bar
hangs below the shell's end meanwhile, beside the flow (`data-bar-out`), and one transform
takes it up with the keyboard, from behind its upper edge, and down again. The line with
the cursor is a part of that movement, and moves only where the keyboard would cover it, to
8 px above the bar. So there are two layouts for a movement and none within it.

**One owner, one end, one clock.** `go` in `keyboardShell.ts` alone says where the text and
the bar will be. Whatever comes on the way (another height of the bar, which grows by the
safe area as the keyboard goes; a cursor put elsewhere; a bar that was to stay and goes)
only gives them another end, from where they are seen, on what is left of the same curve.
`keyboardTravel.ts` takes them there: a script places them in each frame, with the
keyboard's time and curve. An animation of the browser's is not used for it: its time runs on
while the page is busy, and a phone's page is busy for 65 to 225 ms just as the keyboard begins to move, so the first
frame after that was half of the way further. Here a pause of any length counts as one
ordinary frame (17 ms), and the way goes on from what was drawn last and ends that much later.
Nothing is made up for: a leap is seen, a bar that comes a little after the keyboard is not.
Only where every frame is slow does a frame come to count for more, little by little and for
34 ms at most. Nothing goes back, and no frame takes more of the way than the curve has for
its time. Whoever takes the bar or the shell away at the end waits until all of the way was
drawn (`whenStill` in `lib/keyboardMove.ts`).

**The page is behind the bar and the keyboard before they go.** The page hears late that the
keyboard goes, and draws late, so the bar cannot keep to its edge. What the keyboard leaves
free is therefore the page itself: the text is laid out down to the window's end as the finger
comes down on the bar's button, or as the focus goes, and at the latest with the message. The
bar has no ground then (`data-text-below`): what it has of its own fades in 150 ms, and the
capsule glides down over the text. The fade (`--bar-fade`) goes by the clock of the way: a
transition of the browser's ran out in the frames that a phone did not draw, and was a cut.
Below the last line there is the page's own ground.

**The bar is never behind the keyboard as that goes.** It has further to go, by its own height,
and on the same curve it was up to 38 px behind the keyboard's edge. So it rides on that edge until
96 % of the keyboard's way is gone, and from there keeps the speed it has, for the last 70 px: it gets
slower all the way, and neither stops nor starts anew. It is gone some 0.12 s after the keyboard.
Nor does it begin before the keyboard: where the page knows first that this goes, the bar waits for
the app's message, 100 ms at most. A bar that stays at the bottom has less far to go than the keyboard, and
goes on the keyboard's curve.

As the keyboard goes, the text stays where it is, and does not return to where it was
before the keyboard came: the person may have written or scrolled since, and reads on
there. Only a page at its end goes down, as far as there is text. In an app the movement is known from the shell's event
`keyboard` as it begins ([apps.md §7.8](apps.md#78-the-edges-of-the-window)). A browser says one thing at
some moment of it, the final height: the bar then takes 250 ms from there. As the
focus goes to nothing, which is before the keyboard does, the room behind it is laid
out already. With less motion the bar is at its place at once, and the text is still
cut only at the end.

A bar that goes with the keyboard stays below the shell's end when it is down. It is taken away when the keyboard is down, before the
shell or with it, and the box of the text must not grow by the bar for that moment: a page
at its end was scrolled back by the bar's height in one step. Such a page goes that much
further with the keyboard instead. Where the bar was to stay and the focus goes only on the
way down, both go the rest of the way with it. In an app with less motion the text stands
still until the keyboard is down, and goes in one step then.

In an app a field that is left for nothing that is typed in (the bar's own button, or a
press beside the text; the focus may then be on the page's `<main>`) sets the keyboard
going for the page at once: it is taken to go as it moved last, by the shell's word, and the message corrects that. Without a message or a resize
within 300 ms, or with the focus in a field again, it is back. Where the system closes
the keyboard, the page hears of it a frame or two late, and what shows is the text under the
bar (above). As the keyboard comes up, there is ground of the bar's color below it, as deep as
the keyboard will be, and 320 px at least. On the way up the bar begins
50 ms after the message, because the keyboard does, and on the way down by the time in the
message where the shell gives one. For another field of the page, as the title, the
keyboard stays, and the bar goes down behind it by itself.

The page has 50 ms for all it does at the message, on a phone that is slower than a
computer. What takes the time is the style of the whole text, worked out anew for each
size that is asked for after something was written on the root. So:

- `go` in `keyboardShell.ts` reads all it needs, then writes everything at once, then reads
  where the line with the cursor has come to. The sizes of the window are read once for a
  message (`lib/keyboardMove.ts`).
- What is drawn anew as a keyboard comes asks the page for no size: whether a bar is scrolled
  under, how far a strip fades, where the pill of a choice lies and how far a popover keeps
  from the edges are asked when that changes, or by an observer, which answers when the page is
  laid out anyway. The panels over a selection, a link and an image give the editor the same
  functions each time: a new one is a transaction for each panel and each time.
- In an app the bar above the keyboard is made ahead (`useBarAhead` in `barPlace.ts`): one
  second after the page was opened, or the last bar went, hidden and as wide as it will be,
  with its tools chosen. A new one is made for each keyboard. Not while a keyboard may be on
  its way.
- Where a frame still comes late, everything goes on from where it was seen (above). The bars
  at the top begin with the first frame, by the same clock.
- The browser does not anchor the scroller where the bars at the top go (`overflow-anchor`
  in `bars.css`): it scrolled by the room that takes their place, in one step.

A field that takes the focus is scrolled clear of the format bar at the top as well as of
the keyboard: on a phone on its side that bar would lie over the title.

A list that a field opens stands whole between the bars at the top and the keyboard, and
goes with the keyboard as that changes its height:

- **The tags, the sources, the choice of an organization** (`lib/listRoom.ts`). The field says
  how high its list is (`data-list-room`), and is scrolled so far up that both fit. The list
  opens above the field where only there is room for three rows, and scrolls inside. Where
  three rows of 44 px do not fit, as on a phone on its side, its rows are 32 px high
  (`data-tight`). On a page without the editor the bar at the top goes for as long, where
  less than 300 px are left.
- **At the cursor** (`[[`, and `/` on a tablet; `atCursor.ts`). Below the line or above it, clear of the bars. Where
  neither side has three rows, the line is scrolled to the top and the list reaches down to
  the keyboard, over the bar above it, as that bar's sheets do.
- **A popover with a field** (the language of a block of code; `ui/floatingGap.ts`) is moved into
  what is in view, over its button or the bars if need be: the field is in the popover.
- **The search in a menu.** On a phone the menu is a sheet, which has the height for itself: the
  line about the page at its end goes, and in a low window the name at its top.

While a transform moves the text (`data-text-moving` on the shell) the cursor is not
drawn, which the system would go on drawing where the text was.

Whatever is typed into has text of 16 px or more on a touch screen, by one rule
(`fields.css`): iOS zooms the page in for a smaller one as it takes the focus, and not
out again. What counts is the element with the focus, so code and tables in the text
keep their size, and the source view has 16 px as a whole. `fields.test.ts` finds a new
field that goes round the rule. The viewport meta does not forbid zooming.

The source view is laid out in the same way, but its text is scrolled to the cursor by
the browser: the source measures where its cursor is while it moves, and a transform
would put it wrong.

While the app is in the background nothing moves, and the keyboard counts as it was
before (`lib/keyboardMove.ts`): the system takes it away and brings it back, and the
page would jump on the return as if it opened. What comes in the second after the return
is taken over in one step ([apps.md §7.8](apps.md#78-the-edges-of-the-window)).

In an app on a phone or a tablet a page that can be written in scrolls in a box of
its own from the moment it is opened (`ownScroll.ts`), and not only over the
keyboard. There the page is laid out inside what the keyboard leaves for each of its
fields, the title and the tags as well as the text, for nothing else would show them. The change from the document to the box is seen: WebKit's scroll view
follows a scroll by script a frame or two late, and for so long the bars at the top
are painted as far away as the page was scrolled. What it costs: a tap on the
system's status does not go to the top of such a page. Pages that can only be read
and the history scroll with the document. The place is kept for Back and Forward; a
reload begins at the top. A browser keeps the change, for its own bars fold away only
as the document scrolls: there the bars can still be off for a frame or two as the
keyboard comes and goes on a page that is scrolled, and by the pan of iOS for as long
as Safari takes to give it back.

`web/scripts/keyboard-frames.js` logs where the bars, the text, the line with the cursor
and a blank strip are in each frame, in any browser and on a device; it is in no build.

Where the editing bar is goes by the size of the window, not the kind of device
(`barPlace.ts`):

- **768 px wide and 600 px tall or more** (the height without the keyboard): at the
  top of the page, and it stays there when the keyboard comes and goes. 600 leaves
  five lines of text for keyboards up to about 390 px; measured in Chromium with a
  faked keyboard, 11 whole lines at 1280x800 (keyboard 330) and 7 at 951x669
  (keyboard 340).
- **Narrower or lower, with the keyboard up**: above the keyboard, in the shell's
  last row.
- **A touch screen under 768 px** has no format bar at the top at all. The bar above
  the keyboard is there for as long as the page is written in. It comes with the
  keyboard. In a browser, where none comes within 0.8 s (the phone has a keyboard of its own), it
  comes up at the bottom. An app that lists the event `keyboard` is waited for instead, since the
  first keyboard after its start may take 2 s: there the bar comes up at the bottom at once where the
  app says that a keyboard is connected (`keyboard.hardware`), 0.8 s after it
  said that nothing is covered, at once with a key that is not on the screen, or after 4 s
  without a word. It is over the safe area then, and stays there when
  the keyboard on the screen is put away; the shell is then as tall as the window.
- A window of a computer made narrow has the format bar at the top.

The page is laid out inside what the keyboard leaves wherever the bar is. When the
window changes size (turned, split, folded) the bar moves; the text, the cursor
and the focus stay, menus of the bar that goes close, and the link box stays.

Where the keyboard leaves less than 300 px, as on a phone held sideways, the top bar
goes away while the page is written in, and the format bar at the top with it. They slide
and fade out as the keyboard comes and back in as it goes, in its time and curve
(`--keyboard-ms`, `--keyboard-ease` and `--keyboard-delay` on the root, `windowEdges.ts`;
the transitions are in `index.css` and `bars.css`); with less motion they are there or not.
The text stays where it is on the screen, and nothing is scrolled for it: the scroller gets
the room that the top bar had, and keeps as much free at the start of the page. On the way
back the bars are shown (`data-bars-back`) before the page is laid out without the keyboard,
at the place they have then. (The panes of the source fill the height and have no such room:
they are scrolled by it.) "Not saved", a failed save and a conflict are then
said in a small mark at the top right corner (below the format bar where that is
at the top); the connection is said at the bottom as
always.

Above the keyboard, a bar under 480 px of its own width is one row that is swiped
sideways, with a fade: `+`, bold, italic, strikethrough, code, link, outdent,
indent, Move up, Move down, undo, redo, clear formatting. A wider one has the
tools in the shared order, leaving one at a time as at the top; what has left is in the sheet of "…", in a group "More" (the text style,
lists, quote and code block are in "Turn into" already). Either way every tool is
in the row or in one of the two sheets, and at the end are "…" and "Done", which
puts the keyboard away. Both rows are one Tab stop with arrows, Home and End. To
a finger a button of the bar is a box of 44 px, here as at the top, and two
buttons are 8 px apart as drawn (`bars.css`): at the top with 2 px between the
boxes, above the keyboard with the boxes touching. There they all stand in one capsule
like those at the top, but 48 px high with icons of 20 px, 8 px from the
window's sides, and with no line in it: `+` at the start in a filled
circle, the tools, and at the end "…" and the button that puts the keyboard away. Both
ends stay where they are while the tools between them are swiped, and the tools fade
out before them, which says that the row goes on.

A sheet comes up from the bottom over the row: `+` (or a typed `/`) lists what can
be inserted, "…" has the actions of the block with the cursor, which is outlined
meanwhile (duplicate, delete, "More", "Table", "Turn into"). In a table the table
tool opens it. A press on a sheet does its work and closes it; so do its close
button, a tap outside, Escape and the cursor leaving the block. Delete is one tap,
and Undo takes it back. A move is told to assistive technology. Text selected over
several blocks is turned as a whole, as the format bar does. None of this is a
dialog: that would take the focus and the keyboard would go, so the buttons keep
the focus in the text (a button that gets it anyway gives it straight back), and
typing goes on filtering the `/` list. The line with the cursor stays in view: typing, the arrow keys and the block's
moves stop below the format bar at the top and above the bar at the bottom (the
editor's scroll margin and the scroller's scroll padding), and the cursor is
brought back into view when the scroller gets shorter under it (the keyboard
opening, the list opening, the phone turning).
There is no hover handle, no long press and no drag on a touch screen: Move up
and Move down in the bar do the same work. The empty line says "Type / or tap
+". From the first phase it is made an installable PWA (installable only;
the web keeps no offline copies: offline use is for the native apps, see
the server's phase 4 milestone document).

**Putting the keyboard away** (`lib/keyboardAway.ts`) is the same for every field,
and holds only for touches while a field has the focus and the on-screen keyboard is
up; with a mouse or a hardware keyboard nothing changes. The keyboard is known by what it
covers of the page (`data-keyboard`, `windowEdges.ts`), not by the page being lower than
it was, which a window made lower is too. The bar at the bottom of a phone goes away for
a field by the same sign, or while the editor is laid out for a keyboard.

- A tap on an empty place puts it away and does nothing else: a dialog, a sheet or a
  popover stays open, and the next tap closes it. What can be pressed acts with the
  first tap. It is known by its element, its role or its pointer cursor; anything else
  that takes a tap says so with `data-pressable`.
- Dragging the page or a list up or down puts it away. In the text of a page and in its
  source scrolling keeps it. A field that scrolls itself keeps it as well. Suggestions
  that are scrolled take the focus from their field, so they stay open, with what was
  typed.
- The field only loses the focus, as with the system's Done: a composition ends with
  what it shows, and nothing is sent.
- A field of several lines (`components/ui/multi-line.tsx`, in every `Textarea`) has the
  editor's "Hide keyboard" button in its corner while the keyboard is up. On a touch
  screen its text keeps that room free at all times, so no line breaks anew.

A shell has nothing to do for this. On iOS `keyboardDismissMode` stays at `.none`: the
web view's scroll view knows neither the boxes that scroll inside the page nor the
editor, which keeps its keyboard. A shell adds no tap recognizer of its own. Back on
Android puts the keyboard away and leaves the focus; a tap is an ordinary one then.

### 8.7 History and diff highlighting

The goal is an experience like Google Docs version history: someone who does not
know Markdown can see at a glance what was changed.

- The **version list** is in the right column, grouped by day, showing the time
  and the editor. A version is one commit. A version can be given a name (for
  example "First draft", "Submission version"), and named versions are shown at
  the top.
- **The diff is marked directly on the formatted body**: added text has a green
  background, deleted text is red with a strikethrough, and stays in place. It is
  not a code-style comparison in two side-by-side columns.
- **Compared by character**. First blocks (paragraphs, headings, list items) are
  aligned, and unchanged blocks are shown as they are; inside a changed block, the
  comparison is by word and character. Chinese word segmentation uses the
  browser's built-in `Intl.Segmenter`.
- **Format changes are marked too**: modifications with no text change, such as
  just adding bold, are shown with an underline of another color.
- **Blocks that changed as a whole** (new, gone, moved, or of another kind such as a
  heading of another level) have a straight line beside them, all lines at one place left of
  the text however deep the block stands (`components/history/ChangeBars`). Each line ends a
  little before its block does, so that two blocks one under the other have two lines, and
  the line of an outer block makes room for one further in. What moved
  stands only where it is now and is one change. What a block was before is said where the
  mouse rests on it or on its line, and to a screen reader, never in words on the page. One
  line above names the kinds of changes that are there.
- **Code** is compared by lines inside its one frame: only the changed lines have a
  background. When no line stayed, or the language changed, the old block and the new one
  are shown, each with its background. Raw HTML stands in the same frame.
- **Changes to header fields** (title, subtitle, tags, status) are listed
  separately above the body.
- **Images and tables**: when an image is replaced, the old and the new are shown
  side by side; tables are colored by cell.
- By default it compares with the previous version, and any two versions can also
  be chosen. It can be switched to a line-by-line comparison of the raw Markdown,
  for people used to reading text.
- **What has not been sent from a device** is compared in the same way with the last known
  version of the server, in the window that lists it and in the questions that would delete
  it (`components/device/ChangeView`, `GET /device/api/copies/{space}/unsent/item`). It is
  for a short look, so it says less than the history: whole words are marked and not letters,
  with a green background or struck through in red alone, and only the lines for another
  format and for what moved are named above. Only the
  blocks next to a change are shown, the others are one line that opens them. There is no
  legend, the raw Markdown is a quiet button at the foot, and the buttons to the next change
  are there only when there is more than is seen at once. A page that is all new or deleted
  is shown as it is, with a line that says so.
- **Restoring** to a version produces a new commit and does not rewrite history.
- **In shared spaces, a different color per editor.** When the versions from the
  earlier one (exclusive) up to the later one (inclusive) were made by more than
  one person, the versions in between are read (at most 30, three requests at a
  time, canceled when the selection changes; each is parsed once while the panel
  is open) and compared one after another on the document tree. Each character is
  followed through the steps, so every inserted span is attributed to the editor
  of the version that inserted it and every deleted span to the editor who
  deleted it; a span changed several times keeps its last editor, and one that was
  added and removed again in between does not appear. The A to B comparison itself
  is unchanged: its added and deleted spans only gain a tint of the editor's
  color (the green underline and the strike-through stay, and so does a
  formatting change, which is not attributed). The colors are the twelve of the
  default avatars, chosen from the person's id when the space's member list gives
  it (the history carries only the name on the commit, so the name stands in
  otherwise), and two editors of one comparison never share one. A legend lists
  the editors with what each added and removed; pressing one shows only that
  editor's changes and limits the jump between changes to them. Hovering a span,
  tapping it or jumping to it says who and when, and a screen reader hears it.
  Over 30 versions, or when a version cannot be read, the comparison is shown
  without colors and the panel says so; a range by one person looks as before.
  The comparison across versions is worked out one step per idle moment, so typing
  stays smooth.

In implementation, the Markdown of the two versions is each converted into an
editor document, the comparison is done on the document tree, and the result is
rendered with a read-only editor plus highlight decorations. The comparison is
computed in the browser on demand, only when the history panel is opened and a
version is selected; the server only provides the version list and the file
contents of a given version.

### 8.8 The bars on a touch screen

On a touch screen (`pointer: coarse`), whatever its size, the bars at the top have
no lines and no boxes: what can be pressed floats over the page, and the page fades
out under it. A computer keeps its lines and its bordered buttons. All of it is one
stylesheet, `web/src/bars.css`.

- **Three parts.** The way back or the button of the sidebar, the title, and the
  buttons at the end. Under 768 px, touched or not, a document (its
  source and history too) and a folder have Back alone at the start: no path anywhere
  and no button of the sidebar. Every other page that no button of the bar at the
  bottom leads to has Back as well (`isInnerPath`). The name comes beside Back, on a touch screen in a
  capsule of its own, once the big title has gone under the bar; folders and every
  list have their name over the list for that (under 768 px), and home its greeting.
  Nothing stands in the middle of the bar. A wide touch screen has the sidebar's
  button, Back and the path. All that floats in the bar is 44 px high. A button alone
  is a circle of that. Buttons that belong together share one capsule (`BarGroup`),
  each in 44 px of it and 4 px at the ends, with no border or ground of their own. The
  bell is a circle, and shares a capsule with the downloads where there are any. The
  save state is an icon in the title's capsule (8.3). With large text on a phone a
  round button takes no more than 12 % of the screen's width, and 44 px at least. The
  main action of a list ("New page") keeps its color, with round ends. Icons are 20 px
  and tap areas 44 px.
- **What is selected.** One of several in a capsule (`BarChoice`: a list's views, a
  document's editing modes) has a pill under it: 36 px high, as wide as its place of
  46 px, round at the ends, 4 px inside the capsule. On a change it slides there in
  200 ms and can turn on its way; with less motion, and when the buttons themselves
  move (words, the text's size, folding) or none was chosen before, it is simply
  there. Its color is the capsule's with about 13 % of the theme's primary color in it,
  22 % on a dark page, less where a theme's icon would be under 3:1 against it (one
  variable, `--bar-pill-tint`). The icon is in the theme's color with bolder lines. A
  switch of its own (the star, solid when set) has no ground, and "…" is never under
  the pill. With the system's colors the pill is gone and the chosen button has the
  system's color for it. On a phone a list's views are two buttons, and one button
  with a menu only where they do not fit.
- **The format bar**, where it is at the top (8.6), is a capsule of 48 px, with icons of 20 px as above the keyboard, in a strip
  of its own, 12 px from the sides and 4 px from what is above and below; its "…"
  is at the end. A narrow touch screen has none. Where nothing can be written there
  is no strip.
- **Ground.** On a light page the page's own, with a hair line and two soft shadows.
  On a dark page a lighter one (oklch 0.26 with the plain theme; other themes mix it
  from their own colors), as a shadow alone lifts nothing there.
- **The fade.** The page goes on under the top bar, under its buttons and its title, and
  fades on the way: hidden behind the system's status, nearly so behind the title, and
  clear 18 px below the bar. So nothing is cut off at an edge. The settings do the same
  with a scroller of their own (`data-under-bar`, `bars.css`), which keeps the bar's height
  free above its contents. A row with nothing under it (another bar stands there) keeps
  its ground and fades over 24 px below it. The fade is there only while something has
  scrolled under the bar, and comes and goes in 200 ms.
  The same fade is under every other head that stays while something scrolls below it: the
  title of a dialog, a question or a sheet, the search field over a list of actions, the tabs
  in a dialog, and for a mouse the row at the top of the history. It begins where what
  scrolls begins: a search field, a line of help or a form may stand between the two. What
  has an edge of its own (a text field, a framed list, one column of two) has no fade. It is
  written once (`pb-fade-under`, `motion.css`; `useFadeUnder`, `lib/scrolledUnder`): a
  window has it from its `DialogHeader`, `SheetHeader` or `PanelHead`, and a field or some
  words that stay over a list from an `OverList`. A test finds a window with none of them. At
  the other end a box that scrolls by itself fades out where there is more below (`ScrollDown`,
  `ui/scroll-down`; `both` where nothing over it fades), as the `DialogBody` does, and a foot that
  stays over what scrolls is a `LayerFoot`. The fade shrinks with the last of the way, so what comes
  last is whole. A test finds a box that is cut instead.
- **Folding** is the same as anywhere (`topBarFold`), by the room the bar has and not by
  the device. First the words of the buttons go. Then the buttons used least go into the
  "…" menu: a document's links, reminder and history. Then the reading and editing
  switch becomes one button, and last "Save version" and "Share" go into the menu. The star, that
  one button, "…" and Back always stay, and the title is cut with an ellipsis. Home has no "…" menu, and its bar leaves room for "Share" at
every width and size of text.
- **The path** (from 768 px) never cuts a name to a few letters. The bar folds for
  the current folder's name first. Where the names still do not all fit, the levels
  in the middle go into "…", then all above the current folder, which stands whole;
  where even that does not fit no path is drawn, only Back, and a screen reader
  still has it.

- **The search on a phone** (under 768 px, touched or not) has the same shapes. The
  field is a capsule of 44 px, 8 px from the top and 12 px from the side, with 14 px
  inside at its ends. The ground of the capsules is the dialog's own with a little of
  the text's color (`--dialog-capsule`): in several dark themes the muted ground is the
  dialog's. The button that closes is a circle of 44 px
  beside it, 8 px away, as Back is. The choice between this space and all spaces is
  round, frame and chosen part, and the filters and the sort are capsules of 32 px with
  no border. No line lies under any of them. With large text the field grows and the
  choice takes a second line.
- **A filter of the search that is on** has the ground of what is chosen in a bar
  (`--bar-pill`) and icons in the theme's color, at every width. Its value and the
  button that clears it are one chip.
- **The keys of the search** (move, open, close) are said at its bottom where a mouse is
  the first input. On a touch screen that bar is not there, and the way to all the
  results ends the list.
- **The administration on a phone** has one button at the top left: on a page opened
  from a list (a person, an organization, a plan) it is Back, to that list, and
  everywhere else it opens the sections. Back is a step in the history where the list
  is right before the page and its tabs, so the list is as far down as it was; else the
  list takes the page's place. Where the list is, is noted for the page's entry in the
  history and kept for the tab, so a trip to a space or a reload does not lose it. A
  second press while the first is on its way does nothing. From 768 px on, and in a window with Back and Forward of
  its own, the way back is a row over the page.

- **A list of the administration** (people, the members of an organization,
  organizations, plans) keeps what it shows in its entry of the history, so Back and a
  reload find it as it was left. The filters and the order are in the address, where a
  value that does not exist is as if it were not there. The words of the search and the
  cursors of the pages are in the entry's state, together, and never in the address:
  words may be a name or an email, and the server's cursor for an order by name has the
  name of the last row. So a copied link opens the first page, with no words. A change
  replaces the entry: nothing typed or chosen is a step in the history.

- **A shared page shown alone** (by its link, or `/shared/…`) has the same bar: the
  logo, the product's name, one capsule with the save state (where the page may be
  edited), language and theme, and the way on ("Open PetalBook" or "Sign in"). With a
  mouse they are the bordered buttons of any top bar. A narrow bar gives up the name
  first, then writes "Open" for "Open PetalBook", then shows an icon alone; the logo
  keeps its size. The fade is the bar's, or that of a strip of tools under it. Somebody
  who may only read the page is told "View only", with an eye, beside the day it
  changed; a page that may be edited says nothing there.

- **With the system's own colors** (`forced-colors`) shadows and fades are gone: the
  capsules have an outline, the bars their lines, and what is on has the system's
  color for it.

### 8.9 What can be selected, and links in an app

The interface's own words (titles of pages of the app, labels, hints, rows, empty states) cannot be selected, on any
screen. What can: what somebody wrote (a page and its title, a version, a report, an
announcement, the rules), every field, and a value that is there to be copied (code, a `dd`, an address,
the number of an error); with a mouse also the cells of a table. The rule is in the
base layer of `index.css`; a text it does not know says `select-text` itself.

In an app a link to one of its own places shows neither the system's preview nor its
address when it is held, and is not dragged out (`lib/ownLinks.ts`, `data-app` on
`<html>`). A link that leaves the app, and every link in a browser, behaves as the
system has it.
