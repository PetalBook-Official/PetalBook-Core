// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

export const setupZhTW = {
  // Connecting an account on a platform (GitHub, GitLab, Gitea): the person's own.
  connect: {
    title: (name: string) => `連接你的 ${name} 帳號`,
    intro: '依步驟連線。如果已安裝應用程式，可使用「進階」直接授權。',
    ready: {
      title: (name: string) => `先在 ${name} 上登入`,
      body: (name: string) => `請使用要連線的帳號登入 ${name}。組織中的儲存庫需要組織擁有者同意。`,
      open: (name: string) => `開啟 ${name}`,
    },
    app: {
      title: '在 GitHub 上安裝並授權',
      body: '點選下一步的按鈕後將開啟 GitHub 的應用程式頁面：選擇「安裝」，再選擇允許 PetalBook 使用的儲存庫（全部或部分）。安裝的同時即完成授權。',
      install: (app: string) => `檢視 ${app} 的安裝頁面`,
    },
    allow: {
      title: (name: string) => `允許 PetalBook 使用你的 ${name} 帳號`,
      body: (name: string) => `點選「連線」將跳轉到 ${name} 請你確認。確認後會自動返回此處，帳號即連線完成。`,
    },
    back: {
      title: '返回此處',
      body: '連線完成後，此頁會顯示你的帳號，空間即可同步到它的儲存庫。之後可隨時在此處中斷連線。',
    },
  },
  // Installing the GitHub App on an organization.
  org: {
    title: '將 GitHub App 安裝到組織的帳號上',
    intro: '組織的 GitHub 帳號需要由它的擁有者同意。依步驟操作，或使用「進階」直接填寫組織名稱。',
    owner: {
      title: '確認你能安裝',
      body: '只有 GitHub 組織的擁有者可以安裝應用程式。如果你不是擁有者，GitHub 會將申請傳送給擁有者，待其同意後，此處才會顯示該組織。',
      open: '開啟 GitHub 的組織清單',
    },
    name: {
      title: '填寫組織的名稱',
      body: '填寫 GitHub 網址中的名稱，例如 github.com/acme 對應 acme。',
      needed: '請先填寫組織名稱。',
    },
    go: {
      title: '在 GitHub 上安裝',
      body: '點選「安裝」後將開啟 GitHub：選擇這個組織，再選擇 PetalBook 可以使用的儲存庫，然後確認。完成後會自動返回此處。',
    },
  },
  // A space's remote repository (the sync settings of a space).
  remote: {
    title: '連接自己的儲存庫',
    repo: {
      title: '準備一個儲存庫',
      body: '在你使用的 Git 服務上新增一個儲存庫，用於存放這個空間的檔案。儲存庫可以為空，也可以已有內容。',
      github: '在 GitHub 上新增儲存庫',
    },
    way: {
      title: '選擇 PetalBook 的登入方式',
      body: '推薦使用 SSH 金鑰（僅授權這一個儲存庫）；也可以使用存取權杖，或使用已連接的 GitHub 帳號。',
    },
    key: {
      title: '將公開金鑰新增到儲存庫',
      body: '在儲存庫的設定中新增一個「部署金鑰」（Deploy key），貼上下方的公開金鑰，並勾選「允許寫入」。',
      copy: '公開金鑰',
      make: '請先產生一個金鑰。',
    },
    token: {
      title: '建立存取權杖',
      body: '在你的平台上建立一個僅能讀寫這個儲存庫的存取權杖，權限選擇「內容讀寫」（repo / contents: write），然後將它和使用者名稱填寫在下方。',
      needed: '請先填寫權杖。',
    },
    github: {
      title: '選擇儲存庫',
      body: '從你的 GitHub 帳號和已安裝的應用程式中選擇一個儲存庫，或直接填寫 owner/name。',
      needed: '請先選擇一個儲存庫。',
    },
    address: {
      title: '填寫儲存庫網址和分支',
      body: '將儲存庫網址貼上到下方。SSH 網址格式為 git@host:owner/name.git；https 網址以 https:// 開頭。分支留空表示 main。',
      needed: '請先填寫儲存庫網址。',
    },
    connect: {
      title: '連線並檢查',
      body: '連線時 PetalBook 會先嚐試存取儲存庫，再開始首次同步。如果失敗，頁面會說明原因；請返回前面的步驟修改。',
      action: '連線',
    },
  },
  // The administrators' GitHub App.
  github: {
    title: '設定 GitHub App',
    intro:
      '建議先使用「自動建立」，由 GitHub 一步建立；也可以在 GitHub 上手動註冊，再將它提供的值填回此處。如果已有 App，可使用「進階」直接填寫。',
    auto: {
      title: '自動建立 App（推薦）',
      body: '在下方填寫組織名稱（不填則建立在你自己的 GitHub 帳號下），點選「建立」後將跳轉到 GitHub 確認；確認後自動返回此處，所有值均已儲存。完成這一步即可，無需繼續後面的步驟；如需手動註冊，請點選「下一步」。',
    },
    manual: {
      title: '手動：在 GitHub 上註冊 App',
      body: '在 GitHub 的「Settings → Developer settings → GitHub Apps → New GitHub App」中新增一個 App：允許安裝在任何帳號上，勾選「Request user authorization (OAuth) during installation」，權限設為 Contents（讀寫）、Metadata（唯讀）、Administration（讀寫）。並填入下方的地址：',
      open: '開啟 GitHub 的新增 App 頁面',
      callback: '回呼網址（Callback URL）',
      webhook: 'Webhook 網址（Webhook URL）',
      signin: '登入回呼網址',
      noPublic: '伺服器尚無公開網址，請先設定公開網址（--public-url）。',
    },
    keys: {
      title: '手動：產生金鑰並記錄各項',
      body: '註冊完成後，在 App 的頁面中：記錄 App ID；點選「Generate a private key」下載 .pem 檔案；記錄 Client ID，並產生一個 Client secret；如果啟用了 Webhook，也記錄它的 secret。',
    },
    fill: {
      title: '將這些值填寫到此處',
      body: '填寫 App ID 和私密金鑰（.pem 檔案的全部內容），再填寫 Client ID 和 secret。金鑰和 secret 加密儲存，儲存後不再顯示。',
      needed: '請先填寫 App ID 和私密金鑰。',
      action: '檢查並儲存',
    },
  },
  // A host with an OAuth application (GitLab, Gitea).
  forge: {
    title: '新增 Git 平台',
    intro:
      '依步驟操作：先說明平台的位置，再到平台上註冊一個 OAuth 應用程式，最後將它提供的金鑰填回此處。如果熟悉流程，可使用「進階」直接填寫。',
    host: {
      title: '平台的位置',
      body: '選擇平台的類型，填寫它的主機名稱（例如 gitlab.example.com）和一個簡短的 id。id 只能使用小寫字母、數字和「-」，儲存後不能修改，它會出現在回呼網址中。',
      needed: '請先填寫主機名稱和 id。',
    },
    register: {
      title: '在平台上註冊 OAuth 應用程式',
      body: '登入平台，開啟「應用程式」設定頁，新增一個應用程式：名稱任意，將下方的地址填入「重新導向 URI / Redirect URI」；GitLab 需勾選 api 權限，Gitea 無需選擇權限。建立完成後，頁面會顯示 Client ID 和 Secret。',
      open: '開啟平台的應用程式設定頁',
      callback: '重新導向網址（Redirect URI）',
      noPublic: '伺服器尚無公開網址，請先設定公開網址（--public-url）。',
    },
    keys: {
      title: '填寫平台提供的值',
      body: '填寫 Client ID 和 Secret。Secret 加密儲存，儲存後不再顯示。',
      needed: '請先填寫 Client ID 和 Secret。',
    },
    save: {
      title: '檢查並儲存',
      body: '儲存時 PetalBook 會向平台確認這個應用程式可用。之後可隨時展開它的一行，點選「重新檢查」。',
      action: '檢查並儲存',
    },
  },
  // A sign-in provider (single sign-on).
  sso: {
    title: '新增登入提供者',
    intro:
      '依步驟操作：先填寫名稱和類型，再到你的身分提供者註冊 PetalBook，最後將它提供的值填回此處。如果熟悉流程，可使用「進階」直接填寫。',
    name: {
      title: '填寫名稱並選擇類型',
      body: '名稱顯示在登入按鈕上；短名（slug）會出現在回呼網址中，只能使用小寫字母、數字和「-」，儲存後不能修改。類型選擇 OpenID Connect（大多數身分提供者）或 SAML。',
      needed: '請先填寫短名和名稱。',
    },
    oidc: {
      title: '在身分提供者註冊 PetalBook（OpenID Connect）',
      body: '在身分提供者中新增一個 Web 應用程式（也稱 OIDC client），授權方式選擇「授權碼」。將下方的重新導向網址填入允許的 Redirect URI。建立完成後，記錄 Issuer（發行者地址）、Client ID 和 Client secret。',
      redirect: '重新導向網址（Redirect URI）',
    },
    saml: {
      title: '在身分提供者註冊 PetalBook（SAML）',
      body: '在身分提供者中新增一個 SAML 應用程式：填入下方的值，或讓它直接匯入中繼資料網址。NameID 選擇電子郵件或持久識別碼，不要選擇「瞬時」類型。建立完成後，複製身分提供者自己的中繼資料網址。',
      acs: 'ACS 網址（Assertion Consumer Service）',
      entity: '服務提供者實體 ID（Entity ID）',
      metadata: '中繼資料網址',
    },
    github: {
      title: '在 GitHub 註冊 OAuth 應用程式',
      body: '在 GitHub 的 Settings → Developer settings → OAuth Apps 中新增應用程式，將下方的地址填入 Authorization callback URL。建立完成後，記錄 Client ID 並產生 Client secret。如果使用 GitHub 企業版，請在它自己的地址上執行這些操作。',
      redirect: '回呼網址（Authorization callback URL）',
      open: '開啟 GitHub 的 OAuth 應用程式頁面',
    },
    oauth2: {
      title: '在身分提供者註冊 PetalBook（OAuth 2.0）',
      body: '在提供者處新增一個應用程式，填入下方的回呼網址，記錄 Client ID 和 secret，以及它的授權、權杖和使用者資訊三個介面網址。',
      redirect: '回呼網址（Redirect URI）',
    },
    values: {
      title: '填寫身分提供者提供的值',
      body: '填寫下方各項。如果暫時無法填全，也可以先建立，之後再補充。',
    },
    create: {
      title: '建立並測試',
      body: '建立後，在清單中該行點選「測試」，透過一次真實的登入確認它可用；確認之前可保持關閉。',
      action: '新增',
    },
    template: {
      title: (name: string) => `新增 ${name} 登入`,
      register: (name: string) => `在 ${name} 註冊 PetalBook`,
      registerBody:
        '在下方頁面新增一個應用程式（OAuth 用戶端），填入重新導向網址，建立完成後記錄 Client ID 和 secret。',
      open: (name: string) => `開啟 ${name} 的開發者頁面`,
      values: '填寫它提供的值',
      valuesBody: '短名和名稱可保持預設；其餘各項均由對方提供。',
    },
  },
  // An organization's SCIM provisioning.
  scim: {
    title: '連線身分提供者（SCIM）',
    intro: '讓 Entra ID、Okta 等身分提供者自動建立和移除組織中的成員。如果熟悉流程，可使用「進階」直接設定。',
    enable: {
      title: '開啟 SCIM',
      body: '先開啟開關；開關關閉時，身分提供者的要求會被拒絕。',
      needed: '請先開啟開關。',
    },
    token: {
      title: '建立權杖',
      body: '權杖使身分提供者的這條連線可以代表這個組織操作。填寫一個名稱（例如 Entra ID），再點選「產生權杖」。權杖只在產生時顯示一次，請立即複製。',
      needed: '請先產生一個權杖。',
    },
    paste: {
      title: '將地址和權杖填入身分提供者',
      body: '在身分提供者中新增「預配 / Provisioning」連線：在 Entra ID 中將地址填入「租戶 URL」，在 Okta 中填入 SCIM 連線器基礎 URL；權杖填入「金鑰權杖 / Bearer token」。',
      base: 'SCIM 基底網址',
      token: '權杖',
      gone: '權杖已不再顯示。如果未複製，請返回上一步撤銷它，再產生一個新的權杖。',
    },
    test: {
      title: '確認連線成功',
      body: '在身分提供者中點選「測試連線」或開始一次同步，然後返回此處點選「測試連線」。',
      notYet: '身分提供者尚未發來要求。請檢查地址和權杖，然後重試。',
    },
  },
  // The server's outgoing mail.
  mail: {
    title: '設定寄信電子郵件（SMTP）',
    intro:
      '讓 PetalBook 能傳送邀請、重設密碼等郵件。先向郵件服務商取得 SMTP 資訊，再填寫到此處，儲存後傳送一封測試郵件。如果熟悉流程，可使用「進階」直接填寫。',
    smtp: {
      title: '取得郵件服務商的 SMTP 資訊',
      body: '登入你的郵件服務（企業電子郵件、Gmail、SendGrid、Mailgun 或自建郵件伺服器均可），在它的「SMTP / 第三方用戶端」設定頁找到：伺服器網址、連接埠、加密方式（STARTTLS 通常為 587，TLS 通常為 465）、使用者名稱、密碼（許多服務需要單獨產生「應用程式專用密碼」或 API 金鑰），以及允許使用的寄件地址。',
    },
    fill: {
      title: '填寫這些資訊',
      body: '將上一步取得的資訊填入下方表單；開啟「啟用」後才會實際傳送郵件。填寫完成後點選頁面底部的「儲存」，儲存後才能繼續。',
      needed: '請先填寫並儲存。',
    },
    test: {
      title: '發一封測試郵件',
      body: '填寫你自己的電子郵件地址，傳送一封測試郵件；收到郵件即說明設定成功。如果未收到，請檢查上方的資訊，然後重試。',
    },
  },
  // The site's storage organization.
  siteStorage: {
    title: '設定網站儲存（GitHub 組織）',
    intro:
      '讓 PetalBook 將空間儲存在一個 GitHub 組織中。先在 GitHub 上建立組織並安裝網站的 GitHub 應用程式，再將安裝編號填回此處。',
    org: {
      title: '在 GitHub 上建立一個組織',
      body: '專門建立一個 GitHub 組織來存放空間的儲存庫，不要使用個人帳號或他人正在使用的組織。如果已有專用組織，直接進入下一步。',
      open: '開啟 GitHub 新增組織頁面',
    },
    install: {
      title: '將網站的 GitHub 應用程式安裝到這個組織',
      body: '開啟網站的 GitHub 應用程式頁面（在「連線」中設定的那個），點選「Install」，選擇這個組織，儲存庫範圍選擇「所有儲存庫」。安裝完成後，所在頁面網址末尾的數字即為安裝編號，例如 …/installations/12345678 中的 12345678，請記錄下來。',
    },
    id: {
      title: '填寫安裝編號',
      body: '填寫上一步記錄的數字，然後確認。確認後可在下方使用「檢查」按鈕再次驗證。',
      action: '設為網站儲存',
      needed: '請先填寫安裝編號（僅數字）。',
    },
  },
}
