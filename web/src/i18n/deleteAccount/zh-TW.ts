// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 「设置 → 个人资料」底部的「删除账号」，以及管理后台用户列表中的待删除标记。

export const deleteAccountZhTW = {
  title: '刪除帳號',
  intro: '刪除帳號後，你的個人空間、只有你一人的空間以及帳號資料都將永久刪除，無法復原。',
  grace: (days: number) => `你可以選擇 ${days} 天後刪除，在此期間重新登入即可取消；也可以立即刪除。`,
  exportHelp: '刪除前，建議先下載你的帳號資料和空間匯出。',
  exportFirst: '先匯出我的資料',
  open: '刪除帳號',
  loadFailed: '無法載入刪除帳號的資訊',
  blockedTitle: '帳號暫時無法刪除',
  blockers: {
    last_admin: '你是本站最後一位網站管理員。請先將另一人設為網站管理員。',
    last_org_admin:
      '你是以下組織唯一的組織管理員，且組織中還有其他成員。請先將另一位成員設為組織管理員，或移除其他成員。',
    needs_heir:
      '你是以下共用空間唯一的擁有者，且其他成員均無法接手。請先將另一位成員設為擁有者或編輯者，或移除其他成員。',
  } as Record<string, string>,
  toUsers: '前往使用者管理',
  orgMembers: (name: string) => `管理「${name}」的成員`,
  spaceMembers: (name: string) => `管理「${name}」的成員`,
  dialogTitle: (username: string) => `刪除帳號 ${username}？`,
  deleteHeading: '將刪除的空間',
  personal: '個人空間',
  transferHeading: '將移交的空間',
  transferTo: (username: string) => `移交給 ${username}`,
  leaveHeading: '將離開的空間',
  revokeHeading: '將停止的內容',
  revoke: {
    tokens: (n: number) => `${n} 個 API 權杖`,
    grants: (n: number) => `${n} 個已授權應用程式`,
    passkeys: (n: number) => `${n} 個通行密鑰`,
    identities: (n: number) => `${n} 個關聯登入方式`,
    sessions: (n: number) => `${n} 個登入工作階段`,
  },
  revokeNone: '無',
  connections: (names: string) => `程式碼代管連線：${names}`,
  groups: (n: number) => `將離開 ${n} 個使用者群組`,
  kept: '你在其他空間中編輯過的頁面及其版本記錄會保留。',
  modeLabel: '刪除時間',
  scheduled: (days: number) => `${days} 天後刪除`,
  scheduledHelp: (days: number) =>
    `所有裝置會立即登出，API 權杖和已授權應用程式會被撤銷。${days} 天內重新登入即可取消刪除。`,
  now: '立即刪除',
  nowHelp: '所有裝置會立即登出，刪除隨即開始，無法取消。',
  typeLabel: '輸入你的使用者名稱以確認',
  verifyNote: '繼續前可能需要再次驗證你的身分。',
  confirm: '刪除帳號',
  cancel: '取消',
  doneScheduled: (when: string) => `你的帳號將於 ${when} 刪除。在此之前登入即可取消。`,
  doneNow: '你的帳號正在刪除。',
  failed: '無法刪除帳號',
  dueMark: '待刪除',
  dueTitle: (when: string) => `本人已申請刪除帳號，將於 ${when} 刪除。`,
  dueTitleApple: (when: string) => `該帳號唯一的登入方式「透過 Apple 登入」已終止，將於 ${when} 刪除。`,
  page: {
    title: '刪除你的 PetalBook 帳號',
    intro: '無論是否使用應用程式，你都可以自行刪除帳號及其資料。',
    stepsTitle: '刪除步驟',
    stepSignIn: '登入你的 PetalBook 帳號。',
    stepOpen: (settings: string, profile: string, open: string) =>
      `開啟「${settings}」中的「${profile}」，選擇「${open}」。`,
    stepConfirm: '選擇刪除時間並確認。',
    dataTitle: '刪除與保留的內容',
    records: '刪除後，安全記錄（如登入記錄）和備份可能仍保留其中部分內容，保留時間由本站設定。',
    periods: '具體期限見隱私政策：',
    apple: (days: number) =>
      `如果你使用 Apple 登入，還可以在 Apple 帳號設定中停止將其用於 PetalBook。如果帳號沒有密碼、通行密鑰、其他關聯的登入方式，也沒有你自己的電子郵件地址，帳號將在 ${days} 天後刪除；在此期間重新使用 Apple 登入即可取消。`,
    cannot: (contact: boolean) =>
      contact ? '如果無法登入，請透過下方的聯絡方式申請刪除。' : '如果無法登入，請聯絡網站管理員刪除帳號。',
    signIn: '登入並刪除帳號',
    go: '前往刪除帳號',
  },
}
