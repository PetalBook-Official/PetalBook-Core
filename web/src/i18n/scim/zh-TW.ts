// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 组织的 SCIM 自动同步（docs/api.md，“Identity additions”，“SCIM 2.0”）：开关、地址，以及身份提供方（Entra ID、Okta）用来创建和移除成员与组的令牌。

export const scimZhTW = {
  tab: '自動同步',
  title: 'SCIM 自動同步',
  help: '允許身分提供者（Microsoft Entra ID、Okta）自動建立和移除這個組織的成員與群組。被同步的人僅作為組織成員，帳號仍歸其本人所有；在此處移除成員也不會刪除帳號。在身分提供者中停用某人後，其在組織中的成員身分將立即暫停。',
  loadFailed: '無法讀取這個組織的自動同步設定',
  enable: {
    label: '允許 SCIM 自動同步',
    help: '關閉時，身分提供者會被拒絕，權杖也不起作用。',
    on: 'SCIM 自動同步已開啟。',
    off: 'SCIM 自動同步已關閉。',
    failed: '無法修改這項設定。',
  },
  endpoint: {
    title: '需填入身分提供者的地址',
    label: 'SCIM 基底網址',
    help: '在 Entra ID 中填入「租戶 URL」，在 Okta 中填入 SCIM 連線器的基底網址；下方的權杖填入金鑰權杖（Bearer token）。',
  },
  sync: {
    last: (when: string) => `身分提供者最近一次要求：${when}`,
    never: '身分提供者尚未發起過要求。',
  },
  tokens: {
    title: '權杖',
    help: '每個權杖僅供一個身分提供者連線代表這個組織操作。權杖只在建立時顯示一次，伺服器只儲存其指紋；如果遺失，請撤銷後重新建立。',
    empty: '尚無權杖。',
    prefix: '字首',
    by: (name: string) => `${name} 建立`,
    created: (when: string) => `建立於 ${when}`,
    used: (when: string) => `最近使用 ${when}`,
    unused: '從未使用',
    revoke: '撤銷',
    revokeLabel: (name: string) => `撤銷權杖 ${name}`,
    revokeTitle: (name: string) => `撤銷權杖 ${name}？`,
    revokeBody: '使用該權杖的身分提供者將立即被拒絕，不能再建立或移除成員和群組。',
    revoked: (name: string) => `已撤銷 ${name}。`,
    cancel: '取消',
    full: (max: number) => `每個組織最多可有 ${max} 個權杖。請先撤銷一個，再建立新的。`,
  },
  make: {
    label: '名稱',
    placeholder: 'Entra ID',
    help: '權杖只在建立後顯示一次。',
    made: (name: string) => `已建立權杖 ${name}。`,
    submit: '建立權杖',
    making: '正在建立……',
    failed: '無法建立權杖。',
  },
  fresh: {
    title: (name: string) => `權杖 ${name}`,
    help: '請立即複製，之後將不再顯示。',
    label: '權杖',
    done: '完成',
  },
  failed: '操作失敗，請重試。',
}
