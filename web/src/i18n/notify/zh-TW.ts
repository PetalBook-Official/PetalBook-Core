// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// The words of the notification center. The sentence of a notification is written here, in the person's language, from
// the facts the server stored (the server keeps no prose).
export const notifyZhTW = {
  bell: {
    label: '通知',
    unread: (n: number) => (n >= 100 ? '通知，99 則以上未讀' : `通知，${n} 則未讀`),
    count: (n: number) => (n >= 100 ? '99+' : String(n)),
  },
  title: '通知',
  markAll: '全部標為已讀',
  viewAll: '檢視全部通知 →',
  empty: '沒有新通知',
  emptyHelp: '空間出現問題、你被加入空間或同步出現故障時，通知會顯示在這裡。',
  emptyUnread: '沒有未讀的通知',
  emptyKind: '此類型還沒有通知',
  loadFailed: '通知載入失敗。',
  retry: '重試',
  more: '顯示更早的通知',
  loading: '載入中…',
  filterLabel: '依類型篩選',
  filters: {
    all: '全部',
    unread: '未讀',
    problems: '問題',
    invite: '邀請',
    mention: '提到我',
    sync: '同步',
    todo: '提醒',
    space_taken_over: '空間被接管',
    space_transferred: '空間被轉讓',
    space_refetched: '空間被重新拉取',
    account_changed: '帳號變更',
    password_set: '密碼',
    email_released: '電子郵件',
    viewed_as: '以你的身分檢視',
    link_reauth: '關聯帳號',
    domain_lapsed: '電子郵件網域',
    join_requested: '加入申請',
    emergency_signin: '緊急存取',
    emergency_unready: '緊急帳號不可用',
    emergency_action: '緊急存取後的變更',
    quota_near: '近上限',
    quota_over: '超出上限',
    attachments_auto_removed: '附件已自動清理',
    publishing_taken_down: '公開頁面被下架',
    publishing_failed: '發布失敗',
    publishing_withheld: '公開頁面未顯示',
    pages_left_on_github: '頁面留在了 GitHub 上',
    space_moved_tenant: '空間移轉到其他組織',
    tenant_merged: '組織已合併',
    feedback_received: '新的意見回饋',
    feedback_reply: '你的意見回饋有了回覆',
    export_ready: '匯出已就緒',
    export_failed: '匯出失敗',
    report_received: '新的檢舉',
    report_closed: '你的檢舉已處理',
    moderation_notice: '管理員的處理決定',
    announcement: '公告',
    join_approved: '已加入',
    page_shared: '頁面分享',
    offline_copy_removal: '移除離線副本',
    account_deletion_canceled: '帳號刪除已取消',
    app_disconnected: '應用程式中斷連線',
    storage_due: '移轉期限',
    storage_moved: '移轉結果',
  },
  unreadMark: '未讀',
  moreProblems: (n: number) => `還有 ${n} 個空間有問題。`,
  ongoing: '仍未解決',
  markRead: '標為已讀',
  historyHelp: '此處顯示更早的通知。已讀通知保留 30 天，所有通知最長保留半年。',
  items: {
    unknown: '新通知',
    problems: {
      title: (space: string, n: number) => `「${space}」有 ${n} 個問題`,
      body: (what: string) => `${what}。點選檢視並處理。`,
      kinds: {
        no_id: (n: number) => `${n} 個檔案沒有 id`,
        duplicate_id: (n: number) => `${n} 個頁面的 id 重複`,
        bad_header: (n: number) => `${n} 頁的屬性區格式有誤`,
        type_mismatch: (n: number) => `${n} 個欄位的值與類型不符`,
        not_in_type: (n: number) => `${n} 個欄位不在類型裡`,
        broken_link: (n: number) => `${n} 個連結失效`,
        broken_anchor: (n: number) => `${n} 個標題連結失效`,
        missing_asset: (n: number) => `${n} 個附件遺漏`,
        duplicate_title: (n: number) => `${n} 個標題重複`,
        icon_invalid: () => '空間圖示無法顯示',
      },
      join: '，',
    },
    invite: {
      // (A name that ends in Latin letters or digits has a space after it.)
      title: (by: string, space: string) => `${by}${/[\p{Script=Latin}\d]$/u.test(by) ? ' ' : ''}將你加入「${space}」`,
      titleNoName: (space: string) => `已加入空間「${space}」`,
      body: (role: string) => `你在該空間的角色是${role}。點選即可開啟。`,
      roles: { owner: '擁有者', editor: '編輯者', viewer: '檢視者' },
    },
    sync: {
      failedTitle: (space: string) => `「${space}」的同步出現問題`,
      okTitle: (space: string) => `「${space}」的同步已恢復`,
      okBody: '連線已恢復，積壓的修改將繼續推送。',
      failedBody: {
        auth: '遠端未接受目前的授權，需要重新連線。',
        hostkey: '遠端伺服器的主機金鑰已變更，需要你確認。',
        clone: '無法開啟遠端儲存庫。請檢查地址和權限。',
        rewritten: '遠端的歷史記錄被改寫，需要你決定接受還是保留。',
        connection_expired: 'GitHub 授權已過期，需要重新連線。',
        connection_missing: '同步所用的連線已不存在，請改用其他連線。',
        fallback: '連線遠端時出錯。點選檢視詳細資料。',
      },
    },
    mention: { title: '頁面中提到了你', body: '點選檢視。' },
    pageShared: {
      title: (by: string, title: string) => `${by} 與你分享了「${title}」`,
      invited: (by: string) => `${by} 與你分享了一個頁面`,
      body: (edit: boolean) => (edit ? '你可以閱讀和編輯此頁面。' : '你可以閱讀此頁面。'),
      accept: '開啟以接受邀請。',
      untitled: '未命名頁面',
    },
    offlineCopyRemoval: {
      title: (space: string) => (space ? `「${space}」的離線副本將被移除` : '離線副本將被移除'),
      body: (device: string, unsent: boolean) =>
        `組織管理員已要求移除。${device ? `「${device}」` : '該裝置'}下次連線時，其上的副本將被刪除${unsent ? '，尚未傳送的變更將遺失' : ''}。`,
    },
    todo: {
      title: (title: string) => `提醒：${title}`,
      body: (space: string, when: string) => (space ? `${space} · ${when}` : when),
      late: '因伺服器暫不可用，此提醒延後傳送。',
      pageGone: '此頁面已被刪除。',
    },
    accountChanged: {
      title: (by: string) => (by ? `${by} 修改了你的帳號` : '帳號資訊已修改'),
      body: (fields: string) => `變更的內容：${fields}。開啟個人資料檢視。`,
      fields: { name: '姓名', username: '使用者名稱', email: '電子郵件', emailVerified: '電子郵件驗證狀態' },
      join: '、',
    },
    passwordSet: {
      title: (by: string) => (by ? `${by} 為你設定了臨時密碼` : '臨時密碼已設定'),
      body: '你已在所有裝置上登出。請使用該密碼登入，然後設定你自己的密碼。',
    },
    appDisconnected: {
      admin: '管理員停用了你的應用程式或權杖',
      space: (space: string) => `AI 應用程式不能再使用空間「${space}」`,
      organization: (name: string) => `組織：${name}。`,
      names: (apps: string) => `${apps}。`,
      revoked: (n: number) => `已撤銷 ${n} 個 API 權杖。`,
      blocked: '這些應用程式不能再次連線。',
    },
    deletionCanceled: {
      title: '帳號刪除已取消',
      body: '「透過 Apple 登入」終止後，帳號曾排定刪除；你登入後，刪除已取消。建議新增其他登入方式，以免無法登入帳號。',
    },
    emailReleased: {
      title: (email: string) => `電子郵件「${email}」已轉至其他帳號`,
      body: '該電子郵件此前未經驗證，現已由其他帳號驗證。請在個人資料中設定新的電子郵件。',
    },
    linkReauth: {
      title: (name: string) => `需要重新連線 ${name} 帳號`,
      body: (login: string) =>
        login
          ? `${login} 的授權無法續期：存取已被撤銷或已到期。透過它同步的空間會等你重新連線後再繼續。`
          : '授權已被撤銷或已到期。透過它同步的空間會等你重新連線後再繼續。',
    },
    domainLapsed: {
      title: (domain: string) => `${domain} 已不再處於已驗證狀態`,
      body: (since: string) =>
        since
          ? `自 ${since} 起未找到該網域的 DNS 記錄，認領已失效。請產生新的驗證碼，重新發布記錄並檢查。`
          : '連續 7 天未找到該網域的 DNS 記錄，認領已失效。請產生新的驗證碼，重新發布記錄並檢查。',
    },
    emergencySignin: {
      title: (name: string) => `${name} 用緊急帳號進入了組織`,
      body: (until: string) =>
        `已繞過單一登入：本次進入只能使用組織的管理功能，有效期至 ${until}。如果此操作未經同意，請檢查組織的成員和設定。`,
    },
    emergencyUnready: {
      title: (name: string) => `${name} 不再是可用的緊急帳號`,
      body: '該帳號原為唯一可用的緊急帳號，而組織要求單一登入：身分提供者出現故障時，將無法進入組織。請指定其他緊急帳號，或請對方重新新增通行密鑰。',
    },
    emergencyAction: {
      title: (name: string) => `${name} 在緊急存取時變更了登入方式`,
      body: (what: string) =>
        `${what}。要求單一登入時，緊急存取僅持續一小時、只能使用管理功能；這項變更使該限制失效。如果此操作未經同意，請檢查登入設定。`,
      what: {
        sso_only_off: '關閉了「只許單一登入」',
        provider_disabled: '停用了一個登入方式',
        provider_deleted: '刪除了一個登入方式',
        sign_in_off: '一項變更使單一登入無法再登入任何人',
      } as Record<string, string>,
    },
    quotaNear: {
      title: (what: string, scope: string) => (scope === 'tenant' ? `組織的${what}接近上限` : `你的${what}接近上限`),
      body: (used: string, limit: string, org: string) =>
        `${org ? `${org}：` : ''}已用 ${used}，上限 ${limit}。超過之後，計入它的空間會變成唯讀。`,
      spacesTitle: (scope: string) => (scope === 'tenant' ? '組織的空間數已達上限' : '你的空間數已達上限'),
      spaces: (limit: string, org: string) => `${org ? `${org}：` : ''}已有 ${limit} 個空間。如需新增，請先刪除一個。`,
    },
    quotaOver: {
      title: (what: string, scope: string) =>
        scope === 'tenant' ? `組織的${what}已超出上限` : `你的${what}已超出上限`,
      body: (used: string, limit: string, org: string) =>
        `${org ? `${org}：` : ''}已用 ${used}，上限 ${limit}。計入該用量的空間現為唯讀：可以閱讀和刪除，不能儲存或新增。`,
      spaces: (used: string, limit: string, org: string) =>
        `${org ? `${org}：` : ''}已有 ${used} 個空間，上限 ${limit}，不能再新增空間。`,
    },
    autoRemoved: {
      title: (space: string) => `${space} 的附件已自動清理`,
      body: (count: number, bytes: string) => `已清理 ${count} 個沒有被頁面引用的檔案（${bytes}）。30 天內可還原。`,
    },
    // Spaces that have to be moved to a repository of one's own by a day. `org` is the organization's name when the
    // notice is for its administrators, '' for a person's own spaces.
    storageDue: {
      what: { notes: '筆記', assets: '附件', both: '筆記和附件' },
      title: {
        start: (what: string, org: string) =>
          org ? `${org}：${what}需要移轉到儲存庫` : `${what}需要移轉到你自己的儲存庫`,
        week: (what: string, org: string) => `${org ? `${org}：` : ''}還有 7 天移轉${what}`,
        day: (what: string, org: string) => `${org ? `${org}：` : ''}還有 1 天移轉${what}`,
        overdue: (what: string, org: string) => `${org ? `${org}：` : ''}${what}的移轉期限已過`,
        extended: (what: string, org: string) => `${org ? `${org}：` : ''}${what}的移轉期限已延長`,
      },
      // One day for all of it.
      by: (n: number, what: string, date: string, org: string) =>
        `${org ? '組織' : '你'}有 ${n} 個空間需要在 ${date}前把${what}移轉到${org ? '組織的' : '你自己的'}儲存庫。`,
      newDay: (n: number, what: string, date: string, org: string) =>
        `新的期限是 ${date}。${org ? '組織' : '你'}有 ${n} 個空間需要把${what}移轉到${org ? '組織的' : '你自己的'}儲存庫。`,
      // A day for the notes and another for the attachments.
      both: (n: number, notes: string, assets: string, org: string) =>
        `${org ? '組織' : '你'}有 ${n} 個空間需要移轉到${org ? '組織的' : '你自己的'}儲存庫。筆記的期限是 ${notes}，附件的期限是 ${assets}。`,
      passed: (n: number, date: string, org: string) => `${org ? '組織' : '你'}有 ${n} 個空間已過期限（${date}）。`,
      // Both days have passed, and they differ.
      passedBoth: (n: number, notes: string, assets: string, org: string) =>
        `${org ? '組織' : '你'}有 ${n} 個空間已過期限。筆記的期限是 ${notes}，附件的期限是 ${assets}。`,
      after: {
        notes: '這些空間現在為唯讀，移轉完成後即可還原。內容不會被刪除。',
        assets: '這些空間現在不能新增或取代附件，可以移除。移轉完成後即可還原。內容不會被刪除。',
        apart: '筆記過期後空間為唯讀，附件過期後不能新增或取代附件，可以移除。內容不會被刪除。',
      },
    },
    storageMoved: {
      title: (done: number, failed: number) =>
        failed === 0 ? '空間移轉完成' : done === 0 ? '空間移轉失敗' : '空間移轉結束，部分失敗',
      done: (n: number) => `${n} 個空間已移轉到你自己的儲存庫。`,
      failed: (n: number) => `${n} 個空間移轉失敗，可以重試。`,
    },
    quotaWhat: { spaces: '空間數', bytes: '磁碟', pages: '頁數' } as Record<string, string>,
    joinRequested: {
      title: (name: string) => `${name} 申請加入`,
      body: (domain: string) => `對方使用 ${domain} 的電子郵件註冊。請在組織的登入設定中核准或拒絕。`,
    },
    joinApproved: {
      title: (tenant: string) => `已加入組織 ${tenant}`,
      body: (by: string) => (by ? `${by} 核准了你的加入申請。` : '你的加入申請已獲得核准。'),
      byDomain: (domain: string) => `你已驗證的 ${domain} 電子郵件地址使你加入了該組織。`,
    },
    viewedAs: {
      title: (by: string) => (by ? `${by} 以你的身分檢視了應用程式` : '管理員以你的身分檢視了應用程式'),
      body: (reason: string) => (reason ? `唯讀，未修改任何內容。原因：${reason}` : '唯讀，未修改任何內容。'),
    },
    takeover: {
      takenTitle: (by: string, space: string) => `${by} 接管了「${space}」`,
      transferredTitle: (by: string, space: string) => `${by} 轉讓了「${space}」`,
      body: (reason: string) => (reason ? `你現在是它的編輯者。原因：${reason}` : '你現在是它的編輯者。'),
    },
    refetched: {
      title: (space: string) => `「${space}」已從遠端儲存庫重新拉取`,
      nothing: '伺服器上它的儲存庫已遺失。空間已還原為遠端儲存庫中的狀態，沒有需要另外儲存的內容。',
      lost: '伺服器上它的儲存庫已遺失。空間已還原為遠端儲存庫中的狀態。',
      unkept: (n: number) => `殘留目錄裡有 ${n} 項無法讀取，仍留在伺服器上的一個資料夾裡。請聯絡管理員檢視。`,
      kept: (files: number) =>
        `伺服器上它的儲存庫已遺失。空間已還原為遠端儲存庫中的狀態。在殘留目錄中找到的 ${files} 個檔案只儲存在伺服器上，未推送，也不在空間中。請聯絡管理員檢視。`,
    },
    spaceMoved: {
      title: (space: string, from: string, to: string, removed: boolean) =>
        removed ? `「${space}」已從 ${from} 移轉到 ${to}，你不再有權存取它` : `「${space}」已從 ${from} 移轉到 ${to}`,
    },
    tenantMerged: {
      title: (from: string, to: string) => `${from} 已合併到 ${to}`,
    },
    feedbackReceived: {
      title: (site: boolean, n: number) =>
        site ? `${n} 則發給伺服器管理員的新意見回饋` : `${n} 則發給你所在組織的新意見回饋`,
    },
    exportReady: {
      title: (name: string) => `「${name}」的匯出已就緒`,
      body: (size: string, until: string, missing: number) =>
        `${until ? `${size}，保留到 ${until}。` : `${size}。`}${missing > 0 ? `有 ${missing} 個附件未能包含在內。` : ''}`,
    },
    exportFailed: {
      title: (name: string) => `「${name}」的匯出產生失敗`,
    },
    accountDataReady: {
      title: '帳號資料已就緒',
    },
    accountDataFailed: {
      title: '帳號資料產生失敗',
    },
    feedbackReply: {
      title: (kind: string) => `提交的${kind}已有回覆`,
      kinds: { problem: '問題', idea: '想法', question: '疑問' } as Record<string, string>,
      fallbackKind: '意見回饋',
    },
  },
  app: {
    heading: '系統通知',
  },
  // Notices to a closed app or browser (docs/api.md, "Push").
  push: {
    device: '此裝置',
    heading: '關閉後也接收通知',
    enable: '開啟通知',
    disable: '關閉通知',
    on: '已開啟',
    off: '未開啟',
    denied: '已被瀏覽器阻止。請在網址列旁的網站設定中允許。',
    refused: '已在系統設定中關閉',
    notOffered: '此伺服器僅支援開啟時通知',
    homeScreen: '新增到主螢幕後可開啟',
    unavailable: '此裝置無法在 PetalBook 關閉時接收通知。待辦事項提醒仍會顯示。',
    settings: '開啟系統設定',
    failed: '無法開啟通知',
    saveFailed: '無法儲存通知設定',
    gone: '該通知已不存在或無權檢視',
    groupsHeading: '通知內容',
    groupsHelp: '適用於你登入的所有裝置。關閉待辦事項提醒後，手機也不再提醒。',
    groups: {
      shares: '分享、邀請和提及',
      reminders: '待辦事項提醒',
      account: '帳號與安全',
      announcements: '緊急公告',
      results: '其他通知',
    },
    details: '顯示詳細內容',
    detailsHelp:
      '詳細內容指相關的人和內容，經過加密，Apple 和 Google 無法讀取；鎖定畫面時是否顯示取決於裝置的設定。待辦事項提醒始終顯示待辦事項名和空間名。',
  },
  browser: {
    heading: '瀏覽器通知',
    onWhileOpen: '已開啟，僅在開啟時通知',
    unsupported: '此瀏覽器不支援網頁通知。',
    insecure: '網頁通知僅可在 https 或 localhost 下使用。',
    count: (n: number) => `${n} 則新通知`,
  },
}
