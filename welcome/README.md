# Welcome pages

The default welcome pages: ten short pages that teach PetalBook by doing, in
Chinese and in English. Each page opens with one line on what it teaches, has a
few short sections and a "Try it" checklist, and ends with a link to the next
page. `zh-TW/` is written from `zh-CN/`: change the Simplified page and run
`node welcome/zh-tw.mjs`.

```
welcome/
  zh-CN/   ten pages, Chinese (zh-CN)
  zh-TW/   the same ten pages, Traditional Chinese (generated)
  en-US/   the same ten pages, English (en-US, US spelling)
```

Each file is a page exactly as a space stores it: a `---` header with a fixed
`id` (ten Crockford base32 characters), `title`, `created` and sometimes `tags`,
then the Markdown body. The file name is the title. Links between the pages are
ordinary relative Markdown links with the target's id in the title position,
for example `[Writing basics](Writing%20basics.md "6HFGWVYBWF")`, so they keep
working however the pages are moved or renamed. The pages carry no attachments
and are far below the template caps (200 pages, 50 MiB). Each language uses
ids of its own, so they can sit in one space without clashing.

## Loading them as a template

The template is an ordinary shared space (see "Welcome pages" in
`docs/api.md`). Put one language's files at the top level of that space's Git
repository, so that the ids and links are kept as written, and let the space
pick them up: commit and push them to the space's remote, or write them into the
repository of a space you run yourself. Then, as an administrator, choose the
space under Administration, Welcome pages (the setting `welcome.space`).

Each new account then gets a copy in the "Getting started" folder of its
personal space, or "开始使用" when its language is Chinese. The setting names one
space, so the language of the pages given to people is chosen by the space
chosen: use the `en-US/` files for an English site and the `zh-CN/` files for a
Chinese one.

The pages describe the interface as it is: when a label or a shortcut changes,
change the page in both languages. Page order inside the folder is not stored;
every page links to the next one, and the first page lists them all.
