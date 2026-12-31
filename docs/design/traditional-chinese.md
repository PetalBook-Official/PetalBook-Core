# Traditional Chinese

Traditional Chinese (`zh-TW`) is one language with Taiwan's words (軟體, 設定, 檔案, 登入). Readers in Hong Kong and Macao get it too. Its texts are **written by a tool from the Simplified ones** and committed; nothing is converted while the app runs, and nothing a person wrote is ever converted.

## After a change of a zh-CN text

```sh
cd web
npm ci   # once
npm run zh-tw -- src src/lib/navEntries.json ../client/push/texts
npm run zh-tw -- --report src   # words the list does not decide; add them to dev/zhTw/words.txt and run again
```

Commit the zh-CN and the zh-TW files together. `web/dev/zhTw/current.test.ts` fails when that was forgotten, and with `--check` the tool names the files.

The same after merging a branch that added texts: merge, run the tool, commit. A conflict in a `zh-TW` file is settled by running the tool, never by hand.

The Go texts and the welcome pages have their own commands; `make zh-tw-check` fails when one was forgotten.

```sh
node web/dev/zhTw/cli.ts engine   # texts_zh_cn.go, beside each a texts_zh_tw.go
node welcome/zh-tw.mjs            # welcome/zh-TW: file names and links too, with page ids of its own
```

Chinese in a Go file lives in a `texts_zh_cn.go`, under names that end in `ZhCN`. The server does the same (`make zh-tw` there) and takes the welcome pages as copies.

## Changing a wording

Never change a `zh-TW` text: the next run would take it back. Add a line to `web/dev/zhTw/words.txt`. The longest entry wins, so an exception is a longer piece of the sentence, or the whole of it; `key: ` before it keeps it to the texts of that key.

One thing has one word: 復原 is Undo, 還原 brings a text or a file back, 恢復 is what goes on again by itself (a connection, the sync). An app is ended (結束); a page, a space or an organization is left (離開). A shorter entry inside a longer word can leave a word twice (全螢幕幕); `current.test.ts` looks for that, and for Simplified characters.

## A new file of texts

1. Write `i18n/<name>/zh-CN.ts` with `export const <name>ZhCN`, as the others are, and run the tool.
2. Add `export * from './<name>/zh-TW.ts'` to `i18n/zhTWTexts.ts`.
3. Choose with `pick({ 'en-US': …, 'zh-CN': …, 'zh-TW': zhTW.<name>ZhTW })`.

A choice that knows two languages only does not compile, or fails `current.test.ts`, which also lists the few places that name two on purpose.

## What is downloaded

English and Simplified Chinese are in the app's own files. The Traditional texts are one file that only their readers get: the first script of the page (`web/src/boot.ts`) reads it before the app starts, because the texts are chosen as the modules load. If it does not come, the page is in Simplified Chinese. A test holds every import of it to the places that load it on demand. (The five words of `navEntries.json`, which the apps read too, are the exception.)

## Which languages lead to it

`zh-TW`, `zh-HK`, `zh-MO` and any `zh-Hant`; `zh`, `zh-CN`, `zh-SG` and `zh-Hans` are Simplified ("Languages" in [the API](../api.md)). A missing text is looked for in `zh-TW`, `zh-CN`, then the default language and `en-US`.

The greeting of the home page leaves out the national day and children's day: they are other dates in Taiwan. Fonts with Taiwan's forms of the characters come first where the page is `lang="zh-TW"`.

## Where Simplified Chinese still shows

Names of the daily-text services (一言, 今日诗词, 扇贝每日一句, 金山词霸每日一句) and what those services send.

## Other repositories

`node <core>/web/dev/zhTw/cli.ts [--check] FILE|DIR…` works from any folder; the head of that file says which kinds of file it reads. Markdown is not among them.
