// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

import type { ApiErrorTexts } from '../apiErrorsTypes.ts'

// One text for each error code the server can send (errorCodes.json is the list). Where the server says what a refusal
// is about, the text uses it.
export const apiErrorsZhTW: ApiErrorTexts = {
  // Any request.
  invalid: '要求的內容無效，請檢查後重試。',
  not_found: '找不到所要求的內容，它可能已被刪除或移動。',
  forbidden: '沒有權限執行此操作。',
  conflict: '內容剛剛在別處被修改，請重新開啟後重試。',
  exists: '已存在同名項，請更換名稱。',
  internal: '伺服器發生錯誤，請稍後再試。',
  unauthenticated: '使用者名稱或密碼不正確，或登入已失效。',
  unavailable: (p) =>
    p.wait ? `暫時無法連線，請 ${p.wait}後重試。你的內容不會遺失。` : '暫時無法連線，你的內容不會遺失，請稍後再試。',
  rate_limited: () => '請稍後再試。',
  busy: '正在處理中，請稍後再試。',
  ip_places_off: '所在地資料庫的來源為「不使用」。',
  ip_details_off: '線上檢視 IP 詳細資料已關閉。',
  ip_not_public: '這不是公用網路 IP，不會傳送任何內容。',
  ip_details_token: '線上來源未接受金鑰，或需要金鑰才能查詢。',
  ip_details_limit: '已達到線上來源的查詢上限，請稍後再試。',
  ip_details_unreachable: '無法從線上來源獲得結果，請稍後再試。',
  ip_places_key_required: '所選來源需要金鑰或帳號。',
  ip_places_secret_again: '地址或要求標頭已變更，請重新填寫金鑰。',
  request_failed: '要求失敗。',
  status: '對方傳回了無法使用的狀態。',
  no_text: '對方的回應中沒有可顯示的文字。',
  already_done: '此操作已經完成，請重新開啟此頁檢視結果。',
  timeout: '要求未能及時送達，請檢查網路連線後重試。',
  address_cannot_own: '不能把電子郵件地址設為擁有者。對方加入後才能設為擁有者。',
  already_invited: '已有一個待接受的邀請。',
  blocked_person: '你已封鎖此使用者，請先解除封鎖。',
  blocks_full: (p) => (p.limit ? `最多可封鎖 ${p.limit} 人。` : '無法封鎖更多使用者。'),
  invites_full: (p) =>
    p.limit ? `此空間已有 ${p.limit} 個待接受的邀請，請先撤回部分邀請。` : '此空間待接受的邀請過多，請先撤回部分邀請。',
  content_refused: (p) =>
    ['name', 'username', 'organizationName', 'organizationSlug'].includes(p.field ?? '')
      ? '此名稱無法使用，請更換。'
      : p.words
        ? `此內容無法公開，其中包含：${p.words}。請修改後重試。`
        : '此內容無法公開，請修改後重試。',
  words_full: (p) =>
    p.limit ? `每個字詞清單最多 ${p.limit} 個字詞，請先移除一些。` : '字詞清單已滿，請先移除一些字詞。',
  answer_reveals_secret: '對方的回應包含金鑰，已被拒絕。',
  not_cached: (p) =>
    p.wait ? `這個空間的內容還不在伺服器上，請 ${p.wait}後再試。` : '這個空間的內容還不在伺服器上，請稍後再試。',
  online_only: '連上網路後可用。',
  newer: '此裝置上的內容由較新版本的應用程式儲存。請更新應用程式後再開啟。',
  device_files_full: '等待傳送的檔案已佔滿此裝置上的附件空間。請連上網路傳送這些檔案後重試。',
  device_full: '此裝置的儲存空間已滿。請騰出空間後重試。',
  no_move: '該空間尚未移轉過。',
  restoring: (p) => (p.eta ? `這個空間正在還原，約 ${p.eta} 秒，請稍後再試。` : '這個空間正在還原，請稍後再試。'),
  history_incomplete:
    '這個空間的部分版本記錄不在伺服器上，也無法從原儲存庫取得，因此沒有連接新儲存庫。目前內容完整，未作任何變更。請先確認原儲存庫可以存取，然後重試。',
  archive_needs_remote: '沒有遠端儲存庫的空間中，頁面只有這一份副本，不能封存。請先為它連接遠端儲存庫。',
  temporarily_unavailable: (p) =>
    `${
      p.action === 'upload_attachment'
        ? '暫時無法上傳附件，請稍後再試。你正在編寫的內容會照常儲存，也可以先插入圖片連結。'
        : p.action === 'create_space'
          ? '暫時無法新增空間，請稍後再試。你已有的空間均可正常使用。'
          : '暫時無法完成，請稍後再試。'
    }${p.notified ? '已通知網站管理員。' : ''}`,

  // The apps and the offline copies of a device.
  app_refused: '此處不允許在這台裝置上使用 PetalBook 應用程式，請改用網頁版。',
  copy_removed: '組織管理員已要求移除此離線副本。',
  device_limit: '裝置或離線副本的數量已達上限。請登出不再使用的裝置，或移除不再需要的離線副本，然後重試。',
  signin_expired: '此次登入已過期，請重新開始。',
  join_waiting: '你已申請加入該組織，管理員核准後即可登入。',
  signin_failed: '登入未成功，請重試。',
  app_session_scope: '應用程式中無法進行此操作，請改用網頁版。',
  signin_unfinished: '登入尚未完成，請先完成剩餘步驟。',

  // Files and sizes.
  at_unknown: '空間在此期間回到了較早的狀態，請重新開始。',
  base_unknown: '空間中已經沒有這些變更所依據的版本。',
  blob_unknown: '伺服器上已經沒有某個附件的內容，請重新傳送。',
  change_too_large: '變更過大，無法一次傳送，請分批傳送。',
  form_unknown: '伺服器的版本比應用程式舊，無法識別這種變更。',
  staging_full: '等待使用的附件過多，請先傳送它們所屬的變更。',
  file_type_not_allowed: (p) =>
    p.name && p.type === ''
      ? `未新增「${p.name}」：此空間不允許沒有副檔名的檔案。`
      : p.name && p.type
        ? `未新增「${p.name}」：此空間不允許 .${p.type} 檔案。允許的類型：${p.types}。`
        : '此空間不允許這種類型的檔案。',
  file_content_mismatch: (p) =>
    p.name && p.type ? `未新增「${p.name}」：檔案內容與副檔名 .${p.type} 不符。` : '檔案內容與副檔名不符。',
  file_too_large: (p) =>
    p.name && p.size
      ? `「${p.name}」（${p.size}）超過了單一檔案的上限${p.limit ? ` ${p.limit}` : ''}。`
      : `檔案超過了單一檔案的上限${p.limit ? ` ${p.limit}` : ''}。`,
  drop_file_too_large: (p) => `這個檔案超過了中轉站單一檔案的上限${p.limit ? `（${p.limit}）` : ''}。`,
  drop_quota_exceeded: (p) =>
    `中轉站已滿${p.limit ? `（${p.used ? `已用 ${p.used}，` : ''}上限 ${p.limit}）` : ''}。請刪除一些項目，或等待它們到期。`,
  drop_full: '中轉站裡的項目數量已達上限。請刪除一些項目，或等待它們到期。',
  inbox_unavailable: '目前沒有可接收它的個人空間，未變更任何內容。',
  image_too_large: (p) => `圖片過大${p.limit ? `（上限 ${p.limit}）` : ''}：最大 1 MB，且不超過 4000 萬像素。`,
  image_type: '僅支援 PNG、JPEG、WebP 或 GIF 圖片（不支援 SVG）。',
  image_invalid: '無法讀取這張圖片，它可能已損壞。請更換圖片。',
  space_full: '這個空間已滿，無法存放更多內容。',
  export_forbidden: '你所在的組織不允許從此空間下載匯出檔案。',
  export_too_large: '內容過多，無法直接下載。請改為在背景產生。',
  export_pending: '你已有 2 個匯出正在產生。請等待其中一個完成，或在「我的匯出」中取消一個後重試。',
  export_limit: '你保留的匯出已達上限。請先在「我的匯出」中刪除一個後重試。',
  account_export_limit:
    '你的帳號資料正在產生、已經產生，或剛剛申請過。每 24 小時只能申請一次，頁面上會顯示剩餘等待時間。',
  insufficient_storage: '伺服器的儲存空間暫時不足，無法儲存新的匯出。請稍後重試。',
  exports_full: '匯出檔案已佔滿可用空間。請先刪除一些，或等待它們過期。',

  // Spaces, members and groups.
  space_disabled: '這個空間已被管理員停用。',
  no_permission: '你在這個空間裡的角色不允許這樣做。',
  prefs_full: '偏好設定已達上限（最多 100 項，共 256 KiB），這一項僅儲存在此裝置的 PetalBook 中。',
  no_organization: '這個空間不屬於任何組織。',
  list_limit: '清單中最多可以新增 1000 個空間，請先移除一個。',
  personal_space: '個人空間只屬於一個人，不能共用、轉讓或刪除。',
  last_owner: '空間至少需要一個擁有者，請先指定另一位擁有者。',
  owner_required: '沒有可還原的擁有者，請指定一位。',
  viewer_cannot_own: '唯讀成員不能擔任空間的擁有者：他們只能閱讀他人分享的內容。請選擇其他使用者。',
  owns_spaces: '他們仍是組織中某些空間的擁有者，而唯讀成員不能擔任擁有者。請先轉讓這些空間。',
  owner_not_allowed: '不能用這個擁有者。',
  user_not_found: '沒有這個使用者，或該使用者已被停用。請檢查使用者名稱。',
  user_disabled: '這個使用者已被停用，不能擁有空間。',
  view_as_read_only: '以他人身分檢視時只能讀取，不能修改。',
  view_as_ended: '這次檢視已經結束。',
  heir_required: '這個使用者仍擁有空間，請先指定接手的使用者。',
  range_not_satisfiable: '所要求的部分超出檔案範圍。',
  quota_exceeded: (p) =>
    p.quota === 'spaces' && String(p.limit) === '0'
      ? '這個組織不能有空間：空間數上限為 0。'
      : p.quota === 'spaces' && p.limit
        ? `空間數量已達上限（最多 ${p.limit} 個${p.used ? `，已有 ${p.used} 個` : ''}）。`
        : p.quota === 'bytes' || p.quota === 'pages'
          ? `${p.scope === 'tenant' ? '組織' : '空間的擁有者'}的${p.quota === 'bytes' ? '磁碟' : '頁數'}超出了上限${p.limit ? `（${p.used ? `${p.used}，` : ''}上限 ${p.limit}）` : ''}，這個空間現在是唯讀的：可以閱讀和刪除，不能儲存或新增。`
          : p.quota
            ? '已達到上限，不能再建立了。'
            : // Who has only a link or one page is told neither which quota nor any number.
              '此空間已滿，暫時無法儲存。',
  group_not_found: '沒有這個群組。',
  group_in_use: (p) => `這個群組仍在使用中${p.spaces ? `（${p.spaces} 個空間）` : ''}，請先移除對它的引用。`,
  group_limit: '群組的數量已達上限。',
  group_synced: '這個群組的成員由登入服務同步，不能手動修改。',
  group_source_conflict: '這個群組由 SCIM 同步。一個群組只能由 SCIM 或登入宣告其中之一來同步，不能同時使用兩者。',
  scim_token_limit: '一個組織最多有五個 SCIM 權杖，請先撤銷一個。',
  group_not_synced: '這個群組不是由登入服務同步的，不能這樣設定。',
  group_admin_viewer: '組織中的唯讀成員不能擔任群組管理員。',
  group_admin_inactive: '只有組織中狀態正常的成員才能擔任群組管理員。',
  group_restricted: '群組中含有自訂角色，或擁有管理空間或空間成員的權限時，只有組織管理員能修改群組內的成員。',
  member_via_group: '這個使用者是透過群組加入的，請在群組中移除。',
  default_tenant: '預設組織不能這樣改。',
  default_follows_site: '預設組織沒有單獨的設定，遵循全網站設定。如需變更，請修改全網站設定。',
  template_limit: '一個空間最多 200 個範本，請先刪除不用的範本。',
  template_too_large: '範本過大，最大 256 KiB。',
  template_not_found: '找不到這個範本，它可能剛剛被刪除。',
  todo_changed: '這項待辦事項已在別處被修改。頁面已顯示最新版本，請重新修改。',
  todos_full: '未完成的待辦事項數量已達上限。請先刪除或完成一些。',
  tag_changed: '這個標籤的頁面數已變化，請核對新的數字後再次確認。',
  views_full: '兩個標籤的檢視畫面合計超過了一個標籤的上限（20 個），請先刪除一些。',
  pin_limit: '一個資料夾最多釘選 20 個頁面，請先取消一個釘選。',
  page_people_limit: '此頁面分享的人數已達上限，請先移除部分使用者。',
  share_reference: '文字引用了此頁面以外的內容，無法儲存。',
  captcha_required: '請先完成驗證。',
  guest_content: '訪客不能新增其他網站的圖片，也不能新增或變更圖表。',
  guest_limit: '目前無法以訪客身分編輯此頁面，請稍後重試。',
  public_guest_edit: '公開網站上的頁面不能允許持有連結的任何人編輯。',
  remote_guest_edit: '此空間連接了遠端儲存庫，不能允許持有連結的任何人編輯。',
  link_limit: '短時間內變更過多。文字已保留，稍後將自動儲存。',
  link_pages_limit: (p) =>
    p.max
      ? `透過連結編輯時，一次最多處理 ${p.max} 個頁面，請減少頁面數量。`
      : '透過連結編輯時，一次不能處理這麼多頁面，請減少頁面數量。',
  tenant_limit: '組織數量已達上限。',
  feature_off: (p) => (p.feature ? `你的組織關閉了「${p.feature}」功能。` : '你的組織沒有這項功能。'),
  takeover_required: '只有空間的成員才能修改它的擁有者或遠端儲存庫。管理員需要先接管這個空間。',
  plan_in_use: '仍有組織在使用這個方案，請先為它們更換方案。',
  plan_limit: '方案數量已達上限。',
  tenant_not_empty: '這個組織中仍有使用者、空間、群組、邀請或資源回收筒中的內容，不能直接移除。',
  not_fixable: '這類問題不能在此處修復。',
  remote_required: (p) => {
    if (p.about === 'assets') {
      if (p.reason === 'one_way') return '附件已存放在自己的儲存庫中，不能改回統一存放。可以改為連線另一個儲存庫。'
      if (p.reason === 'new_space') return '請先由空間的擁有者連線附件儲存庫，再新增附件。'
      if (p.reason !== 'not_accepted') return '請先連線附件儲存庫。'
    }
    if (p.reason === 'one_way') return '這個空間已存放在自己的儲存庫中，不能改回統一存放。可以改為連線另一個儲存庫。'
    if (p.reason === 'new_space') return '新空間需要使用自己的儲存庫，請在建立時連線。'
    if (p.reason === 'not_accepted') return '這裡不接受這個儲存庫或連線方式。請使用管理員要求的平台上的儲存庫。'
    return '這個空間需要先連接遠端儲存庫。'
  },
  partial_unsupported: (p) => `${p.host ?? '這個主機'}不支援按需取得檔案內容，不能用於存放空間。管理員可以允許。`,
  storage_target_error: '組織的儲存位置無法建立儲存庫，未保留任何內容。請重試，或聯絡組織管理員。',
  move_cooldown: (p) =>
    p.when ? `該空間近期已移轉過，請在 ${p.when} 之後再行移轉。` : '該空間近期已移轉過。請在所示時間之後再行移轉。',
  no_connect: '該空間尚未連接過儲存庫。',
  credential_needed: '該次連線的權杖已不再儲存。請重新輸入權杖並連線。',
  remote_unavailable: '無法存取儲存庫。請確認儲存庫可用後重試。',
  stalled: '連線在多次嘗試後仍無進展，已結束。已上傳的內容會保留，可以重試。',
  remote_refused: '儲存庫拒絕了認證或上傳。',
  connection_refused: '平台拒絕了此次連線。',
  connection_not_allowed: '本伺服器的規則不允許此操作。',
  both_have_content: '空間與儲存庫各有內容。',
  attachments_stay: '此空間的附件將繼續儲存在 PetalBook 伺服器上，確認後方可繼續。',
  attachments_differ: '空間與另一位置的部分附件不一致。',
  attachments_not_allowed: '目標組織不允許附件儲存在目前位置。請先移轉附件，或變更該組織的設定。',
  // With `count`: the old repository is gone or cannot be read.
  attachments_unreachable: (p) =>
    p.replaced
      ? '原地址上現在是另一個儲存庫。只有舊儲存庫才有的檔案，要先把儲存庫名改回來才能取回（舊儲存庫還在時）。未做任何變更。'
      : p.count
        ? `原附件儲存庫無法讀取，有 ${p.count} 個附件${p.size ? `（${p.size}）` : ''}在伺服器上沒有副本。未做任何變更。`
        : '附件所在的儲存庫僅能在空間目前所屬的組織中存取。請先將空間或其附件移轉至 PetalBook 伺服器。',
  attachments_too_large: (p) =>
    p.inHistory
      ? `版本記錄中有檔案超過平台單一檔案${p.limit ? ` ${p.limit} ` : '大小'}的上限，移除目前附件無法解決。請聯絡管理員。`
      : p.limit
        ? `${p.count ? `有 ${p.count} 個附件` : '部分附件'}超過平台單一檔案 ${p.limit} 的上限，未做任何變更。請移除或取代後重試。`
        : '部分附件超過平台單一檔案的大小上限，未做任何變更。請移除或取代後重試。',
  attachment_too_large: '附件儲存庫因檔案過大拒絕接收。附件仍儲存在伺服器上。',
  attachment_missing: '伺服器上有附件遺漏或損壞。請以相同名稱重新上傳或將其移除，然後重新開始移轉。',
  may_follow_either: '在管理員重新啟動伺服器之前，空間可能跟隨兩個儲存庫中的任意一個。內容沒有遺失。',
  saved_here_only: '在管理員重新啟動伺服器之前，空間僅儲存在本伺服器上。內容沒有遺失。',
  remote_changed: '連線期間，儲存庫內容已被他人修改。對方的修改未受影響。',
  space_changed: '連線期間，空間或其儲存庫設定發生了變化，因此未建立連線。',
  space_gone: '連線期間，該空間已被刪除或停用。',
  repo_in_use: '這個儲存庫已是另一個空間的遠端儲存庫，請改用一個專用的儲存庫。',
  no_storage_target: '你的組織尚未設定儲存目標。請讓組織管理員先設定，或選擇其他存放位置。',
  no_site_storage: '網站尚無可用的儲存組織。請讓網站管理員先設定，或選擇其他存放位置。',
  account_in_use: '這個 GitHub 帳號已連接到本伺服器上的另一個使用者。',
  different_account: '你連接的是另一個 GitHub 帳號，而且有空間透過那個連線同步。請先中斷該連線。',
  device_flow_pending: '正在等待你在 GitHub 上核准。',
  device_flow_expired: '驗證碼已過期，或沒有等待中的登入。請重新開始。',
  confirm_stale: '確認之後情況已發生變化，請重新確認。',
  confirm_required: '這個功能正在使用中。請先檢視將停止的內容，再確認。',
  confirm_mismatch: '輸入的使用者名稱與帳號不一致。',
  username_change_limit: (p) => (p.date ? `${p.date} 之後可以再次變更使用者名稱。` : '暫時不能再次變更使用者名稱。'),
  username_reserved: '此使用者名稱不可用。',
  deletion_blocked: '帳號暫時無法刪除，請先處理頁面上列出的事項。',

  // Settings.
  setting_locked: '這項設定已被上一級鎖定，不能修改。',
  setting_restricted: '這項設定超出了上一級允許的範圍。',
  setting_above_max: '這個值超過了上限，請先提高上限。',
  setting_until_past: '這條規則的結束時間已過：請設定一個更晚的結束時間，或不設定結束時間。',
  setting_rule_needs_max: '方案或計費為這個設定指定的規則必須設定上限或鎖定。',
  mail_not_configured: '尚未設定寄信，因此不能執行此操作。',
  needs_mail: '尚未設定寄信，因此現在不能開啟。',
  welcome_space_unknown: '找不到這個可用作歡迎頁面的空間。請選擇本組織的一個共用空間。',
  welcome_too_large: '這個空間過大，不能用作歡迎頁面：最多 200 頁、50 MB 附件。',
  needs_tenancy: '「允許有多個組織」開關尚未開啟，因此暫時無法開啟此項。',
  slug_reserved: '這個名稱為保留名稱，請更換。',
  slug_taken: '這個地址已被佔用，請更換。',
  publishing_off: '這個空間未開啟公開頁面，請先到它的公開設定中開啟。',
  site_decision: '此操作由本網站的管理員執行，只有網站管理員可以解除。',
  publish_too_large: '這個空間的公開頁面數量過多或體積過大，請先取消公開一些頁面再重試。',
  org_limit: '組織數量已達上限，不能再建立組織。',
  mail_insecure: '寄信連線未加密，請改用加密連線。',
  mail_host_not_public: '寄件伺服器必須使用公用網路位址，不能使用本機或內部網路位址。',
  mail_from_required: '請填寫寄件者地址。',
  mail_needs_public_url: '郵件中的連結需要指向公開網址，請使用 --public-url 啟動伺服器。',
  public_url_required: '登入服務需要公開網址，請使用 --public-url 啟動伺服器。',
  public_url_needed: '需要先設定伺服器的公開網址（--public-url）。',
  oidc_issuer_invalid: '登入服務的網址必須是 https。',
  template_unknown: '沒有這個登入範本。',
  target_taken: '另一個空間已經在發布到這個儲存庫的這個分支。',
  target_unreachable: '使用這個認證無法發布到該儲存庫。',
  template_fixed: '由範本建立的提供者，其簽發者和地址來自範本，不能修改。',
  apple_key_invalid: '金鑰必須是 Apple 提供的 .p8 檔案。',
  saml_metadata_invalid: '登入服務的中繼資料無效。',
  saml_needs_https: 'SAML 需要 https 的公開網址。',
  domain_required: '請先驗證網域：這需要一個已驗證的網域。',
  domain_public: '這是公共電子郵件服務的網域，任何人都可以在該網域下擁有地址，因此任何組織都不能認領。',
  domain_suffix:
    '這是公共後綴（例如 co.uk 或 github.io），任何人都可以在其下註冊名稱。請認領該後綴下屬於你自己的網域。',
  domain_exists: '這個組織已認領過這個網域。',
  domain_limit: '一個組織最多認領 20 個網域。',
  domain_claimed: '另一個組織已驗證了這個網域。網站管理員可以將它轉移過來。',
  domain_code_expired: '驗證碼已過期。請產生新的驗證碼並發布。',
  passkey_app_host: '通行密鑰只能在應用程式自己的地址上使用，請在該地址繼續操作。',
  host_taken: '這個地址已被另一個組織佔用，或它是伺服器自己的地址。',
  host_exists: '這個組織已新增過這個地址。',
  host_limit: '一個組織最多有 5 個自己的地址。',
  host_code_expired: '驗證碼已過期。請刪除這個地址後重新新增，以獲得新的驗證碼。',
  host_not_verified: '這個地址尚未驗證，因此不能在該地址開啟這個組織。',
  domain_verified: '這個網域已驗證，它的記錄保持不變。',
  domain_managed: '這個電子郵件網域的地址由一個組織管理。請讓該組織將你加入，而不是另建一個組織。',
  join_pending: '你已申請加入這個組織。請等待答覆，或先撤回該申請。',
  already_member: '已經是成員。',
  invite_new_account: '這份邀請需要新增一個帳號，已有的帳號不能接受它。',
  invite_other_address: '這份邀請傳送到了另一個電子郵件地址。請使用擁有該地址的帳號登入，或先在這個帳號上驗證該地址。',
  account_in_recycle_bin: '使用該電子郵件的帳號在資源回收筒中，請聯絡網站管理員。',
  address_needs_invite: '只能填寫本組織已驗證網域下的電子郵件地址。其他地址請改用邀請。',
  invite_code_required: '請先用驗證碼確認邀請的電子郵件地址。',
  sign_in_required: '已有帳號使用這份邀請所發往的電子郵件地址。請登入該帳號以接受邀請。',
  join_not_allowed: '你已驗證的電子郵件地址不能以這種方式加入這個組織。',
  join_address_changed: '提出申請時用的地址已不是該帳號已驗證的地址。請拒絕這份申請。',
  join_person_gone: '提出申請的人已沒有可以加入的帳號。請拒絕這份申請。',
  session_scoped: '這次登入只用於一個組織。請用你自己的密碼、通行密鑰或登入方式登入，才能使用帳號的其餘部分。',
  join_decided: '這份申請已不在等待處理：已處理、已撤回、已取消，或已過期。',
  join_limit: '這個組織等待處理的加入申請過多，請稍後再試。',
  tenant_disabled: '這個組織已停用，目前不能加入。',
  already_linked: '你在這個提供者已關聯了一個帳號。請先取消關聯，再關聯另一個。',
  last_method: '這是最後一種登入方式。請先設定密碼或關聯另一種登入方式。',
  github_app_client: '這個提供者的用戶端就是 GitHub 應用程式的用戶端：請在儲存庫提供者裡改應用程式的設定。',
  account_not_held: '只有網站管理員能處理一個人的帳號。組織只管理成員關係：角色、暫停、移出。',
  last_admin: '至少需要保留一位管理員：請先指定另一位管理員。',
  invalid_role: '組織不能建立這樣的角色，請檢查名稱、說明和權限。',
  role_exists: '本組織中已存在同名角色。',
  role_in_use: '仍有空間成員或使用者群組持有這個角色，請選擇替代它的角色。',
  role_limit: '組織或個人擁有的角色已達上限。',
  local_admin_required: '需要先有一位能用密碼登入的管理員，才能進行此設定。',
  last_emergency_account: '這個組織要求單一登入，至少需要保留一個緊急帳號。',
  emergency_required: '請先指定一個緊急帳號：這個組織一旦要求單一登入，身分提供者出現故障時，需要透過它重新進入。',
  emergency_not_ready: '緊急帳號必須是同時具有密碼和通行密鑰、狀態正常的管理員。',
  emergency_limit: '一個組織最多有兩個緊急帳號。',
  emergency_scope: '緊急存取只能使用組織的管理功能。如需使用其他內容，請透過它的單一登入來登入。',
  not_emergency_account: '你不是這個組織的緊急帳號。',
  emergency_not_needed: '這個組織目前不要求單一登入，或這個工作階段已透過單一登入驗證。',
  emergency_password_required: '緊急存取必須從使用密碼登入的工作階段開始：請使用密碼重新登入。',
  sso_only_with_registration: '關閉密碼登入後，沒有使用者能完成組織的註冊，請先關閉自助建立組織。',
  sso_provider_required: '請先為這個組織開啟單一登入（自有的，或網站提供給它的），否則它的成員無法登入。',
  sso_required: '這個組織的成員須透過單一登入進入，不能使用密碼註冊或登入。',
  provider_unavailable: '提出這個申請時使用的登入方式，已不能在這個組織中使用。',
  captcha_failed: '人機驗證未通過，請重試。',
  captcha_needed: '這個組織的表單要求驗證碼，而網站的服務沒有可用的金鑰。請先設定網站的金鑰，或關閉這些表單的驗證碼。',
  captcha_not_configured: '請先儲存網站金鑰和金鑰。',
  captcha_needs_public_url: '第三方驗證碼依公開網址驗證，請使用 --public-url 啟動伺服器。',
  captcha_secret_required: '請填寫驗證碼服務的金鑰。',
  captcha_site_key_required: '請填寫驗證碼服務的網站金鑰。',

  // Signing in and accounts.
  local_login_refused: '這個帳號不能使用密碼登入，請透過登入服務進入。',
  registration_closed: '註冊已關閉：目前不能建立帳號，邀請連結也不可用。',
  invite_required: '這裡的帳號只能憑邀請建立。請開啟邀請中的連結，或請管理員邀請你。',
  people_limit: '這個組織的人數已達上限。',
  email_domain_not_verified: '這個電子郵件不在該組織已驗證的網域下，其單一登入無法與這個帳號相符。請先驗證網域。',
  sso_default_tenant: '要求單一登入時，不能手動建立預設組織中的帳號：這些使用者須自行透過單一登入來登入。',
  site_admin_explicit: '在預設組織中建立管理員時，須明確指定是否為網站管理員。',
  password_reset_off: '未開放重設密碼。',
  email_domain_not_allowed: '這個電子郵件的網域不在允許的範圍內。',
  email_unverified: '這個電子郵件尚未驗證。',
  email_verified: '這個電子郵件已驗證。',
  email_limit: '一個帳號最多 10 個電子郵件。',
  primary_email: '主要電子郵件不能刪除；請先將另一個電子郵件設為主要電子郵件。',
  email_taken: '另一個帳號已在使用這個電子郵件。',
  email_not_ascii: '這個伺服器不接受含非 ASCII 字元的電子郵件。',
  terms_required: '請先同意服務條款。',
  approval_pending: '需要另一位管理員先核准。',
  passkey_required: '這個帳號必須先用通行密鑰登入。',
  account_disabled: '此帳號已被網站管理員停用，只能下載帳號資料和登出。',
  tenant_sso_required: '這個組織要求先用它的單一登入驗證。',
  session_expired_for_tenant: '你在這個組織的驗證已過期，請重新驗證。',
  no_passkey: '你還沒有通行密鑰，請先在安全設定裡新增一個。',
  passkey_not_presentable: '未出示原有通行密鑰時新增的通行密鑰，不能用於驗證這次登入。請使用你之前已有的通行密鑰。',
  password_change_required: '請先變更為你自己設定的密碼，再繼續。',
  passkey_failed: '通行密鑰驗證未通過。',
  passkey_unavailable: '這個帳號沒有可用的通行密鑰，不能要求它。',
  passkey_requirement_unsatisfiable: '有使用者尚未設定通行密鑰，目前不能要求所有使用者使用。',
  reverify_required: '請再驗證一次身分，才能繼續。',
  reverify_failed: '驗證未通過，請重試。',
  email_code_failed: '驗證碼不正確或已過期，請重新取得驗證碼。',
  email_code_off: '此處不提供電子郵件驗證碼登入。',
  signup_expired: '此次註冊已過期，請重新取得驗證碼。',
  no_password: '這個帳號沒有密碼，請用其他方式驗證。',
  no_verified_email: '這個帳號沒有已驗證的電子郵件，無法傳送驗證碼。',
  too_many_passkeys: '通行密鑰數量已達上限。',
  token_limit: '你正在使用的權杖數量過多，請先撤銷一個。',
  token_expired: '這個權杖已過期。',
  token_invalid: '這不是本伺服器簽發的權杖。',
  token_revoked: '這個授權已被撤銷。',
  token_owner_disabled: '這個授權所屬的帳號已被停用。',
  token_scope: '這個權杖的範圍不包括這裡。',

  // Connections and repositories.
  provider_not_configured: '伺服器還沒有設定這個平台。',
  not_connected: '你尚未連接這個平台的帳號，請先到設定中連線。',
  provider_refused: (p) => `${p.provider ?? '這個平台'}拒絕了要求，請檢查帳號的權限。`,
  provider_error: (p) => `${p.provider ?? '這個平台'}發生錯誤，請稍後再試。`,
  provider_in_use: (p) =>
    `仍有帳號透過這個平台登入或連線${p.accounts ? `（${p.accounts} 個帳號）` : ''}，請先處理這些帳號。`,
  provider_limit: '這種平台的數量已達上限。',
  rotation_in_progress: '已有一次金鑰輪換正在進行。請先完成或取消它。',
  no_rotation: '目前沒有進行中的金鑰輪換。',
  rotation_too_early: '身分提供者需要時間讀取下一張憑證。請一天後再完成；如果已將憑證提供給它，也可以立即完成。',
  secret_unreadable: '這台伺服器的金鑰無法讀取該提供者的簽署金鑰。',
  saml_logout_refused: '登出要求被拒絕。',
  provider_host_mismatch:
    '已有使用者在這個 GitHub 提供者目前的主機上關聯了帳號，因此它不能改用另一個 GitHub 主機。請先刪除這個提供者，或移除它已關聯的帳號。',
  subject_fixed:
    '已有帳號關聯到這個提供者，所以主體的路徑和使用者資訊網址的主機不能再改。請先刪除這個提供者，或移除它已關聯的帳號。',
  name_taken: '這個名稱已被佔用，請更換。',
  ref_refused: 'GitHub 拒絕變更分支或標籤：組織或儲存庫的規則對其進行了保護。',
  push_failed: '無法將內容推送到儲存庫，空間未建立。',
  repo_not_in_installation: '這個儲存庫不在已安裝的應用程式範圍內，請在平台上將它加入。',
  app_not_installed: '這個應用程式尚未安裝到該帳號上，請先安裝。',
  app_not_allowed: '不允許此應用程式連線。',
  app_missing_permission: (p) =>
    `應用程式缺少權限${p.permission ? `「${p.permission}」` : ''}，請在平台上更新應用程式的權限。`,
  app_rejected: '平台不接受這個應用程式的資訊，請檢查後重試。',
  client_rejected: '平台拒絕了這次授權。',
  client_too_old: '此版本的應用程式已不受支援。請更新應用程式。',
  page_format_newer: '此頁面由較新版本的 PetalBook 建立，目前版本不能修改。',
  key_invalid: '這不是有效的私密金鑰。',
  connection_expired: '你與這個平台的連線已失效，請重新連線。',
  connection_missing: '這個連線已不存在。',
  installation_gone: '應用程式已從該帳號上解除安裝。',
  installation_taken: '這個 GitHub 安裝已連接到這台伺服器上的另一個組織或個人。',
  not_installer: '只有在 GitHub 組織上安裝了 App 的人才能連接它的安裝。',

  // The daily text.
  bad_language: '這不是有效的語言標記。',
  api_not_found: '沒有這個介面。',
  bucket_check_failed: '儲存貯體未通過檢查，因此未儲存。',
  builtin: '內建介面的這一項是固定的，不能修改。',
  header_reenter: (p) => `請重新填寫要求標頭${p.header ? ` ${p.header}` : ''}的值：地址已變化，舊的值不會沿用。`,
  header_missing: (p) => `要求標頭${p.header ? ` ${p.header}` : ''}還沒有值。`,
  not_json: '對方的回應不是 JSON。',
  too_large: '回應過大。',
  path_error: (p) => `${p.field ? `「${p.field}」的` : ''}取值路徑無效。`,
  path_reveals_secret: (p) => `${p.field ? `「${p.field}」的` : ''}取值路徑會把金鑰顯示出來，已被拒絕。`,
  link_uses_header: '連結不能用帶要求標頭的介面。',
  skip_too_large: '要跳過的內容過多。',
  in_use: '這個空間仍在使用中，請稍後再試。',
  external_path: '這個空間存放在你自己的資料夾中，檔案需要你手動刪除。',
  sync_unrelated:
    '這個儲存庫有自己的歷史記錄，與這個空間沒有任何共同之處，無法合併。未變更任何內容。請改用一個空儲存庫，或將它作為新空間加入。',
  sync_auth: '儲存庫拒絕了金鑰或權杖，或該認證無權看到這個儲存庫。請檢查地址和認證擁有的權限（同步需要寫入權限）。',
  sync_hostkey: '儲存庫主機的金鑰與之前信任的不一致，未傳送任何內容。如果主機確實更換了金鑰，請先中斷連線再重新連線。',
  sync_dirty: '這個空間中有些檔案是在 PetalBook 之外被修改的，同步會覆蓋它們。請先將這些修改提交到 Git，再重新同步。',
  sync_busy: '儲存庫正處於在別處發起的合併或重定基底過程中。請先完成或取消它，再同步。',
  sync_case:
    '儲存庫中有兩個檔案名稱僅大小寫不同，而這台裝置將它們視為同一個檔案。請在儲存庫中重新命名其中一個，再同步。',
  sync_moved: '同步期間儲存庫持續變化，請稍後再試。',
  sync_nobranch: '儲存庫中已不存在這個空間同步的分支。請檢查分支名，或重新連線。',
  sync_failed: '同步未完成。',
  announcement_state: '公告目前無法進行此操作，請重新開啟後檢視其狀態。',
  announcement_problems: '公告暫時無法傳送，請修正標出的問題後重新傳送。',
}
