// Copying the pages and to-dos of this device to the account (docs/design/apps.md, §6.8).
const pages = (n: number) => (n === 1 ? '1 page' : `${n} pages`)
const todos = (n: number) => (n === 1 ? '1 to-do' : `${n} to-dos`)
const were = (n: number) => (n === 1 ? 'was' : 'were')

export const copyPagesEn = {
  menu: 'Copy Pages to Your Account…',
  menuTodos: 'Copy To-dos to Your Account…',
  settingsTitle: 'Pages on this device',
  settingsHelp: 'Copy the pages and to-dos that are only on this device to your account.',
  title: 'Copy the pages on this device to your account?',
  titleBoth: 'Copy the pages and to-dos on this device to your account?',
  titleTodos: 'Copy the to-dos on this device to your account?',
  body: (n: number, spaces: string) => `${pages(n)} in ${spaces}. The originals stay on this device.`,
  bodyBoth: (n: number, spaces: string, m: number) =>
    `${pages(n)} in ${spaces}, and ${todos(m)}. The originals stay on this device.`,
  bodyTodos: (m: number) => `${todos(m)}. The originals stay on this device.`,
  spaces: (n: number) => `${n} spaces`,
  quoted: (name: string) => `“${name}”`,
  copy: 'Copy to Account',
  again: 'Copy Again',
  keep: 'Keep on This Device Only',
  cancel: 'Cancel',
  close: 'Close',
  // The window that chooses.
  chooseTitle: 'Choose What to Copy',
  choosePages: 'Copies are placed in your personal space, without history and space settings.',
  chooseBoth: 'Copies are placed in your personal space, without history, space settings and finished to-dos.',
  chooseTodos: 'Finished to-dos are not copied.',
  choose: 'What to copy',
  findSpace: 'Search spaces',
  todos: 'To-dos',
  pageCount: pages,
  todoCount: todos,
  copiedOn: (date: string) => `Last copied on ${date}`,
  // Under the entry, and at what was chosen and not sent.
  wasInterrupted: 'The last copy was interrupted',
  unfinished: 'The last copy was interrupted before it was finished.',
  interrupted: 'The last copy was interrupted. The pages are copied to a new folder.',
  todosInterrupted: 'The last copy was interrupted. To-dos that are in your account already are not copied twice.',
  partial: (space: string) => `Only some pages of “${space}” were copied. You can copy them again to a new folder.`,
  inFull: 'A space that was copied before is copied again in full, to a new folder.',
  offline: 'You are offline. Connect to the internet to copy the pages.',
  offlineTodos: 'You are offline. Connect to the internet to copy the to-dos.',
  notWritable: 'The pages cannot be copied because your personal space cannot be written to right now.',
  unread: 'The pages on this device could not be read. Try again.',
  retry: 'Try Again',
  folder: 'From this device',
  // While it goes on, and after.
  copying: 'Copying pages…',
  copyingTodos: 'Copying to-dos…',
  mayClose: 'You can close this window. Keep the app open until copying is complete.',
  sentences: (all: readonly string[]) => all.join(' '),
  done: 'Copying is complete',
  notAll: 'Not everything was copied',
  copied: (n: number) => `${pages(n)} ${were(n)} copied.`,
  copiedLess: (n: number, m: number) =>
    `${pages(n)} ${were(n)} copied. ${m === 1 ? '1 item was' : `${m} items were`} not copied.`,
  todosCopied: (n: number) => `${todos(n)} ${were(n)} copied.`,
  todosLeft: (m: number) => `${todos(m)} ${were(m)} not copied.`,
  todosFailed: 'The to-dos could not be copied. The to-dos on this device are unchanged.',
  where: (folder: string) => `The copies are in the folder “${folder}” in your personal space.`,
  open: 'Open Folder',
  show: 'Show Details',
  leftTitle: 'Not copied',
  findLeft: 'Search items',
  tooLarge: (space: string, size: string) => `“${space}” is larger than the ${size} limit and was not copied.`,
  tooMany: (space: string, n: string) => `“${space}” has more than ${n} files and was not copied.`,
  failed: 'The pages could not be copied. The pages on this device are unchanged.',
  full: 'The limit for storage or pages has been reached.',
  notCopied: (space: string) => `“${space}” was not copied.`,
  unknown: (space: string, folder: string) =>
    `It is not known whether “${space}” was copied. Look for the folder “${folder}” in your personal space before you copy it again.`,
  twice: (space: string, folder: string) =>
    `An earlier copy of “${space}” has also arrived, in the folder “${folder}”. You can delete one of the two.`,
  before: (space: string) =>
    `“${space}” was copied earlier. Changes made on this device since then are not in the copy.`,
  part: (space: string, folder: string) =>
    `An earlier, incomplete copy of “${space}” is in the folder “${folder}”. You can delete it.`,
  unsure: (space: string) => `Some attachments in “${space}” may be missing from the copy. Check the copy.`,
  doubled: (space: string, folder: string) =>
    `The connection was interrupted, and the pages of “${space}” were saved twice in the folder “${folder}”. You can delete the duplicates.`,
  notTaken: (n: number) => `${n} ${n === 1 ? 'file' : 'files'} will be left out`,
  notTakenText: (types: string) =>
    `Your personal space allows ${types}. These files are not copied and stay on this device; links to them in the copies will not open.`,
  notTakenSearch: 'Search files',
  goOn: 'Copy without these files',
  back: 'Back',
  leftOut: (space: string) => `Not copied from “${space}”`,
  more: (n: number) => (n === 1 ? '1 more item was not copied.' : `${n} more items were not copied.`),
  unsaved: (space: string) =>
    `Text in this page of “${space}” is not saved yet and is not in the copy. Open the page on this device to save it.`,
  untitled: 'Untitled page',
  todoNotCopied: 'This to-do was not copied.',
  untitledTodo: 'To-do without a title',
  leave: {
    title: 'Leave while copying?',
    text: 'Copying continues the next time you open the app in this account.',
    discard: 'Leave',
    keep: 'Keep Copying',
  },
} as const
