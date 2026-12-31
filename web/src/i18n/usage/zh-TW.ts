// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 配额和用量的文字（里程碑 3.3 第三部分）：账号里的「用量」页、管理后台的「用量」页、用户行上的每人上限、租户里的用量和总额。

export const usageZhTW = {
  quotas: { spaces: '空間', bytes: '磁碟', pages: '頁面', people: '人數' },
  noLimit: '不限',
  neverMeasured: '尚未測量',
  measuredAt: (when: string) => `最近一次測量：${when}`,
  measuredHelp: '磁碟和頁數由伺服器在後台逐個空間測量，因此會略滯後於實際情況；空間數是即時的。',
  account: {
    createRefused: (limit: number) =>
      `空間數已達上限（${limit} 個），不能再建立新的空間。可以刪除不用的空間，或請管理員調高上限。`,
  },
  readOnly: {
    // The bar at the top of a space that is read only over a quota.
    title: (quota: string, scope: string) =>
      `此空間目前為唯讀：${scope === 'tenant' ? '你所在的組織' : '其所屬使用者（第一位擁有者）'}的${quota === 'bytes' ? '磁碟' : '頁數'}已超出上限`,
    body: (used: string, limit: string) =>
      `已用 ${used}，上限 ${limit}。可以閱讀，也可以刪除頁面、資料夾和標籤，但不能儲存或新增；正在編輯的草稿會保留。`,
    ways: '可採取的措施',
    free: (quota: string) =>
      quota === 'bytes'
        ? '刪除不再需要的空間：其佔用的磁碟立即釋放。刪除頁面不會減少磁碟佔用（版本記錄保留）；附件和頁面的數字將在下一次測量後更新。'
        : '刪除不再需要的頁面或空間：頁數將在下一次測量後更新（數小時內）。',
    own: '把空間或其附件移轉到你自己的儲存：存放在那裡的資料不計入。',
    ownLink: '同步設定',
    ask: '請管理員調高上限。',
    draftKept: '此空間為唯讀：你編輯的內容儲存為草稿，不能儲存為版本。',
    draft: '唯讀：存為草稿',
    draftTitle: '空間已超出上限：編輯的內容仍會儲存為草稿，但不能儲存為版本。',
    refused: '唯讀：已存為草稿，不能儲存為版本',
  },
  admin: {
    title: '用量',
    help: '每位使用者和每個組織的用量。資料來自後台測量，讀取時不會遍歷檔案。',
    loadFailed: '無法讀取用量',
    tenants: '組織',
    people: '每位使用者',
    peopleHelp: '依磁碟用量從多到少排序。',
    peopleHelpEdit: '點選使用者名稱旁的「編輯上限」可修改其個人上限。',
    tenantFilter: '組織',
    allTenants: '所有組織',
    overOnly: '僅顯示超出上限的',
    nearOnly: '超出或接近上限的',
    noneNear: '沒有人超出或接近上限。',
    empty: '暫無使用者。',
    noneOver: '沒有人超出上限。',
    more: '載入更多',
    loading: '正在讀取…',
    over: '超出',
    overFor: (what: string) => `超出：${what}`,
    spaces: (n: number) => `${n} 個空間`,
    pages: (n: number) => `${n} 頁`,
    limit: (v: string) => `上限 ${v}`,
    tenantTotals: '總額',
    tenantPeople: (n: number) => `${n} 人`,
    tenantLine: (spaces: number, bytes: string, pages: number) => `${spaces} 個空間 · ${bytes} · ${pages} 頁`,
    editLimits: '編輯上限',
    editLimitsFor: (name: string) => `編輯 ${name} 的上限`,
  },
  own: {
    title: '此使用者自己的上限',
    help: '留空則沿用組織和網站的設定；填寫後只對此使用者生效。超過組織上限的數值只有網站管理員能設定。空間數填 0 表示不限。',
    spaces: '空間數',
    bytes: '磁碟（位元組）',
    bytesGb: '磁碟（GB）',
    pages: '頁面數',
    spacesHelp: '此使用者最多可擁有的空間數。留空則沿用組織和網站的設定；0 表示不限。',
    bytesHelp: '此使用者最多可使用的磁碟空間。留空則沿用組織和網站的設定。',
    pagesHelp: '此使用者最多可擁有的頁數。留空則沿用組織和網站的設定。',
    fileMb: '單一檔案（MB）',
    fileHelp: '此使用者可上傳或儲存的單一檔案的大小上限，最大 256 MB。留空則沿用組織和網站的設定。',
    follow: '沿用組織和網站的設定',
    save: '儲存上限',
    saving: '正在儲存…',
    saved: '已儲存',
    invalid: '請填寫範圍內的數值，或留空',
    forbidden: '只有網站管理員能為個人設定超過組織允許的上限。',
    locked: '該項已被上層鎖定，此層級不能修改。',
    restricted: '超出了上層允許的範圍。',
    failed: '無法儲存',
  },
  tenant: {
    usageTitle: '用量',
    usageHelp: '組織內所有人的總用量。',
    over: (list: string) => `超出：${list}`,
  },
  export: {
    title: '匯出用量',
    help: '每天每類用量一行：人數、空間數、磁碟、釘選佔用的磁碟、API 與 MCP 要求數、郵件和對外呼叫。日期依 UTC 計，單次最多 366 天。總量每小時更新一次，計數每分鐘寫入一次。',
    from: '從',
    to: '到',
    format: '格式',
    csv: 'CSV',
    jsonl: 'JSON Lines',
    download: '下載',
    badRange: '請選擇從起始日到結束日，一共不超過 366 天。',
  },
  invite: {
    prefilled: '管理員已為你填好下列內容，你可以修改。',
    email: (address: string) => `帳號的電子郵件：${address}`,
  },
}
