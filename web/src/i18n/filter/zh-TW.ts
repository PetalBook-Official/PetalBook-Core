// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

import type { FilterMessages } from '../filterTypes.ts'

export const filterZhTW: FilterMessages = {
  refused: {
    title: '無法公開此頁面',
    open: '開啟頁面',
    sentence: (words) =>
      words ? `此內容無法公開，其中包含：${words}。請修改後重試。` : '此內容無法公開，請修改後重試。',
    contactLead: (words) =>
      words
        ? `此內容無法公開，其中包含：${words}。請修改後重試；如認為判斷有誤，請聯絡 `
        : '此內容無法公開。請修改後重試；如認為判斷有誤，請聯絡 ',
    contactTail: '。',
    join: '、',
    fields: { title: '標題', slug: '地址', folder: '資料夾', body: '內文' },
    place: (field) => `${field}：`,
    marked: '不允許的字詞：',
  },
  withheld: {
    title: '未公開顯示',
    help: '這些頁面的最新版本包含不允許的字詞。不會用較早的版本代替顯示。',
    contains: (words) => `包含：${words}`,
    atPage: (words) => `目前未公開顯示。最新版本包含：${words}。`,
    publicTitle: (words) => `此標題未顯示，其中包含：${words}。目前以公開名稱代替。`,
    checkAgain: '重新檢查',
    stop: '取消公開',
    shown: '頁面已重新公開顯示。',
    checkFailed: '無法檢查此頁面',
    actions: (page) => `對「${page}」的操作`,
    search: '搜尋頁面',
    none: '沒有相符的頁面。',
    viewAll: (n) => `檢視全部 ${n} 個`,
    more: (n) => `另有 ${n} 個頁面未在此列出。`,
  },
  words: {
    tab: '字詞篩選',
    mode: {
      refuse: '含有拒絕詞的文字無法公開。',
      flag: '含有字詞清單中字詞的文字照常公開，同時新開一件檢舉。',
      off: '字詞篩選已關閉，不檢查任何文字。',
    },
    setting: '變更設定',
    builtin: (n) => `內建字詞清單包含 ${n} 個字詞。`,
    site: (n) => `全網站的 ${n} 個字詞在此同樣生效。`,
    lists: '字詞清單',
    list: { refuse: '拒絕公開', flag: '公開並檢舉', allow: '始終允許' },
    help: {
      refuse: '含有這些字詞的文字無法公開。',
      flag: '含有這些字詞的文字照常公開，同時新開一件檢舉。',
      allow: '位於這些字詞內部的相符不計入。',
    },
    counted: (label, n) => `${label} ${n}`,
    empty: '此字詞清單中還沒有字詞。',
    search: '搜尋字詞',
    none: '沒有相符的字詞。',
    viewAll: (n) => `檢視全部 ${n} 個`,
    actions: (word) => `對「${word}」的操作`,
    moveTo: (list) => `移到「${list}」`,
    remove: '移除',
    removed: (word) => `已移除「${word}」`,
    moved: (word, list) => `已將「${word}」移到「${list}」`,
    undo: '復原',
    loadFailed: '無法載入字詞',
    changeFailed: '無法變更字詞清單',
    add: '新增字詞',
    addTitle: '新增字詞',
    addHelp: '每行一個字詞或片語。',
    listLabel: '字詞清單',
    wordsLabel: '字詞',
    typed: (n) => `${n} 個字詞`,
    submit: '新增',
    cancel: '取消',
    added: (n, moved, present) =>
      [
        `已新增 ${n} 個字詞`,
        moved > 0 ? `${moved} 個從其他字詞清單移入` : '',
        present > 0 ? `${present} 個原已存在` : '',
      ]
        .filter(Boolean)
        .join('，'),
    skipped: (n) => `${n} 個字詞未新增：`,
    reason: { short: '太短', long: '太長', characters: '沒有文字或數字' },
    tooMany: (n) => `一次最多新增 ${n} 個字詞。`,
    reporter: '字詞篩選器',
  },
}
