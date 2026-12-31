// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// Moving a space to another organization, and merging an organization into another (docs/api.md, "Moving spaces and
// organizations"): the two dialogs of the administration.

import { withName } from '../spacing.ts'

export const tenantMovesZhTW = {
  quotas: { people: '人數', spaces: '空間數', bytes: '儲存空間', pages: '頁面數' } as Record<string, string>,
  errors: {
    forbidden: '只有網站管理員，或同時管理這兩個組織的管理員，才能執行此操作。',
    siteOnly: '只有網站管理員可以合併組織。',
    invalid: '填寫的內容有誤，請檢查目標和擁有者。',
    notFound: '找不到該空間或組織，可能已被處理。',
    conflict: '目前無法執行此操作，請稍後重試。',
    quota: (what: string, used: string, limit: string) => `超出目標組織的配額：${what}已用 ${used}，上限 ${limit}。`,
    failed: '操作未成功。',
    attachmentsNotAllowed: '目標組織不允許附件儲存在目前位置。請先將附件遷回 PetalBook 伺服器。',
    attachmentsUnreachable:
      '附件所在的儲存庫在目標組織中無法存取。請先將附件遷回 PetalBook 伺服器，或將空間移轉至 PetalBook 伺服器。',
  },
  space: {
    action: '移轉到其他組織…',
    title: (name: string) => `移轉「${name}」`,
    help: '空間保留原來的 ID，連結和書籤仍然有效。不在目標組織中的成員將失去存取權限，群組的授權將被移除；此後適用目標組織的設定和配額。',
    target: '目標',
    choose: '選擇一個組織…',
    personal: '個人空間',
    noTargets: '沒有其他組織可以移入。',
    loadTargetsFailed: '無法讀取組織清單',
    owner: '新的擁有者',
    ownerRequired: '必須指定：現有的擁有者都不會保留。請選擇目標組織中的一位成員作為擁有者。',
    ownerOptional: '可不選。選擇後，所選的目標組織成員將成為空間的擁有者。',
    ownerMark: '必填',
    plan: '移轉的影響',
    checking: '正在檢查移轉的影響…',
    checkFailed: '無法檢查此次移轉',
    removedTitle: (n: number) => `${n} 人將失去存取權限`,
    removedMore: (n: number) => `另有 ${n} 人`,
    removedNone: '沒有人會失去存取權限。',
    kept: (n: number) => `${n} 人保留存取權限。`,
    groupsTitle: (n: number) => `${n} 個群組的授權將被移除`,
    groupsNone: '沒有需要移除的群組授權。',
    storageMove: (from: string, to: string, size: string) => `儲存位置將隨之移轉：${from} → ${to}（${size}）。`,
    storageBlocked: (from: string, to: string) => `此空間的儲存位置目前無法從${from}移轉到${to}，移轉無法開始。`,
    storageStay: '儲存位置不變。',
    attachments: (files: number, size: string) => `附件 ${files} 個（${size}），儲存位置不變。`,
    attachmentsBlocked:
      '目標組織不允許附件儲存在目前位置，或無法存取附件所在的儲存庫，移轉無法開始。請先將附件遷回 PetalBook 伺服器，或將空間移轉至 PetalBook 伺服器。',
    quotaOk: '目標組織的配額足夠。',
    quotaOver: (what: string, used: string, limit: string) =>
      `超出目標組織的配額：${what}已用 ${used}，上限 ${limit}。`,
    publishingOff: '公開發布將被關閉，已推送的檔案將被撤下。',
    confirm: '移轉',
    starting: '正在開始…',
    close: '關閉',
    cancel: '取消',
    startFailed: '無法開始移轉',
    done: '移轉完成。',
    roles: { owner: '擁有者', editor: '編輯', viewer: '檢視' } as Record<string, string>,
    storagePlaces: { tenant: '組織的儲存', server: '這台伺服器', site: '網站儲存', own: '自己的遠端' } as Record<
      string,
      string
    >,
  },
  merge: {
    action: '合併',
    title: (name: string) => `將「${name}」合併到另一個組織`,
    help: '成員、群組和空間都將移入目標組織。合併後，此組織將被停用並放入資源回收筒，保留期滿後清除。',
    target: '合併到',
    choose: '選擇一個組織…',
    noTargets: '沒有其他組織可以合併。',
    loadTargetsFailed: '無法讀取組織清單',
    plan: '合併的影響',
    checking: '正在檢查合併的影響…',
    checkFailed: '無法檢查此次合併',
    people: (total: number, both: number, raised: number) =>
      `${total} 位成員將移入；其中 ${both} 位已在目標組織中，${raised} 位的角色將提升（取兩邊較高的角色）。`,
    groups: (total: number, renamed: number) =>
      renamed > 0 ? `${total} 個群組將移入，其中 ${renamed} 個重名，將加上後綴。` : `${total} 個群組將移入。`,
    spaces: (total: number, size: string, pages: number) =>
      `${total} 個空間將移入（${size}，${pages} 頁），連同其成員。`,
    openEnds: (n: number, org: string) => withName(`${n} 個空間將不再對`, org, '開放。'),
    ended: (invitations: number, requests: number) => `${invitations} 個邀請和 ${requests} 個加入申請將結束。`,
    quotaOk: '目標組織的總配額足夠。',
    blockers: (n: number) => `${n} 個空間無法隨組織移入，合併無法開始`,
    blockersHelp: '請先將附件無法移入的空間的附件遷回 PetalBook 伺服器，或將空間移轉至 PetalBook 伺服器。',
    blockersOwn: '已存放在自己儲存庫中的空間，請先由其管理者改為連線另一個儲存庫。',
    blockersMore: (n: number) => `另有 ${n} 個空間`,
    blocker: (name: string, reason: string, files: string) => `「${name}」${files}：${reason}`,
    blockerFiles: (files: number, size: string) => `（附件 ${files} 個，${size}）`,
    quotaOver: (what: string, used: string, limit: string) =>
      `超出目標組織的配額：${what}已用 ${used}，上限 ${limit}。`,
    notCarried: '不會移入的內容',
    notCarriedHelp: '如有需要，請先在目標組織中照此設定。',
    settings: '設定',
    providers: '登入方式',
    domains: '電子郵件網域',
    hosts: '主機名稱',
    roles: (n: number) => `${n} 個自訂角色`,
    storageTargets: (n: number) => `${n} 個儲存位置`,
    nothingLeft: '沒有遺留內容。',
    release: '合併完成後，此組織的網域和主機名稱將被釋放，目標組織即可認領。',
    confirm: '合併',
    confirmAgain: '確認合併',
    sure: (source: string, target: string) =>
      `再次確認：「${source}」將被停用並放入資源回收筒，其成員、群組和空間將併入「${target}」。`,
    back: '返回',
    starting: '正在開始…',
    close: '關閉',
    cancel: '取消',
    startFailed: '無法開始合併',
  },
}
