// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 组织自己的地址（docs/api.md，“组织自己的地址”）：站点给的地址、自己的域名、指向服务器的 CNAME、证明用的 TXT 记录。

export const hostsZhTW = {
  tab: '網址',
  title: '網址',
  help: '組織可以有自己的網址：網站分配的地址，或組織自己的網域。將網域指向伺服器，再發布一則 DNS 記錄以證明該網域歸組織管理。驗證通過之前，該地址不會生效。',
  loadFailed: '無法讀取這個組織的網址',
  slug: {
    badge: '由網站提供',
    help: '網站為每個組織分配的地址，不能在此修改。',
  },
  own: '自己的網域',
  empty: '尚未新增自己的網域。',
  add: {
    label: '網域',
    placeholder: 'docs.example.com',
    title: '新增網域',
    help: '新增後，請依頁面上的說明設定 DNS。',
    submit: '新增',
    adding: '正在新增…',
    added: (host: string) => `已新增 ${host}。請先按下方說明設定 DNS，再點選「立即檢查」。`,
    full: (max: number) => `每個組織最多可有 ${max} 個自己的網域。要新增新的網域，請先刪除一個。`,
  },
  states: {
    unverified: '未驗證',
    verified: '已驗證',
    missing: (since: string) => `記錄缺少，自 ${since}`,
  },
  open: (host: string) => `開啟 ${host}`,
  dns: {
    title: '設定 DNS',
    cname: (host: string, target: string) => `先讓 ${host} 指向伺服器：新增一則 CNAME 記錄，值為 ${target}。`,
    cnameNone: (host: string) => `先讓 ${host} 指向伺服器（CNAME 或 A 記錄，地址請向伺服器的營運者詢問）。`,
    txt: '再發布一則 TXT 記錄，證明該網域歸組織管理：',
    txtName: '名稱',
    txtValue: '內容',
    shownOnce: '驗證碼只在此處顯示一次，之後不會再顯示。請立即複製。',
    notShown: '驗證碼只在新增時顯示一次，現在不再顯示。記錄的名稱是：',
    lostCode: '如果驗證碼遺失或已過期，請刪除該網域後重新新增。',
    valid: (when: string) => `驗證碼有效至 ${when}`,
    expired: '驗證碼已過期。請刪除該網域後重新新增，以獲得新的驗證碼。',
  },
  check: {
    tooSoon: '剛剛檢查過，請稍後重試。',
    verified: (host: string) => `${host} 已驗證。`,
  },
  remove: {
    label: (host: string) => `刪除 ${host}`,
    action: '刪除',
    title: (host: string) => `刪除 ${host}？`,
    body: '該地址及其檢查記錄將被刪除。以後如需使用，須重新新增並驗證。',
    verifiedBody: '該網域已驗證：刪除後將立即停止工作，透過該地址登入和存取的使用者將無法進入此組織。',
    done: (host: string) => `已刪除 ${host}`,
  },
  failed: '操作未成功',
}
