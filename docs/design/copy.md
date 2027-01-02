[中文](copy.zh-CN.md)

# Interface copy

The rules every string in the web app follows, in English (`en-US`) and in Chinese (`zh-CN`). New strings follow them; a string that is touched is brought in line.

## Register

- Neutral and precise, the tone of a product manual. No colloquial fillers, no jokes, no exclamation marks.
- Address the reader as "you" (zh: 你). Do not mix forms of address.
- Say what happens, then what the reader can do. One idea per sentence.
- Describe the system's actions in the passive or with the product as the subject ("The file is deleted after 7 days"), not as if it acts by itself ("it deletes itself").

## Numbers that come from a setting

- Never write a value that a setting decides as a fixed or vague number ("a few days", "30 days"). Render the value the server answers: "Kept for 7 days, then deleted."
- When the reader may change the setting, add a link to it: "Change this in Settings → Exports." When they may not, show the value only.
- Limits that are not settings (fixed by the product) may be written as numbers, from the constant in code, not typed into the string.

## Terms

One word for one thing, the same in every screen. The terms below are fixed; a new term is added here before it is used.

| Concept | en-US | zh-CN |
| --- | --- | --- |
| A person's sign-in | account | 账号 |
| A person in the console list | user | 用户 |
| Group of users | group | 组 |
| Tenant | organization | 组织 |
| Space | space | 空间 |
| Letting others open a space or a page | share | 分享 |
| Giving a page, its text or its files to another app through the system | send | 发送 |
| The page as a file or as text, without later changes (beside the link to it) | copy | 副本 |
| What people beside the members may do in a space or a page | general access | 常规访问权限 |
| A file or archive of a folder or a space, also one made in the background; the policy on taking copies | export | 导出 |
| Which files may be added to a page (`attachments.types`) | allowed attachment types | 允许的附件类型 |
| What a page can show by itself: pictures, audio, video, PDF, plain text | what a page can show | 页面可显示的类型 |
| Recycle bin | recycle bin | 回收站 |
| A person's own place for things to take to another device | drop area | 中转站 |
| Stopping a person from reaching oneself | block | 屏蔽 |
| What waits for a person to accept before they are in a space or a page | invitation | 邀请 |
| Site administrator | site administrator | 站点管理员 |
| Organization administrator | organization administrator | 组织管理员 |
| Passkey (sign-in by device) | passkey | 通行密钥 |
| To-do (a person's own item with a time to be reminded) | to-do | 待办 |
| Reminder of a to-do | reminder | 提醒 |
| Telling the administrators about content or a person | report | 举报 |
| What may not be published or shared | content rules | 内容规则 |
| An entry the site's administrators put in the menus of the app or at the foot of pages | link | 链接 |
| The menu with a person's name at the foot of the sidebar | account menu | 账号菜单 |
| Where people reach the administrators (`legal.contact`) | contact address | 联系方式 |
| What the home page shows each day, its sources and its settings (the same name everywhere; 每日一句 is kept only as a word the search finds, and in the names of the services) | daily text | 每日文案 |
| What an administrator does when closing a report | action ("take action") | 措施（「采取措施」） |
| Closing a report without an action | no action | 不采取措施 |
| A report past its time | overdue | 已超时 |
| Stopping the deletion of a report | hold | 保留 |
| A decision that was withdrawn | overturned | 已撤销 |
| Taking public pages offline | take down | 下线 |
| What is kept of the reported content | copy | 副本 |
| Typed text that is on this device and not on the server | not sent | 未发出 |
| Anybody else who has signed in on this device, never said by name | other accounts | 其他账号 |
| Having a whole space on this device, to use without a connection | keep on this device | 保存在此设备上 |

## Form

- Buttons and menu items: a verb phrase, sentence case ("Add member").
- Menu items: "…" ends an item that needs more input or a choice before it is done: it opens a dialog, sheet, panel or file picker, or asks first ("Delete…", "Rename…"). None for an item that acts at once, only shows information (version history, help), goes to a page or a folder, or opens a sub-menu. One character "…", never three dots, no space before it; a dialog's title never has it.
- Settings opens a page, so its item has none ("Settings", "Space settings"). Only on a Mac, whose own rules ask for them there, it is "Settings…"; never on Windows, Linux, a phone or a tablet, nor in a browser on one of them (`settingsItem` in `web/src/i18n/menuWords.ts`).
- Buttons: only the items of a menu have "…". A button that is not one has none, whether it stands in a bar or on a page, also where a menu has the same words: the top bar's button is "Share", the item of the page's menu is "Share…" (`onButton` in `menuWords.ts`). `web/src/i18n/menuEllipsis.test.ts` lists the menu items, where a new one is added, and checks every button. What is under way ("Saving…") keeps it.
- States: a short adjective or participle ("Queued", "Being made", "Ready", "Failed"); zh: 排队中, 生成中, 已就绪, 失败.
- Errors: what went wrong, then what to do. No blame, no "oops".
- Confirmations: the question names the object ("Delete this export?"); the body says what cannot be undone.
- zh: full-width punctuation (，。：；？「」), a space between Chinese and Latin text or numbers ("保留 7 天"), no trailing 吧/啦/哦/呢. A name an administrator chose follows the same rule inside a Chinese sentence: spaces around a Latin name (通过 GitHub 继续), none around a Chinese one (通过示例单点登录继续).
- en: American spelling, the serial comma, straight quotes in code, curly quotes in prose.

## Exceptions

Greeting lines on the home page are allowed a warmer tone, still without slang.
