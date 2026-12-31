// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// The words of the first-sign-in tour, the connect-your-repository guide and the help.
export const onboardZhTW = {
  help: {
    label: '幫助',
    center: '幫助中心',
    apps: '下載應用程式',
    tour: '新手引導',
    repo: '連接自己的儲存庫：分步說明',
    admin: '管理員須知',
  },
  tour: {
    title: '新手引導',
    step: (i: number, n: number) => `第 ${i} 步，共 ${n} 步`,
    next: '下一步',
    back: '上一步',
    skip: '跳過',
    finish: '開始使用',
    skipHelp: '可隨時跳過，之後可重新開啟。',
    // The last step where there is no account menu (no accounts, or a view as another person).
    doneAlone: '如需再次檢視，請開啟「設定」中的「關於」。',
    steps: {
      welcome: {
        title: '歡迎使用 PetalBook',
        body: '用一分鐘瞭解如何寫第一頁以及如何找回它。如不需要，請點選「跳過」。',
      },
      page: {
        title: '新增一頁',
        body: '點選側邊欄的「快速記錄」（手機上為螢幕底部的「新增」）即可記下一則內容，也可在資料夾中點選「新增」新增一頁。每一頁都是一個一般的 Markdown 檔案，儲存在空間的儲存庫中，不會被鎖定在這個應用程式裡。',
        action: '開啟快速記錄',
      },
      editor: {
        title: '寫作',
        body: '編輯時自動儲存。選取文字會出現格式工具列；右上角可切換到原始碼模式；標籤、來源等資訊在頁面的屬性面板中修改，只能修改值，不會破壞屬性區。',
      },
      favorites: {
        title: '收藏',
        body: '將滑鼠停留在資料夾清單的某一列上，右側會淡入一個星標，點選即可收藏，收藏的頁面顯示在側邊欄上方。在手機上星標始終顯示，只是顏色較淡。',
      },
      search: {
        title: '搜尋',
        body: (keys: string) =>
          `按 ${keys}，或點選側邊欄頂端的搜尋框（手機上為螢幕底部的「搜尋」），可依標題、內文、標籤和來源搜尋，也可依日期篩選。`,
        action: '開啟搜尋',
      },
      repo: {
        title: '連接你自己的儲存庫',
        bodyAsked:
          '這個網站建議你的空間連接你自己的 Git 儲存庫，使你的內容在你自己手中也保留一份。共有兩步需要你操作，下面逐步說明。',
        bodyForced:
          '這個網站要求你的空間連接你自己的 Git 儲存庫，在連線之前空間為唯讀。共有兩步需要你操作，下面逐步說明。',
        action: '逐步操作',
      },
      admin: {
        title: '管理員須知',
        body: '每日文字預設關閉：到「管理後台 → 每日文字」中啟用一個內建介面，或新增自己的文字，首頁才會每天顯示一句。使用者、儲存和登入方式也在管理後台中設定。',
        action: '開啟每日文字',
      },
      done: {
        title: '引導結束',
        body: '如需再次檢視，請開啟側邊欄底部的帳號選單，選擇「幫助」；手機上位於「我的」中。',
      },
    },
    // In place of the steps above where they would name what is not there. phone: the bar at the bottom, no sidebar.
    // tablet: the sidebar, but no pointer that hovers and no keyboard.
    phone: {
      welcome: '用一分鐘瞭解如何寫第一頁以及如何找回它。如不需要，請點按「跳過」。',
      page: '點按螢幕底部的「新增」，即可新增頁面或快速記錄；開啟某個資料夾後新增的頁面，會儲存在該資料夾中。每一頁都是一個一般的 Markdown 檔案，儲存在空間的儲存庫中，不會被鎖定在這個應用程式裡。',
      editor:
        '編輯時自動儲存。格式工具位於鍵盤上方的工具列中；點按右上角的按鈕可切換到原始碼模式；標籤、來源等資訊在頁面的屬性面板中修改，只能修改值，不會破壞屬性區。',
      favorites:
        '點按頁面右上角的星標即可收藏；也可在清單中長按某個頁面或資料夾，在選單中選擇「收藏」。收藏的內容顯示在首頁。',
      search: '點按螢幕底部的「搜尋」，可依標題、內文、標籤和來源搜尋，也可依日期篩選。',
      done: '如需再次檢視，請點按螢幕底部的「我的」，然後開啟「幫助」。',
    },
    tablet: {
      welcome: '用一分鐘瞭解如何寫第一頁以及如何找回它。如不需要，請點按「跳過」。',
      page: '點按側邊欄的「快速記錄」即可記下一則內容，也可在資料夾中點按「新增」新增一頁。每一頁都是一個一般的 Markdown 檔案，儲存在空間的儲存庫中，不會被鎖定在這個應用程式裡。',
      editor:
        '編輯時自動儲存。格式工具位於頁面上方的工具列中；點按右上角的按鈕可切換到原始碼模式；標籤、來源等資訊在頁面的屬性面板中修改，只能修改值，不會破壞屬性區。',
      favorites:
        '點按頁面右上角的星標即可收藏；也可在清單中長按某個頁面或資料夾，在選單中選擇「收藏」。收藏的內容顯示在側邊欄上方。',
      search: '點按側邊欄頂端的搜尋框，可依標題、內文、標籤和來源搜尋，也可依日期篩選。',
      done: '如需再次檢視，請開啟側邊欄底部的帳號選單，選擇「幫助」。',
    },
  },
  repo: {
    title: '連接你自己的儲存庫',
    whyTitle: '為什麼要連',
    whyAsked: (when: string) =>
      `網站建議你的空間連接你自己的 Git 儲存庫，使內容在你自己手中保留一份。請在 ${when} 之前完成連線，目前不影響寫作。`,
    whyForced: '網站要求你的空間連接你自己的 Git 儲存庫。連線之前，這個空間為唯讀；連線後即可繼續寫入。',
    byProvider: (name: string) => `要求使用的平台是 ${name}。`,
    anyProvider: '可以使用網站支援的任何平台。',
    stepsTitle: '需要完成的步驟',
    stepOf: (i: number, n: number) => `第 ${i} 步，共 ${n} 步`,
    done: '已完成',
    todo: '未完成',
    now: '目前步驟',
    auto: '自動完成',
    connect: {
      title: (name: string) => `連接你的 ${name} 帳號`,
      what: (name: string) => `點選「前往連接」，在設定的「連線」中選擇 ${name}，將跳轉到 ${name} 的授權頁面。`,
      authorize: (name: string) => `授權 PetalBook 讀取你在 ${name} 上的帳號資訊。這一步不會授予它任何儲存庫的權限。`,
      action: '前往連接',
    },
    repo: {
      title: '選擇一個儲存庫，或由 PetalBook 新增一個',
      what: '點選「開啟同步設定」，再點選「變更」並選擇「自己的儲存庫」：選擇一個已有的空儲存庫，或由 PetalBook 在你的帳號下新增一個。',
      authorize: '在平台的授權頁面上，只需授予 PetalBook 對這一個儲存庫的讀寫權限（內容），無需授予所有儲存庫的權限。',
      action: '開啟同步設定',
    },
    sync: {
      title: '等待首次同步',
      what: '連線後空間會先同步一次，狀態變為「已同步」即完成，無需其他操作。',
    },
    left: (n: number) => (n === 1 ? '還剩最後一步' : `還剩 ${n} 步`),
    helpTitle: '遇到問題？',
    help: '請先檢視設定中「同步」頁面上的提示，其中會說明問題所在。如果仍無法解決，請將頁面上的錯誤資訊傳送給你的管理員。',
    nothing:
      '目前沒有需要連接儲存庫的空間：網站沒有此要求，或你的空間均已連線。如需自行連線，可隨時在設定的「同步」中操作。',
    close: '關閉',
    bannerLeft: (step: string) => `待完成：${step}`,
    bannerAction: '逐步操作',
  },
}
