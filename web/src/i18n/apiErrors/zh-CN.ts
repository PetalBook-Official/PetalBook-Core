import type { ApiErrorTexts } from '../apiErrorsTypes.ts'

// One text for each error code the server can send (errorCodes.json is the list). Where the server says what a refusal
// is about, the text uses it.
export const apiErrorsZhCN: ApiErrorTexts = {
  // Any request.
  invalid: '请求的内容无效，请检查后重试。',
  not_found: '找不到所请求的内容，它可能已被删除或移动。',
  forbidden: '没有权限执行此操作。',
  conflict: '内容刚刚在别处被修改，请重新打开后重试。',
  exists: '已存在同名项，请更换名称。',
  internal: '服务器发生错误，请稍后再试。',
  unauthenticated: '用户名或密码不正确，或登录已失效。',
  unavailable: (p) =>
    p.wait ? `暂时无法连接，请 ${p.wait}后重试。你的内容不会丢失。` : '暂时无法连接，你的内容不会丢失，请稍后再试。',
  rate_limited: () => '请稍后再试。',
  busy: '正在处理中，请稍后再试。',
  ip_places_off: '归属地数据库的来源为“不使用”。',
  ip_details_off: '在线查看 IP 详情已关闭。',
  ip_not_public: '这不是公网 IP，不会发送任何内容。',
  ip_details_token: '在线来源未接受密钥，或需要密钥才能查询。',
  ip_details_limit: '已达到在线来源的查询上限，请稍后再试。',
  ip_details_unreachable: '无法从在线来源获得结果，请稍后再试。',
  ip_places_key_required: '所选来源需要密钥或账号。',
  ip_places_secret_again: '地址或请求头已更改，请重新填写密钥。',
  request_failed: '请求失败。',
  status: '对方返回了无法使用的状态。',
  no_text: '对方的响应中没有可显示的文字。',
  already_done: '此操作已经完成，请重新打开此页查看结果。',
  timeout: '请求未能及时送达，请检查网络连接后重试。',
  address_cannot_own: '不能把邮箱地址设为所有者。对方加入后才能设为所有者。',
  already_invited: '已有一个待接受的邀请。',
  blocked_person: '你已屏蔽此用户，请先取消屏蔽。',
  blocks_full: (p) => (p.limit ? `最多可屏蔽 ${p.limit} 人。` : '无法屏蔽更多用户。'),
  invites_full: (p) =>
    p.limit ? `此空间已有 ${p.limit} 个待接受的邀请，请先撤回部分邀请。` : '此空间待接受的邀请过多，请先撤回部分邀请。',
  content_refused: (p) =>
    ['name', 'username', 'organizationName', 'organizationSlug'].includes(p.field ?? '')
      ? '此名称无法使用，请更换。'
      : p.words
        ? `此内容无法公开，其中包含：${p.words}。请修改后重试。`
        : '此内容无法公开，请修改后重试。',
  words_full: (p) => (p.limit ? `每个词表最多 ${p.limit} 个词语，请先移除一些。` : '词表已满，请先移除一些词语。'),
  answer_reveals_secret: '对方的响应包含密钥，已被拒绝。',
  not_cached: (p) =>
    p.wait ? `这个空间的内容还不在服务器上，请 ${p.wait}后再试。` : '这个空间的内容还不在服务器上，请稍后再试。',
  online_only: '联网后可用。',
  newer: '此设备上的内容由更新版本的应用保存。请更新应用后再打开。',
  device_files_full: '等待发送的文件已占满此设备上的附件空间。请联网发送这些文件后重试。',
  device_full: '此设备的存储空间已满。请腾出空间后重试。',
  no_move: '该空间尚未迁移过。',
  restoring: (p) => (p.eta ? `这个空间正在恢复，约 ${p.eta} 秒，请稍后再试。` : '这个空间正在恢复，请稍后再试。'),
  history_incomplete:
    '这个空间的部分历史版本不在服务器上，也无法从原仓库获取，因此没有连接新仓库。当前内容完整，未作任何更改。请先确认原仓库可以访问，然后重试。',
  archive_needs_remote: '没有远端仓库的空间中，页面只有这一份副本，不能归档。请先为它连接远端仓库。',
  temporarily_unavailable: (p) =>
    `${
      p.action === 'upload_attachment'
        ? '暂时无法上传附件，请稍后再试。你正在编写的内容会照常保存，也可以先插入图片链接。'
        : p.action === 'create_space'
          ? '暂时无法新建空间，请稍后再试。你已有的空间均可正常使用。'
          : '暂时无法完成，请稍后再试。'
    }${p.notified ? '已通知站点管理员。' : ''}`,

  // The apps and the offline copies of a device.
  app_refused: '此处不允许在这台设备上使用 PetalBook 应用，请改用网页版。',
  copy_removed: '组织管理员已要求移除此离线副本。',
  device_limit: '设备或离线副本的数量已达上限。请退出不再使用的设备，或移除不再需要的离线副本，然后重试。',
  signin_expired: '此次登录已过期，请重新开始。',
  join_waiting: '你已申请加入该组织，管理员批准后即可登录。',
  signin_failed: '登录未成功，请重试。',
  app_session_scope: '应用中无法进行此操作，请改用网页版。',
  signin_unfinished: '登录尚未完成，请先完成剩余步骤。',

  // Files and sizes.
  at_unknown: '空间在此期间回到了较早的状态，请重新开始。',
  base_unknown: '空间中已经没有这些改动所依据的版本。',
  blob_unknown: '服务器上已经没有某个附件的内容，请重新发送。',
  change_too_large: '改动过大，无法一次发送，请分批发送。',
  form_unknown: '服务器的版本比应用旧，无法识别这种改动。',
  staging_full: '等待使用的附件过多，请先发送它们所属的改动。',
  file_type_not_allowed: (p) =>
    p.name && p.type === ''
      ? `未添加「${p.name}」：此空间不允许没有扩展名的文件。`
      : p.name && p.type
        ? `未添加「${p.name}」：此空间不允许 .${p.type} 文件。允许的类型：${p.types}。`
        : '此空间不允许这种类型的文件。',
  file_content_mismatch: (p) =>
    p.name && p.type ? `未添加「${p.name}」：文件内容与扩展名 .${p.type} 不符。` : '文件内容与扩展名不符。',
  file_too_large: (p) =>
    p.name && p.size
      ? `「${p.name}」（${p.size}）超过了单个文件的上限${p.limit ? ` ${p.limit}` : ''}。`
      : `文件超过了单个文件的上限${p.limit ? ` ${p.limit}` : ''}。`,
  drop_file_too_large: (p) => `这个文件超过了中转站单个文件的上限${p.limit ? `（${p.limit}）` : ''}。`,
  drop_quota_exceeded: (p) =>
    `中转站已满${p.limit ? `（${p.used ? `已用 ${p.used}，` : ''}上限 ${p.limit}）` : ''}。请删除一些项目，或等待它们到期。`,
  drop_full: '中转站里的项目数量已达上限。请删除一些项目，或等待它们到期。',
  inbox_unavailable: '当前没有可接收它的个人空间，未改动任何内容。',
  image_too_large: (p) => `图片过大${p.limit ? `（上限 ${p.limit}）` : ''}：最大 1 MB，且不超过 4000 万像素。`,
  image_type: '仅支持 PNG、JPEG、WebP 或 GIF 图片（不支持 SVG）。',
  image_invalid: '无法读取这张图片，它可能已损坏。请更换图片。',
  space_full: '这个空间已满，无法存放更多内容。',
  export_forbidden: '你所在的组织不允许从此空间下载导出文件。',
  export_too_large: '内容过多，无法直接下载。请改为在后台生成。',
  export_pending: '你已有 2 个导出正在生成。请等待其中一个完成，或在「我的导出」中取消一个后重试。',
  export_limit: '你保留的导出已达上限。请先在「我的导出」中删除一个后重试。',
  account_export_limit:
    '你的账号数据正在生成、已经生成，或刚刚申请过。每 24 小时只能申请一次，页面上会显示剩余等待时间。',
  insufficient_storage: '服务器的存储空间暂时不足，无法保存新的导出。请稍后重试。',
  exports_full: '导出文件已占满可用空间。请先删除一些，或等待它们过期。',

  // Spaces, members and groups.
  space_disabled: '这个空间已被管理员停用。',
  no_permission: '你在这个空间里的角色不允许这样做。',
  prefs_full: '偏好设置已达上限（最多 100 项，共 256 KiB），这一项仅保存在此设备的 PetalBook 中。',
  no_organization: '这个空间不属于任何组织。',
  list_limit: '列表中最多可以添加 1000 个空间，请先移除一个。',
  personal_space: '个人空间只属于一个人，不能共享、转让或删除。',
  last_owner: '空间至少需要一个所有者，请先指定另一位所有者。',
  owner_required: '没有可恢复的所有者，请指定一位。',
  viewer_cannot_own: '只读成员不能担任空间的所有者：他们只能阅读他人分享的内容。请选择其他用户。',
  owns_spaces: '他们仍是组织中某些空间的所有者，而只读成员不能担任所有者。请先转让这些空间。',
  owner_not_allowed: '不能用这个所有者。',
  user_not_found: '没有这个用户，或该用户已被停用。请检查用户名。',
  user_disabled: '这个用户已被停用，不能拥有空间。',
  view_as_read_only: '以他人身份查看时只能读取，不能修改。',
  view_as_ended: '这次查看已经结束。',
  heir_required: '这个用户仍拥有空间，请先指定接手的用户。',
  range_not_satisfiable: '所请求的部分超出文件范围。',
  quota_exceeded: (p) =>
    p.quota === 'spaces' && String(p.limit) === '0'
      ? '这个组织不能有空间：空间数上限为 0。'
      : p.quota === 'spaces' && p.limit
        ? `空间数量已达上限（最多 ${p.limit} 个${p.used ? `，已有 ${p.used} 个` : ''}）。`
        : p.quota === 'bytes' || p.quota === 'pages'
          ? `${p.scope === 'tenant' ? '组织' : '空间的所有者'}的${p.quota === 'bytes' ? '磁盘' : '页数'}超出了上限${p.limit ? `（${p.used ? `${p.used}，` : ''}上限 ${p.limit}）` : ''}，这个空间现在是只读的：可以阅读和删除，不能保存或添加。`
          : p.quota
            ? '已达到上限，不能再创建了。'
            : // Who has only a link or one page is told neither which quota nor any number.
              '此空间已满，暂时无法保存。',
  group_not_found: '没有这个组。',
  group_in_use: (p) => `这个组仍在使用中${p.spaces ? `（${p.spaces} 个空间）` : ''}，请先移除对它的引用。`,
  group_limit: '组的数量已达上限。',
  group_synced: '这个组的成员由登录服务同步，不能手动修改。',
  group_source_conflict: '这个组由 SCIM 同步。一个组只能由 SCIM 或登录声明其中之一来同步，不能同时使用两者。',
  scim_token_limit: '一个组织最多有五个 SCIM 令牌，请先撤销一个。',
  group_not_synced: '这个组不是由登录服务同步的，不能这样设置。',
  group_admin_viewer: '组织中的只读成员不能担任组管理员。',
  group_admin_inactive: '只有组织中状态正常的成员才能担任组管理员。',
  group_restricted: '组中含有自定义角色，或拥有管理空间或空间成员的权限时，只有组织管理员能修改组内的成员。',
  member_via_group: '这个用户是通过组加入的，请在组中移除。',
  default_tenant: '默认组织不能这样改。',
  default_follows_site: '默认组织没有单独的设置，遵循全站设置。如需更改，请修改全站设置。',
  template_limit: '一个空间最多 200 个模板，请先删除不用的模板。',
  template_too_large: '模板过大，最大 256 KiB。',
  template_not_found: '找不到这个模板，它可能刚刚被删除。',
  todo_changed: '这条待办已在别处被修改。页面已显示最新版本，请重新修改。',
  todos_full: '未完成的待办数量已达上限。请先删除或完成一些。',
  tag_changed: '这个标签的页面数已变化，请核对新的数字后再次确认。',
  views_full: '两个标签的视图合计超过了一个标签的上限（20 个），请先删除一些。',
  pin_limit: '一个文件夹最多置顶 20 个页面，请先取消一个置顶。',
  page_people_limit: '此页面分享的人数已达上限，请先移除部分用户。',
  share_reference: '文本引用了此页面以外的内容，无法保存。',
  captcha_required: '请先完成验证。',
  guest_content: '访客不能添加其他网站的图片，也不能添加或更改图表。',
  guest_limit: '当前无法以访客身份编辑此页面，请稍后重试。',
  public_guest_edit: '公开站点上的页面不能允许持有链接的任何人编辑。',
  remote_guest_edit: '此空间连接了远程仓库，不能允许持有链接的任何人编辑。',
  link_limit: '短时间内更改过多。文本已保留，稍后将自动保存。',
  link_pages_limit: (p) =>
    p.max
      ? `通过链接编辑时，一次最多处理 ${p.max} 个页面，请减少页面数量。`
      : '通过链接编辑时，一次不能处理这么多页面，请减少页面数量。',
  tenant_limit: '组织数量已达上限。',
  feature_off: (p) => (p.feature ? `你的组织关闭了「${p.feature}」功能。` : '你的组织没有这项功能。'),
  takeover_required: '只有空间的成员才能修改它的所有者或远程仓库。管理员需要先接管这个空间。',
  plan_in_use: '仍有组织在使用这个套餐，请先为它们更换套餐。',
  plan_limit: '套餐数量已达上限。',
  tenant_not_empty: '这个组织中仍有用户、空间、组、邀请或回收站中的内容，不能直接移除。',
  not_fixable: '这类问题不能在此处修复。',
  remote_required: (p) => {
    if (p.about === 'assets') {
      if (p.reason === 'one_way') return '附件已存放在自己的仓库中，不能改回统一存放。可以改为连接另一个仓库。'
      if (p.reason === 'new_space') return '请先由空间的所有者连接附件仓库，再添加附件。'
      if (p.reason !== 'not_accepted') return '请先连接附件仓库。'
    }
    if (p.reason === 'one_way') return '这个空间已存放在自己的仓库中，不能改回统一存放。可以改为连接另一个仓库。'
    if (p.reason === 'new_space') return '新空间需要使用自己的仓库，请在创建时连接。'
    if (p.reason === 'not_accepted') return '这里不接受这个仓库或连接方式。请使用管理员要求的平台上的仓库。'
    return '这个空间需要先连接远程仓库。'
  },
  partial_unsupported: (p) => `${p.host ?? '这个主机'}不支持按需获取文件内容，不能用于存放空间。管理员可以允许。`,
  storage_target_error: '组织的存储位置无法创建仓库，未保留任何内容。请重试，或联系组织管理员。',
  move_cooldown: (p) =>
    p.when ? `该空间近期已迁移过，请在 ${p.when} 之后再行迁移。` : '该空间近期已迁移过。请在所示时间之后再行迁移。',
  no_connect: '该空间尚未连接过仓库。',
  credential_needed: '该次连接的令牌已不再保存。请重新输入令牌并连接。',
  remote_unavailable: '无法访问仓库。请确认仓库可用后重试。',
  stalled: '连接在多次尝试后仍无进展，已结束。已上传的内容会保留，可以重试。',
  remote_refused: '仓库拒绝了凭据或上传。',
  connection_refused: '平台拒绝了此次连接。',
  connection_not_allowed: '本服务器的规则不允许此操作。',
  both_have_content: '空间与仓库各有内容。',
  attachments_stay: '此空间的附件将继续保存在 PetalBook 服务器上，确认后方可继续。',
  attachments_differ: '空间与另一位置的部分附件不一致。',
  attachments_not_allowed: '目标组织不允许附件保存在当前位置。请先迁移附件，或更改该组织的设置。',
  // With `count`: the old repository is gone or cannot be read.
  attachments_unreachable: (p) =>
    p.replaced
      ? '原地址上现在是另一个仓库。只有旧仓库才有的文件，要先把仓库名改回来才能取回（旧仓库还在时）。未做任何改动。'
      : p.count
        ? `原附件仓库无法读取，有 ${p.count} 个附件${p.size ? `（${p.size}）` : ''}在服务器上没有副本。未做任何改动。`
        : '附件所在的仓库仅能在空间当前所属的组织中访问。请先将空间或其附件迁移至 PetalBook 服务器。',
  attachments_too_large: (p) =>
    p.inHistory
      ? `历史版本中有文件超过平台单个文件${p.limit ? ` ${p.limit} ` : '大小'}的上限，移除当前附件无法解决。请联系管理员。`
      : p.limit
        ? `${p.count ? `有 ${p.count} 个附件` : '部分附件'}超过平台单个文件 ${p.limit} 的上限，未做任何改动。请移除或替换后重试。`
        : '部分附件超过平台单个文件的大小上限，未做任何改动。请移除或替换后重试。',
  attachment_too_large: '附件仓库因文件过大拒绝接收。附件仍保存在服务器上。',
  attachment_missing: '服务器上有附件缺失或损坏。请以相同名称重新上传或将其移除，然后重新开始迁移。',
  may_follow_either: '在管理员重新启动服务器之前，空间可能跟随两个仓库中的任意一个。内容没有丢失。',
  saved_here_only: '在管理员重新启动服务器之前，空间仅保存在本服务器上。内容没有丢失。',
  remote_changed: '连接期间，仓库内容已被他人修改。对方的修改未受影响。',
  space_changed: '连接期间，空间或其仓库设置发生了变化，因此未建立连接。',
  space_gone: '连接期间，该空间已被删除或停用。',
  repo_in_use: '这个仓库已是另一个空间的远程仓库，请改用一个专用的仓库。',
  no_storage_target: '你的组织尚未设置存储目标。请让组织管理员先设置，或选择其他存放位置。',
  no_site_storage: '站点尚无可用的存储组织。请让站点管理员先设置，或选择其他存放位置。',
  account_in_use: '这个 GitHub 账号已连接到本服务器上的另一个用户。',
  different_account: '你连接的是另一个 GitHub 账号，而且有空间通过那个连接同步。请先断开该连接。',
  device_flow_pending: '正在等待你在 GitHub 上批准。',
  device_flow_expired: '验证码已过期，或没有等待中的登录。请重新开始。',
  confirm_stale: '确认之后情况已发生变化，请重新确认。',
  confirm_required: '这个功能正在使用中。请先查看将停止的内容，再确认。',
  confirm_mismatch: '输入的用户名与账号不一致。',
  username_change_limit: (p) => (p.date ? `${p.date} 之后可以再次更改用户名。` : '暂时不能再次更改用户名。'),
  username_reserved: '此用户名不可用。',
  deletion_blocked: '账号暂时无法删除，请先处理页面上列出的事项。',

  // Settings.
  setting_locked: '这项设置已被上一级锁定，不能修改。',
  setting_restricted: '这项设置超出了上一级允许的范围。',
  setting_above_max: '这个值超过了上限，请先提高上限。',
  setting_until_past: '这条规则的结束时间已过：请设置一个更晚的结束时间，或不设置结束时间。',
  setting_rule_needs_max: '套餐或计费为这个设置指定的规则必须设置上限或锁定。',
  mail_not_configured: '尚未配置发信，因此不能执行此操作。',
  needs_mail: '尚未配置发信，因此现在不能开启。',
  welcome_space_unknown: '找不到这个可用作欢迎页面的空间。请选择本组织的一个共享空间。',
  welcome_too_large: '这个空间过大，不能用作欢迎页面：最多 200 页、50 MB 附件。',
  needs_tenancy: '「允许有多个组织」开关尚未开启，因此暂时无法开启此项。',
  slug_reserved: '这个名称为保留名称，请更换。',
  slug_taken: '这个地址已被占用，请更换。',
  publishing_off: '这个空间未开启公开页面，请先到它的公开设置中开启。',
  site_decision: '此操作由本站点的管理员执行，只有站点管理员可以解除。',
  publish_too_large: '这个空间的公开页面数量过多或体积过大，请先取消公开一些页面再重试。',
  org_limit: '组织数量已达上限，不能再创建组织。',
  mail_insecure: '发信连接未加密，请改用加密连接。',
  mail_host_not_public: '发信服务器必须使用公网地址，不能使用本机或内网地址。',
  mail_from_required: '请填写发件人地址。',
  mail_needs_public_url: '邮件中的链接需要指向公开地址，请使用 --public-url 启动服务器。',
  public_url_required: '登录服务需要公开地址，请使用 --public-url 启动服务器。',
  public_url_needed: '需要先设置服务器的公开地址（--public-url）。',
  oidc_issuer_invalid: '登录服务的地址必须是 https。',
  template_unknown: '没有这个登录模板。',
  target_taken: '另一个空间已经在发布到这个仓库的这个分支。',
  target_unreachable: '使用这个凭据无法发布到该仓库。',
  template_fixed: '由模板创建的提供方，其签发方和地址来自模板，不能修改。',
  apple_key_invalid: '密钥必须是 Apple 提供的 .p8 文件。',
  saml_metadata_invalid: '登录服务的元数据无效。',
  saml_needs_https: 'SAML 需要 https 的公开地址。',
  domain_required: '请先验证域名：这需要一个已验证的域名。',
  domain_public: '这是公共邮箱服务的域名，任何人都可以在该域名下拥有地址，因此任何组织都不能认领。',
  domain_suffix:
    '这是公共后缀（例如 co.uk 或 github.io），任何人都可以在其下注册名称。请认领该后缀下属于你自己的域名。',
  domain_exists: '这个组织已认领过这个域名。',
  domain_limit: '一个组织最多认领 20 个域名。',
  domain_claimed: '另一个组织已验证了这个域名。站点管理员可以将它转移过来。',
  domain_code_expired: '验证码已过期。请生成新的验证码并发布。',
  passkey_app_host: '通行密钥只能在应用自己的地址上使用，请在该地址继续操作。',
  host_taken: '这个地址已被另一个组织占用，或它是服务器自己的地址。',
  host_exists: '这个组织已添加过这个地址。',
  host_limit: '一个组织最多有 5 个自己的地址。',
  host_code_expired: '验证码已过期。请删除这个地址后重新添加，以获得新的验证码。',
  host_not_verified: '这个地址尚未验证，因此不能在该地址打开这个组织。',
  domain_verified: '这个域名已验证，它的记录保持不变。',
  domain_managed: '这个邮箱域名的地址由一个组织管理。请让该组织将你加入，而不是另建一个组织。',
  join_pending: '你已申请加入这个组织。请等待答复，或先撤回该申请。',
  already_member: '已经是成员。',
  invite_new_account: '这份邀请需要新建一个账号，已有的账号不能接受它。',
  invite_other_address: '这份邀请发送到了另一个邮箱地址。请使用拥有该地址的账号登录，或先在这个账号上验证该地址。',
  account_in_recycle_bin: '使用该邮箱的账号在回收站中，请联系站点管理员。',
  address_needs_invite: '只能填写本组织已验证域名下的邮箱地址。其他地址请改用邀请。',
  invite_code_required: '请先用验证码确认邀请的邮箱地址。',
  sign_in_required: '已有账号使用这份邀请所发往的邮箱地址。请登录该账号以接受邀请。',
  join_not_allowed: '你已验证的邮箱地址不能以这种方式加入这个组织。',
  join_address_changed: '提出申请时用的地址已不是该账号已验证的地址。请拒绝这份申请。',
  join_person_gone: '提出申请的人已没有可以加入的账号。请拒绝这份申请。',
  session_scoped: '这次登录只用于一个组织。请用你自己的密码、通行密钥或登录方式登录，才能使用账号的其余部分。',
  join_decided: '这份申请已不在等待处理：已处理、已撤回、已取消，或已过期。',
  join_limit: '这个组织等待处理的加入申请过多，请稍后再试。',
  tenant_disabled: '这个组织已停用，目前不能加入。',
  already_linked: '你在这个提供方已关联了一个账号。请先取消关联，再关联另一个。',
  last_method: '这是最后一种登录方式。请先设置密码或关联另一种登录方式。',
  github_app_client: '这个提供方的客户端就是 GitHub 应用的客户端：请在仓库提供方里改应用的设置。',
  account_not_held: '只有站点管理员能处理一个人的账号。组织只管理成员关系：角色、暂停、移出。',
  last_admin: '至少需要保留一位管理员：请先指定另一位管理员。',
  invalid_role: '组织不能创建这样的角色，请检查名称、说明和权限。',
  role_exists: '本组织中已存在同名角色。',
  role_in_use: '仍有空间成员或用户组持有这个角色，请选择替代它的角色。',
  role_limit: '组织或个人拥有的角色已达上限。',
  local_admin_required: '需要先有一位能用密码登录的管理员，才能进行此设置。',
  last_emergency_account: '这个组织要求单点登录，至少需要保留一个应急账号。',
  emergency_required: '请先指定一个应急账号：这个组织一旦要求单点登录，身份提供方出现故障时，需要通过它重新进入。',
  emergency_not_ready: '应急账号必须是同时具有密码和通行密钥、状态正常的管理员。',
  emergency_limit: '一个组织最多有两个应急账号。',
  emergency_scope: '应急进入只能使用组织的管理功能。如需使用其他内容，请通过它的单点登录登录。',
  not_emergency_account: '你不是这个组织的应急账号。',
  emergency_not_needed: '这个组织目前不要求单点登录，或这个会话已通过单点登录验证。',
  emergency_password_required: '应急进入必须从使用密码登录的会话开始：请使用密码重新登录。',
  sso_only_with_registration: '关闭密码登录后，没有用户能完成组织的注册，请先关闭自助创建组织。',
  sso_provider_required: '请先为这个组织开启单点登录（自有的，或站点提供给它的），否则它的成员无法登录。',
  sso_required: '这个组织的成员须通过单点登录进入，不能使用密码注册或登录。',
  provider_unavailable: '提出这个申请时使用的登录方式，已不能在这个组织中使用。',
  captcha_failed: '人机验证未通过，请重试。',
  captcha_needed: '这个组织的表单要求验证码，而站点的服务没有可用的密钥。请先设置站点的密钥，或关闭这些表单的验证码。',
  captcha_not_configured: '请先保存站点密钥和密钥。',
  captcha_needs_public_url: '第三方验证码按公开地址校验，请使用 --public-url 启动服务器。',
  captcha_secret_required: '请填写验证码服务的密钥。',
  captcha_site_key_required: '请填写验证码服务的站点密钥。',

  // Signing in and accounts.
  local_login_refused: '这个账号不能使用密码登录，请通过登录服务进入。',
  registration_closed: '注册已关闭：目前不能创建账号，邀请链接也不可用。',
  invite_required: '这里的账号只能凭邀请创建。请打开邀请中的链接，或请管理员邀请你。',
  people_limit: '这个组织的人数已达上限。',
  email_domain_not_verified: '这个邮箱不在该组织已验证的域名下，其单点登录无法与这个账号匹配。请先验证域名。',
  sso_default_tenant: '要求单点登录时，不能手动创建默认组织中的账号：这些用户须自行通过单点登录登录。',
  site_admin_explicit: '在默认组织中创建管理员时，须明确指定是否为站点管理员。',
  password_reset_off: '未开放重设密码。',
  email_domain_not_allowed: '这个邮箱的域名不在允许的范围内。',
  email_unverified: '这个邮箱尚未验证。',
  email_verified: '这个邮箱已验证。',
  email_limit: '一个账号最多 10 个邮箱。',
  primary_email: '主邮箱不能删除；请先将另一个邮箱设为主邮箱。',
  email_taken: '另一个账号已在使用这个邮箱。',
  email_not_ascii: '这个服务器不接受含非 ASCII 字符的邮箱。',
  terms_required: '请先同意服务条款。',
  approval_pending: '需要另一位管理员先批准。',
  passkey_required: '这个账号必须先用通行密钥登录。',
  account_disabled: '此账号已被站点管理员停用，只能下载账号数据和退出登录。',
  tenant_sso_required: '这个组织要求先用它的单点登录验证。',
  session_expired_for_tenant: '你在这个组织的验证已过期，请重新验证。',
  no_passkey: '你还没有通行密钥，请先在安全设置里添加一个。',
  passkey_not_presentable: '未出示原有通行密钥时新添加的通行密钥，不能用于验证这次登录。请使用你之前已有的通行密钥。',
  password_change_required: '请先更改为你自己设置的密码，再继续。',
  passkey_failed: '通行密钥验证未通过。',
  passkey_unavailable: '这个账号没有可用的通行密钥，不能要求它。',
  passkey_requirement_unsatisfiable: '有用户尚未设置通行密钥，目前不能要求所有用户使用。',
  reverify_required: '请再验证一次身份，才能继续。',
  reverify_failed: '验证未通过，请重试。',
  email_code_failed: '验证码不正确或已过期，请重新获取验证码。',
  email_code_off: '此处不提供邮箱验证码登录。',
  signup_expired: '此次注册已过期，请重新获取验证码。',
  no_password: '这个账号没有密码，请用其他方式验证。',
  no_verified_email: '这个账号没有已验证的邮箱，无法发送验证码。',
  too_many_passkeys: '通行密钥数量已达上限。',
  token_limit: '你正在使用的令牌数量过多，请先撤销一个。',
  token_expired: '这个令牌已过期。',
  token_invalid: '这不是本服务器签发的令牌。',
  token_revoked: '这个授权已被撤销。',
  token_owner_disabled: '这个授权所属的账号已被停用。',
  token_scope: '这个令牌的范围不包括这里。',

  // Connections and repositories.
  provider_not_configured: '服务器还没有配置这个平台。',
  not_connected: '你尚未连接这个平台的账号，请先到设置中连接。',
  provider_refused: (p) => `${p.provider ?? '这个平台'}拒绝了请求，请检查账号的权限。`,
  provider_error: (p) => `${p.provider ?? '这个平台'}发生错误，请稍后再试。`,
  provider_in_use: (p) =>
    `仍有账号通过这个平台登录或连接${p.accounts ? `（${p.accounts} 个账号）` : ''}，请先处理这些账号。`,
  provider_limit: '这种平台的数量已达上限。',
  rotation_in_progress: '已有一次密钥轮换正在进行。请先完成或取消它。',
  no_rotation: '当前没有进行中的密钥轮换。',
  rotation_too_early: '身份提供方需要时间读取下一张证书。请一天后再完成；如果已将证书提供给它，也可以立即完成。',
  secret_unreadable: '这台服务器的密钥无法读取该提供方的签名密钥。',
  saml_logout_refused: '登出请求被拒绝。',
  provider_host_mismatch:
    '已有用户在这个 GitHub 提供方当前的主机上关联了账号，因此它不能改用另一个 GitHub 主机。请先删除这个提供方，或移除它已关联的账号。',
  subject_fixed:
    '已有账号关联到这个提供方，所以主体的路径和用户信息地址的主机不能再改。请先删除这个提供方，或移除它已关联的账号。',
  name_taken: '这个名称已被占用，请更换。',
  ref_refused: 'GitHub 拒绝更改分支或标签：组织或仓库的规则对其进行了保护。',
  push_failed: '无法将内容推送到仓库，空间未创建。',
  repo_not_in_installation: '这个仓库不在已安装的应用范围内，请在平台上将它加入。',
  app_not_installed: '这个应用尚未安装到该账号上，请先安装。',
  app_not_allowed: '不允许此应用连接。',
  app_missing_permission: (p) => `应用缺少权限${p.permission ? `「${p.permission}」` : ''}，请在平台上更新应用的权限。`,
  app_rejected: '平台不接受这个应用的信息，请检查后重试。',
  client_rejected: '平台拒绝了这次授权。',
  client_too_old: '此版本的应用已不受支持。请更新应用。',
  page_format_newer: '此页面由较新版本的 PetalBook 创建，当前版本不能修改。',
  key_invalid: '这不是有效的私钥。',
  connection_expired: '你与这个平台的连接已失效，请重新连接。',
  connection_missing: '这个连接已不存在。',
  installation_gone: '应用已从该账号上卸载。',
  installation_taken: '这个 GitHub 安装已连接到这台服务器上的另一个组织或个人。',
  not_installer: '只有在 GitHub 组织上安装了 App 的人才能连接它的安装。',

  // The daily text.
  bad_language: '这不是有效的语言标记。',
  api_not_found: '没有这个接口。',
  bucket_check_failed: '存储桶未通过检查，因此未保存。',
  builtin: '内置接口的这一项是固定的，不能修改。',
  header_reenter: (p) => `请重新填写请求头${p.header ? ` ${p.header}` : ''}的值：地址已变化，旧的值不会沿用。`,
  header_missing: (p) => `请求头${p.header ? ` ${p.header}` : ''}还没有值。`,
  not_json: '对方的响应不是 JSON。',
  too_large: '响应过大。',
  path_error: (p) => `${p.field ? `「${p.field}」的` : ''}取值路径无效。`,
  path_reveals_secret: (p) => `${p.field ? `「${p.field}」的` : ''}取值路径会把密钥显示出来，已被拒绝。`,
  link_uses_header: '链接不能用带请求头的接口。',
  skip_too_large: '要跳过的内容过多。',
  in_use: '这个空间仍在使用中，请稍后再试。',
  external_path: '这个空间存放在你自己的文件夹中，文件需要你手动删除。',
  sync_unrelated:
    '这个仓库有自己的历史，与这个空间没有任何共同之处，无法合并。未改动任何内容。请改用一个空仓库，或将它作为新空间加入。',
  sync_auth: '仓库拒绝了密钥或令牌，或该凭据无权看到这个仓库。请检查地址和凭据拥有的权限（同步需要写权限）。',
  sync_hostkey: '仓库主机的密钥与之前信任的不一致，未发送任何内容。如果主机确实更换了密钥，请先断开连接再重新连接。',
  sync_dirty: '这个空间中有些文件是在 PetalBook 之外被修改的，同步会覆盖它们。请先将这些修改提交到 Git，再重新同步。',
  sync_busy: '仓库正处于在别处发起的合并或变基过程中。请先完成或取消它，再同步。',
  sync_case: '仓库中有两个文件名仅大小写不同，而这台设备将它们视为同一个文件。请在仓库中重命名其中一个，再同步。',
  sync_moved: '同步期间仓库持续变化，请稍后再试。',
  sync_nobranch: '仓库中已不存在这个空间同步的分支。请检查分支名，或重新连接。',
  sync_failed: '同步未完成。',
  announcement_state: '公告当前无法进行此操作，请重新打开后查看其状态。',
  announcement_problems: '公告暂时无法发送，请修正标出的问题后重新发送。',
}
