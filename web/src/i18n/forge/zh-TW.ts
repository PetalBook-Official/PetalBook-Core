// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

import type { ForgeMessages } from '../forgeTypes.ts'

export const forgeZhTW: ForgeMessages = {
  account: {
    intro: (name: string) => `連接你的 ${name} 帳號後，新增空間時可以直接同步到 ${name}，也可以把已有的空間同步過去。`,
    userAuthOff: (name: string) => `這台伺服器上暫時還不能連線個人的 ${name} 帳號。`,
    userAuthOffAdmin: '需要伺服器的公開網址（--public-url）；見管理頁的「儲存與同步」。',
    notConnected: (name: string) => `你的 ${name} 帳號還沒有連線。`,
    connect: (name: string) => `連線 ${name}`,
    connectHelp: (name: string) =>
      `將開啟 ${name}，要求它允許這台伺服器代你操作：建立同步位置，讀寫你同步的空間。你允許之後會返回此處。`,
    startFailed: (name: string) => `無法開始連線 ${name}。`,
    failed: (name: string) => `無法連上 ${name}`,
    errors: {
      denied: (name: string) => `你沒有在 ${name} 上授權。`,
      expired: () => '這次連線已逾時，或不是從此處發起的。請重試。',
      provider_error: (name: string) => `${name} 拒絕了要求，或無法連線。請重試。`,
      account_in_use: (name: string) => `這個 ${name} 帳號已連接到這台伺服器上的另一個使用者。`,
      different_account: (name: string) =>
        `有空間正在使用你之前連線的 ${name} 帳號同步。請先中斷該連線，或將這些空間改用其他認證。`,
      last_method: (name: string) =>
        `你使用關聯的 ${name} 帳號登入，且它是你唯一的登入方式。請先設定密碼或關聯另一種登入方式，或使用同一個帳號授權。`,
      unknown: () => '發生錯誤。',
    },
    usedByHelp: '透過你的這個連線同步的空間。',
    expiredBody: (name: string) =>
      `${name} 不再接受該連線（已過期或已被撤銷）。透過它同步的空間仍可閱讀；修改將暫時排隊，草稿均保留，重新連線後繼續同步。`,
    adminTitle: '這個帳號是管理員',
    adminBody: (name: string) =>
      `你的帳號是 ${name} 的管理員，因此這台伺服器為你保管的權杖在該平台上帶有管理員權限，而不只是一般帳號的權限。能夠使用這台伺服器所存權杖的人，也能使用這些權限。建議改用一般帳號連線。`,
    disconnectTitle: (name: string) => `中斷連線：${name}？`,
    disconnectNone: (name: string) => `沒有空間透過這個連線同步。如果 ${name} 允許撤銷，伺服器還會要求它撤銷授權。`,
    disconnected: (name: string) => `已中斷連線：${name}`,
    leftoverHelp: (name: string) =>
      `這些空間的建立中途失敗，但它們在 ${name} 上的位置已建立，目前為空，未刪除任何內容。請將空間同步到其中一個位置並重試，或標記為你已將其刪除。`,
  },
  admin: {
    title: '主機',
    intro:
      '已設定 OAuth 應用程式的主機：每個使用者連接一次自己的帳號後，空間即以該使用者的身分同步。每台主機對應一個應用程式，需先在主機上建立，再將它的資訊填寫在此處。',
    loadFailed: '無法讀取主機清單',
    none: '尚未設定主機。',
    add: '新增主機',
    addTitle: '新增主機',
    addHelp:
      '先在主機上建立一個 OAuth 應用程式，回呼網址使用下方顯示的地址（填寫 id 後出現），再將它的 client id 和 secret 填寫在此處。儲存之前，伺服器會先檢查這台主機。',
    typeLabel: '主機的類型',
    typeGitLab: 'GitLab（gitlab.com 或自建）',
    typeGitea: 'Gitea、Forgejo 或 Codeberg',
    id: 'Id',
    idHelp: '小寫字母、數字和「-」，最多 40 個字元，儲存後不能修改。它是回呼網址的一部分。',
    host: '主機',
    hostHelp: '主機名稱，有連接埠時一併填寫，例如 gitlab.example.com。一律使用 https。',
    name: '顯示名稱',
    nameHelp: '可選；留空則使用主機名稱。',
    clientId: 'Client ID',
    clientSecret: 'Client secret',
    secretKept: '已儲存一個 secret。僅在需要取代時才填寫。',
    secretHelp: '加密儲存，儲存後不再顯示。',
    callback: '回呼網址',
    callbackHelp: '在主機上將它設為應用程式的 redirect URI：',
    noPublicUrl: '伺服器沒有公開網址（--public-url），因此使用者暫時無法連線。',
    scopes: (list: readonly string[]) =>
      list.length > 0 ? [...list].join('、') : '不申請任何範圍：應用程式的權限範圍與使用者自己在主機上的權限相同。',
    versionLabel: '版本',
    scopesLabel: '申請的範圍',
    stateOk: '可用',
    stateDown: '不可用',
    versionUnknown: '主機在有使用者登入之前不提供自己的版本。',
    partial: '部分同步',
    partialYes: '這台主機支援部分同步。',
    partialNo: '這台主機不支援部分同步：預設不能連線其上的儲存庫；允許後，伺服器儲存完整副本。',
    partialUnknown: '尚未確定：首次有空間與它同步時會檢查。',
    usage: (spaces: number, users: number) => `${spaces} 個空間透過它同步，${users} 個使用者已連線`,
    notConfigured: '這台主機未通過上一次檢查，因此暫時無人可用。請待它恢復後重新檢查，或修改設定。',
    check: '重新檢查',
    checking: '正在檢查…',
    checked: '已向主機重新檢查',
    checkedAt: '上次檢查',
    save: '儲存',
    saving: '正在儲存…',
    saved: '主機已儲存',
    cancel: '取消',
    edit: '編輯',
    remove: '移除',
    removeTitle: (name: string) => `移除 ${name}？`,
    removeDescription: '它的設定將從伺服器上刪除。主機上不會刪除任何內容。',
    removeBlocked: (spaces: number, users: number) =>
      `${spaces} 個空間在透過它同步，${users} 個使用者已連線。請先變更這些空間的同步方式，並讓使用者中斷連線。`,
    removed: '主機已移除',
    needFields: '請填寫 id、主機、client id 和 client secret。',
    errors: {
      failed: '發生錯誤。',
      reasons: {
        host_invalid: '主機應為主機名稱，有連接埠時一併填寫，不能包含路徑和使用者名稱。',
        host_not_public: '這台主機不在公用網路位址上，這台伺服器不會連線它。',
        host_unreachable: '無法連線至這台主機，未儲存任何內容。',
        not_this_platform: '這台主機的回應與所選類型不符。',
        unsupported_version: '這個版本過舊，不支援帶 PKCE 的授權。',
        client_rejected: '主機不接受這個 client id 和 secret。',
        type_invalid: '請選一種主機。',
      },
      codes: {
        exists: '已存在 id 或主機名稱相同的主機。',
        provider_limit: '主機數量已達上限。',
        provider_in_use: '仍有空間透過它同步，或有使用者已連線。請先變更同步方式並中斷連線。',
        invalid: '填寫的內容無效。',
        host_not_allowed: '儲存設定不允許這台主機。請先在「儲存與同步」中允許它。',
      },
    },
  },
}
