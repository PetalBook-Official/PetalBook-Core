import type { ApiErrorTexts } from '../apiErrorsTypes.ts'

export const apiErrorsEn: ApiErrorTexts = {
  // Any request.
  invalid: 'The request is not right. Check it and try again.',
  not_found: 'That could not be found. It may have been deleted or moved.',
  forbidden: 'You are not allowed to do that.',
  conflict: 'It was just changed elsewhere. Open it again and retry.',
  exists: 'One with that name already exists. Choose another name.',
  internal: 'The server ran into a problem. Try again in a moment.',
  unauthenticated: 'The username or password is wrong, or your sign-in has ended.',
  unavailable: (p) =>
    p.wait
      ? `Cannot be reached right now. Try again in ${p.wait}. Nothing was lost.`
      : 'Cannot be reached right now. Nothing was lost; try again later.',
  rate_limited: () => 'Try again later.',
  busy: 'This is busy right now; try again in a moment.',
  ip_places_off: 'The source of the location database is “None”.',
  ip_details_off: 'Viewing the details of an IP is switched off.',
  ip_not_public: 'This address is not a public one, so nothing is sent.',
  ip_details_token: 'The online source did not accept the key, or needs one.',
  ip_details_limit: 'The limit of the online source is reached. Try again later.',
  ip_details_unreachable: 'The online source gave no usable answer. Try again later.',
  ip_places_key_required: 'The chosen source needs a key or an account.',
  ip_places_secret_again: 'The address or header has changed. Enter the secret again.',
  request_failed: 'The request did not succeed.',
  status: 'The other side answered with a status that cannot be used.',
  no_text: 'The answer has no text to show.',
  already_done: 'This was done already. Open the page again to see the result.',
  timeout: 'The request took too long to arrive. Check your connection and try again.',
  address_cannot_own: 'An address cannot be an owner. They can become one after they join.',
  already_invited: 'There is an open invitation already.',
  blocked_person: 'You blocked this person. Unblock them first.',
  blocks_full: (p) => (p.limit ? `You can block at most ${p.limit} people.` : 'You cannot block more people.'),
  invites_full: (p) =>
    p.limit
      ? `This space has ${p.limit} open invitations. Withdraw some first.`
      : 'This space has too many open invitations. Withdraw some first.',
  content_refused: (p) =>
    ['name', 'username', 'organizationName', 'organizationSlug'].includes(p.field ?? '')
      ? 'This name cannot be used. Choose another one.'
      : p.words
        ? `This text cannot be made public. It contains: ${p.words}. Change it and try again.`
        : 'This text cannot be made public. Change it and try again.',
  words_full: (p) =>
    p.limit
      ? `A list holds at most ${p.limit} words. Remove some first.`
      : 'The list is full. Remove some words first.',
  answer_reveals_secret: 'The answer carried a secret, so it was refused.',
  not_cached: (p) =>
    p.wait
      ? `This space is not on the server yet. Try again in ${p.wait}.`
      : 'This space is not on the server yet. Try again in a moment.',
  online_only: 'Available when you are online.',
  newer: 'A newer version of the app saved what is on this device. Update the app to open it.',
  device_files_full:
    'Files waiting to be sent take up all the space for attachments on this device. Connect to the internet to send them, then try again.',
  device_full: 'This device has no room left. Free up space, then try again.',
  no_move: 'This space has not been moved.',
  restoring: (p) =>
    p.eta
      ? `This space is being restored, about ${p.eta} s. Try again in a moment.`
      : 'This space is being restored. Try again in a moment.',
  history_incomplete:
    'Some earlier versions in this space are not on the server and could not be fetched from the old repository, so the new one was not connected. The current content is complete and nothing was changed. Make sure the old repository can be reached, then try again.',
  archive_needs_remote:
    'A space with no remote repository is the only copy of its pages, so it cannot be archived. Connect it to a remote first.',
  temporarily_unavailable: (p) =>
    `${
      p.action === 'upload_attachment'
        ? 'Can’t upload attachments right now. Please try again later. Everything you write is still saved; you can insert an image link instead.'
        : p.action === 'create_space'
          ? 'Can’t create a space right now. Please try again later. Your existing spaces work as usual.'
          : 'This can’t be done right now. Please try again later.'
    }${p.notified ? ' The site administrators have been notified.' : ''}`,

  // The apps and the offline copies of a device.
  app_refused: 'The PetalBook app may not be used here on this device. Use PetalBook on the web instead.',
  copy_removed: 'An administrator of the organization has requested the removal of this offline copy.',
  device_limit:
    'The limit of devices or offline copies has been reached. Sign out on a device or remove offline copies that are no longer needed, then try again.',
  signin_expired: 'This sign-in has expired. Start again.',
  join_waiting:
    'You have asked to join this organization. You can sign in once its administrators have approved the request.',
  signin_failed: 'The sign-in did not work. Try again.',
  app_session_scope: 'This cannot be done in the app. Use PetalBook on the web instead.',
  signin_unfinished: 'The sign-in is not complete. Complete the remaining steps first.',

  // Files and sizes.
  at_unknown: 'The space went back to an older state meanwhile. Start again.',
  base_unknown: 'The space no longer has the version these changes were made from.',
  blob_unknown: 'The bytes of an attachment are not on the server any more. Send them again.',
  change_too_large: 'The change is too large to be sent at once. Send it in parts.',
  form_unknown: 'This server is older than the app and does not know this kind of change.',
  staging_full: 'Too many attachments are waiting to be used. Send the changes they belong to first.',
  file_type_not_allowed: (p) =>
    p.name && p.type === ''
      ? `"${p.name}" was not added: files without an extension are not allowed in this space.`
      : p.name && p.type
        ? `"${p.name}" was not added: .${p.type} files are not allowed in this space. Allowed: ${p.types}.`
        : 'Files of this type are not allowed in this space.',
  file_content_mismatch: (p) =>
    p.name && p.type
      ? `"${p.name}" was not added: its content is not that of a .${p.type} file.`
      : 'The content of the file does not match its extension.',
  file_too_large: (p) =>
    p.name && p.size
      ? `"${p.name}" (${p.size}) is over the limit for one file${p.limit ? ` of ${p.limit}` : ''}.`
      : `The file is over the limit for one file${p.limit ? ` of ${p.limit}` : ''}.`,
  drop_file_too_large: (p) => `That file is over the drop area's limit for one file${p.limit ? ` of ${p.limit}` : ''}.`,
  drop_quota_exceeded: (p) =>
    `The drop area has no room for that${p.limit ? ` (${p.used ? `${p.used} of ` : ''}${p.limit} used)` : ''}. Delete something, or let it expire.`,
  drop_full: 'The drop area holds as many items as it may. Delete some, or let them expire.',
  inbox_unavailable: 'You have no personal space to receive it in right now. Nothing was changed.',
  image_too_large: (p) =>
    `The image is too large${p.limit ? ` (the limit is ${p.limit})` : ''}: at most 1 MB and 40 million pixels.`,
  image_type: 'Only PNG, JPEG, WebP or GIF images can be used (not SVG).',
  image_invalid: 'This image cannot be read; it may be damaged. Please choose another.',
  space_full: 'This space is full and cannot hold more.',
  export_forbidden: 'Your organization does not allow you to download exports from this space.',
  export_too_large: 'This is too large to download directly. Generate it in the background instead.',
  export_pending:
    'You already have 2 exports being generated. Wait for one to finish, or cancel one in My exports, then try again.',
  export_limit: 'You have reached the limit of exports you can keep. Delete one in My exports, then try again.',
  account_export_limit:
    'Your account data is already being generated, is ready, or was requested recently. A request can be made once every 24 hours; the page shows the remaining wait.',
  insufficient_storage: 'The server does not have enough storage for another export right now. Try again later.',
  exports_full: 'The exports already take all the room they may. Delete some, or wait for them to expire.',

  // Spaces, members and groups.
  space_disabled: 'This space has been disabled by an administrator.',
  no_permission: 'Your role in this space does not allow that.',
  prefs_full:
    'Your preferences are full (at most 100 of them, 256 KiB in all). This one is kept in PetalBook on this device only.',
  no_organization: 'This space belongs to no organization.',
  list_limit: 'You can add at most 1,000 spaces to your list. Remove one first.',
  personal_space: 'A personal space belongs to one person and cannot be shared, transferred or deleted.',
  last_owner: 'A space needs at least one owner. Make someone else an owner first.',
  owner_required: 'There is nobody to put back as owner. Name one.',
  viewer_cannot_own: 'A viewer cannot own a space: they read what is shared with them. Choose someone else.',
  owns_spaces: 'They own spaces of their organization, which a viewer cannot. Transfer those spaces first.',
  owner_not_allowed: 'That owner cannot be used.',
  user_not_found: 'There is no such user, or the user is disabled. Check the username.',
  user_disabled: 'That user is disabled and cannot own a space.',
  view_as_read_only: 'Viewing as someone is read only.',
  view_as_ended: 'This view has ended.',
  heir_required: 'This person still owns spaces. Name who takes them over first.',
  range_not_satisfiable: 'That part of the file does not exist.',
  quota_exceeded: (p) =>
    p.quota === 'spaces' && String(p.limit) === '0'
      ? 'This organization may not have spaces: its limit is 0.'
      : p.quota === 'spaces' && p.limit
        ? `The limit on spaces is reached (at most ${p.limit}${p.used ? `, ${p.used} used` : ''}).`
        : p.quota === 'bytes' || p.quota === 'pages'
          ? `${p.scope === 'tenant' ? 'The organization is' : 'The space’s owner is'} over the ${p.quota === 'bytes' ? 'disk' : 'page'} limit${p.limit ? ` (${p.used ? `${p.used} of ` : ''}${p.limit})` : ''}, so this space is read-only: you can read and delete, but not save or add.`
          : p.quota
            ? 'A limit is reached, so no more can be created.'
            : // Who has only a link or one page is told neither which quota nor any number.
              'This space is full, so changes can’t be saved for now.',
  group_not_found: 'There is no such group.',
  group_in_use: (p) =>
    `This group is still in use${p.spaces ? ` (${p.spaces} spaces)` : ''}. Remove where it is used first.`,
  group_limit: 'The limit on groups is reached.',
  group_synced: 'The members of this group come from the sign-in service and cannot be changed by hand.',
  group_not_synced: 'This group is not synced from the sign-in service, so that cannot be set.',
  group_admin_viewer: 'A viewer of the organization cannot administer a group.',
  group_admin_inactive: 'Only an active member of the organization can administer a group.',
  group_restricted:
    'Only the organization’s administrators change who is in a group that holds custom roles or the right to manage a space or its members.',
  group_source_conflict:
    'This group is fed by SCIM. A group is fed by SCIM or by a sign-in claim, not both: choose one.',
  scim_token_limit: 'An organization has at most five SCIM tokens. Revoke one first.',
  member_via_group: 'This person is a member through a group. Remove them from the group.',
  default_tenant: 'The default organization cannot be changed that way.',
  default_follows_site:
    'The default organization has no settings of its own: it follows the site’s. Change the site’s settings instead.',
  template_limit: 'A space has at most 200 templates. Delete one you do not use first.',
  template_too_large: 'The template is too large: 256 KiB at most.',
  template_not_found: 'That template does not exist. It may have just been deleted.',
  todo_changed: 'This to-do was changed elsewhere. The latest version is shown; make your change again.',
  todos_full: 'The list holds as many open to-dos as it may. Remove or finish some first.',
  tag_changed: 'The tag is on a different number of pages now. Check the new number and confirm again.',
  views_full: 'The two tags have more saved views together than one tag may have (20). Remove some views first.',
  pin_limit: 'A folder can have at most 20 pinned pages. Unpin one first.',
  page_people_limit: 'A page can be shared with no more people. Remove someone first.',
  share_reference: 'The text refers to something that is not in this page and cannot be saved.',
  captcha_required: 'Answer the question first.',
  guest_content: 'Guests cannot add pictures from other sites, or add or change diagrams.',
  guest_limit: 'This page cannot be edited by guests right now. Try again later.',
  public_guest_edit: 'A page on the public site cannot be opened for editing by anyone with the link.',
  remote_guest_edit:
    'This space has a remote repository, so its pages cannot be opened for editing by anyone with the link.',
  link_limit: 'Too many changes in a short time. The text is kept and will be saved later.',
  link_pages_limit: (p) =>
    p.max
      ? `Through a link you can change at most ${p.max} pages at once. Choose fewer pages.`
      : 'That is too many pages at once for someone who edits through a link. Choose fewer pages.',
  tenant_limit: 'The limit on organizations is reached.',
  feature_off: (p) =>
    p.feature
      ? `The ${p.feature} feature is turned off for your organization.`
      : 'Your organization does not have this feature.',
  takeover_required:
    'Only a member of the space can change its owners or its remote. An administrator takes the space over first.',
  tenant_not_empty:
    'The organization still has users, spaces, groups, invites or items in the recycle bin, so it cannot be moved as it is.',
  plan_in_use: 'Organizations still use this plan. Give them another first.',
  plan_limit: 'The limit on plans is reached.',
  not_fixable: 'This kind of problem cannot be fixed here.',
  remote_required: (p) => {
    if (p.about === 'assets') {
      if (p.reason === 'one_way')
        return 'The attachments are in your own repository and cannot go back to unified storage. They can go to another repository.'
      if (p.reason === 'new_space')
        return 'The owner of the space has to connect an attachment repository before attachments can be added.'
      if (p.reason !== 'not_accepted') return 'Connect an attachment repository first.'
    }
    if (p.reason === 'one_way')
      return 'This space is in its own repository and cannot go back to unified storage. It can be connected to another repository.'
    if (p.reason === 'new_space') return 'A new space needs a repository of its own: connect one when you make it.'
    if (p.reason === 'not_accepted')
      return 'This repository or way of signing in is not accepted here. Use one on the platform the administrators ask for.'
    return 'This space needs a remote repository first.'
  },
  partial_unsupported: (p) =>
    `${p.host ?? 'This host'} cannot send file contents on demand, so it cannot be used for a space. An administrator can allow it.`,
  no_storage_target:
    'Your organization has no storage target yet. Ask its administrators to set one up, or pick another place.',
  no_site_storage:
    'The site has no usable storage organization yet. Ask a site administrator to set one up, or pick another place.',
  storage_target_error:
    'Your organization’s storage could not create the repository, so nothing was kept. Try again, or ask its administrators.',
  move_cooldown: (p) =>
    p.when
      ? `This space was moved recently. It may be moved again after ${p.when}.`
      : 'This space was moved recently. It may be moved again after the time shown.',
  no_connect: 'This space has not been connected to a repository.',
  credential_needed: 'The token of that connection is no longer kept. Enter it again to connect.',
  remote_unavailable: 'The repository could not be reached. Check that it is available, then retry.',
  stalled:
    'The connection made no progress in several attempts and was ended. What was uploaded is kept; you may retry.',
  remote_refused: 'The repository refused the credential or the upload.',
  connection_refused: 'The platform refused the connection.',
  connection_not_allowed: 'A rule of this server does not allow it.',
  both_have_content: 'The space and the repository each have content of their own.',
  attachments_stay: 'The attachments of this space stay on the PetalBook server. Confirm this to go on.',
  attachments_differ: 'Some attachments in the space and at the other location do not match.',
  attachments_not_allowed:
    'The organization does not allow the place where the attachments are kept. Move the attachments first, or change the setting of the organization.',
  // With `count`: the old repository is gone or cannot be read.
  attachments_unreachable: (p) =>
    p.replaced
      ? 'Another repository is now at the old address. To get back files that only the old repository has, rename the repositories back first, if the old one still exists. Nothing was changed.'
      : p.count
        ? `The old attachment repository cannot be read. Attachments the server has no copy of: ${p.count}${p.size ? ` (${p.size})` : ''}. Nothing was changed.`
        : 'The attachments are in a repository that the space can only read where it is now. Move the space or its attachments to the PetalBook server first.',
  attachments_too_large: (p) =>
    p.inHistory
      ? `Old versions hold files over the platform’s ${p.limit ? `limit of ${p.limit} a file` : 'size limit for a file'}. Removing the current attachments does not help. Ask an administrator.`
      : p.limit
        ? `${p.count ? `Attachments over the platform’s limit of ${p.limit} a file: ${p.count}.` : `Some attachments are over the platform’s limit of ${p.limit} a file.`} Nothing was changed. Remove or replace them and try again.`
        : 'Some attachments are larger than the platform takes. Nothing was changed. Remove or replace them and try again.',
  attachment_too_large:
    'The attachment repository refused a file because of its size. The attachments are still on the server.',
  attachment_missing:
    'An attachment is missing or damaged on the server. Upload it again under the same name or remove it, then start the move again.',
  may_follow_either:
    'The space may follow either of two repositories until an administrator restarts the server. Nothing is lost.',
  saved_here_only:
    'The space is saved on this server only until an administrator restarts the server. Nothing is lost.',
  remote_changed: 'The repository was changed by someone else during the connection. The changes made there were kept.',
  space_changed: 'The space or its repository settings changed during the connection, so it was not connected.',
  space_gone: 'The space was deleted or disabled during the connection.',
  repo_in_use: 'That repository is already the remote of another space. Use a repository of its own.',
  account_in_use: 'That GitHub account is connected to another person on this server.',
  different_account:
    'You are connected as another GitHub account, and spaces sync through that connection. Disconnect it first.',
  device_flow_pending: 'Waiting for the approval on GitHub.',
  device_flow_expired: 'The code ran out, or there is no sign-in waiting. Start again.',
  confirm_stale: 'Things changed after the confirmation. Confirm again.',
  confirm_required: 'This feature is in use. Look at what would stop, then confirm.',
  confirm_mismatch: 'The username you typed does not match the account.',
  username_change_limit: (p) =>
    p.date ? `You can change your username again on ${p.date}.` : 'You cannot change your username again yet.',
  username_reserved: 'This username is not available.',
  deletion_blocked: 'The account cannot be deleted yet. Resolve the items listed on the page first.',

  // Settings.
  setting_locked: 'This setting is locked by the level above and cannot be changed.',
  setting_restricted: 'This value is outside what the level above allows.',
  setting_above_max: 'The value is above the maximum; raise the maximum first.',
  setting_until_past: 'The rule ends at a time that has already passed: give a later end, or none.',
  setting_rule_needs_max: 'A plan or billing rule for this setting must set a maximum or a lock.',
  mail_not_configured: 'Mail is not set up, so that cannot be done.',
  needs_mail: 'Mail is not set up, so that cannot be turned on yet.',
  welcome_space_unknown:
    'There is no such space to use for the welcome pages. Pick a shared space of this organization.',
  welcome_too_large: 'That space is too large for welcome pages: at most 200 pages and 50 MB of attachments.',
  needs_tenancy: 'This needs the "Allow multiple organizations" switch, which is off; switch it on first.',
  slug_reserved: 'That name is reserved. Choose another.',
  slug_taken: 'That address is taken. Choose another.',
  publishing_off: 'Public pages are off for this space. Turn them on in its publishing settings first.',
  site_decision: 'This site’s administrators did this. Only they can undo it.',
  publish_too_large: 'The space has as many public pages, or as large, as it may have. Unpublish some first.',
  org_limit: 'No more organizations can be created.',
  mail_insecure: 'The mail connection is not encrypted. Use an encrypted one.',
  mail_host_not_public:
    'The mail server must be at a public address; one on this machine or a private network cannot be used.',
  mail_from_required: 'Give the address mail is sent from.',
  mail_needs_public_url: 'The links in the messages point to the public address. Start the server with --public-url.',
  public_url_required: 'Sign-in providers need the public address. Start the server with --public-url.',
  public_url_needed: 'The public address of the server (--public-url) has to be set first.',
  oidc_issuer_invalid: 'The address of the sign-in service must be https.',
  template_unknown: 'There is no such sign-in template.',
  target_taken: 'Another space already publishes to that repository and branch.',
  target_unreachable: 'That repository cannot be published to with this credential.',
  template_fixed: "A provider made from a template keeps the template's issuer and addresses.",
  apple_key_invalid: 'The key must be the .p8 file Apple gave.',
  saml_metadata_invalid: "The sign-in service's metadata cannot be used.",
  saml_needs_https: 'SAML needs an https public address.',
  domain_required: 'Verify the domain first: this needs a verified domain.',
  domain_public:
    'That is a public mail service’s domain: anyone can have an address there, so no organization can claim it.',
  domain_suffix:
    'That is a public suffix (such as co.uk or github.io), under which anyone can register a name. Claim your own domain below it.',
  domain_exists: 'This organization has already claimed that domain.',
  domain_limit: 'An organization can claim at most 20 domains.',
  domain_claimed: 'Another organization has verified this domain. A site administrator can transfer it.',
  domain_code_expired: 'The verification code has expired. Create a new one and publish it.',
  passkey_app_host: 'Passkeys are used on the app’s own address. Continue there.',
  host_taken: 'Another organization holds this address, or it is one of the server’s own.',
  host_exists: 'This organization has already added that address.',
  host_limit: 'An organization can have at most 5 addresses of its own.',
  host_code_expired: 'The verification code has expired. Remove the address and add it again to get a new one.',
  host_not_verified: 'That address is not verified yet, so the organization cannot be opened there.',
  domain_verified: 'The domain is verified: its record stays as it is.',
  domain_managed:
    'An organization manages the addresses of this email domain. Ask it to add you instead of making another.',
  join_pending:
    'You have already asked to join this organization. Wait for a response, or withdraw that request first.',
  join_decided: 'This request is no longer waiting: it was decided, withdrawn or canceled, or it expired.',
  join_limit: 'This organization has too many requests to join waiting. Try again later.',
  already_member: 'Already a member.',
  invite_new_account: 'This invitation creates a new account, so an account that exists cannot accept it.',
  invite_other_address:
    'This invitation was sent to another address. Sign in as the account that has that address, or verify the address on this one first.',
  account_in_recycle_bin: 'The account that has this address is in the recycle bin. Contact the site administrator.',
  address_needs_invite:
    'Only addresses on the verified domains of the organization can be set. Invite this person instead.',
  invite_code_required: 'Confirm the address of the invitation with a code first.',
  sign_in_required: 'An account already has the address this invitation was sent to. Sign in to it to accept.',
  join_not_allowed: 'Your verified addresses do not let you join this organization this way.',
  join_address_changed:
    'The address this request was submitted with is no longer a verified address of that account. Deny the request.',
  join_person_gone: 'The person who asked has no account that can join now. Deny the request.',
  session_scoped:
    'This sign-in is for one organization only. Sign in with your own password, passkey or sign-in to use the rest of your account.',
  tenant_disabled: 'This organization is disabled: no one can join it at present.',
  already_linked: 'You already have an account linked at this provider. Unlink it first to link another.',
  last_method: 'This is the last way to sign in. Set a password or link another sign-in method first.',
  github_app_client:
    'This provider’s client is the GitHub App’s: change it with the App’s settings in the repository providers.',
  account_not_held:
    'Only a site administrator acts on a person’s account. An organization manages memberships: role, suspension, removal.',
  last_admin: 'At least one administrator has to stay: make someone else one first.',
  invalid_role: 'That is not a role this organization may make: check the name, the description and the permissions.',
  role_exists: 'A role with that name already exists in this organization.',
  role_in_use: 'Members or groups of spaces still hold this role: choose the role they are given in its place.',
  role_limit: 'That is as many roles as an organization, or a person, may have.',
  local_admin_required: 'An administrator who can sign in with a password has to exist first.',
  last_emergency_account: 'This organization requires single sign-on: keep at least one emergency account.',
  emergency_required:
    'Name an emergency account first: once this organization requires single sign-on, it is the way back in if the identity provider fails.',
  emergency_not_ready: 'An emergency account is an active administrator with a password and a passkey.',
  emergency_limit: 'An organization has at most two emergency accounts.',
  emergency_scope:
    'Emergency access reaches this organization’s administration only. Sign in through its single sign-on to use the rest.',
  not_emergency_account: 'You are not one of this organization’s emergency accounts.',
  emergency_not_needed:
    'This organization does not ask for its single sign-on now, or this session has already proved it.',
  emergency_password_required:
    'Emergency access starts from a session signed in with your password: sign in again with it.',
  sso_only_with_registration:
    'With password sign-in off nobody could finish registering an organization. Turn organization creation off first.',
  sso_provider_required:
    'Turn on a single sign-on for this organization first (its own, or one the site offers it): otherwise its people could not sign in.',
  sso_required: 'This organization signs its people in with single sign-on, not with a password.',
  provider_unavailable: 'The sign-in this request was submitted with is not available to this organization any more.',
  captcha_failed: 'The human check did not pass. Try again.',
  captcha_needed:
    'This organization’s forms ask a captcha and the site’s service has no keys to take over. Set the site’s keys first, or switch those forms off.',
  captcha_not_configured: 'Save the site key and the secret first.',
  captcha_needs_public_url:
    'A third-party captcha is checked against the public address. Start the server with --public-url.',
  captcha_secret_required: 'Give the secret of the captcha service.',
  captcha_site_key_required: 'Give the site key of the captcha service.',

  // Signing in and accounts.
  local_login_refused: 'This account cannot sign in with a password. Use the sign-in service.',
  registration_closed: 'Registration is closed here: no account can be created now, not even from an invitation.',
  invite_required:
    'Accounts here are created from an invitation. Open the link in yours, or ask an administrator to invite you.',
  people_limit: 'This organization has reached the number of people it may have.',
  email_domain_not_verified:
    'This address is not on a verified domain of the organization, so its single sign-on could never match it. Verify the domain first.',
  sso_default_tenant:
    'Accounts in the default organization cannot be created by hand while single sign-on is required: these people sign in with it themselves.',
  site_admin_explicit:
    'When creating an administrator in the default organization, state whether they are a site administrator.',
  password_reset_off: 'Password reset is not available.',
  email_domain_not_allowed: 'The domain of this email address is not allowed.',
  email_unverified: 'This email address has not been verified yet.',
  email_verified: 'This email address is already verified.',
  email_limit: 'An account can have at most 10 email addresses.',
  primary_email: 'The primary email address cannot be removed; make another one primary first.',
  email_taken: 'Another account already has this email address.',
  email_not_ascii: 'Email addresses with characters outside ASCII are not accepted on this server.',
  terms_required: 'Accept the terms first.',
  approval_pending: 'A second administrator has to approve this first.',
  passkey_required: 'This account has to sign in with a passkey first.',
  account_disabled:
    'This account was disabled by a site administrator. You can only download your account data and sign out.',
  tenant_sso_required: 'This organization asks you to sign in with its single sign-on first.',
  session_expired_for_tenant: 'Your verification for this organization has ended. Verify again to continue.',
  no_passkey: 'You have no passkey yet. Add one in your security settings first.',
  passkey_not_presentable:
    'A passkey added without presenting the one you had does not verify this session. Use a passkey you had before.',
  password_change_required: 'Choose a new password of your own first.',
  passkey_failed: 'The passkey check did not pass.',
  passkey_unavailable: 'This account has no passkey it can use, so one cannot be required.',
  passkey_requirement_unsatisfiable: 'Some people have no passkey yet, so everyone cannot be required to use one now.',
  reverify_required: 'Verify it is you again to do this.',
  reverify_failed: 'That did not verify you. Try again.',
  email_code_failed: 'That code is not correct, or it has expired. Request a new code.',
  email_code_off: 'Signing in with an emailed code is not available here.',
  signup_expired: 'This sign-up has expired. Request a new code.',
  no_password: 'This account has no password. Verify another way.',
  no_verified_email: 'This account has no verified email address to send a code to.',
  too_many_passkeys: 'The limit on passkeys is reached.',
  token_limit: 'You have too many tokens in use. Revoke one first.',
  token_expired: 'This token has expired.',
  token_invalid: 'This is not a token this server issued.',
  token_revoked: 'This authorization was revoked.',
  token_owner_disabled: 'The account this authorization belongs to is disabled.',
  token_scope: 'The scope of this token does not include this.',

  // Connections and repositories.
  provider_not_configured: 'The server has not set this platform up.',
  not_connected: 'You have no account connected on this platform. Connect one in the settings first.',
  provider_refused: (p) => `${p.provider ?? 'The platform'} refused the request. Check the permissions of the account.`,
  provider_error: (p) => `${p.provider ?? 'The platform'} ran into a problem. Try again later.`,
  provider_in_use: (p) =>
    `Accounts still sign in or connect through this platform${p.accounts ? ` (${p.accounts} accounts)` : ''}. Deal with them first.`,
  provider_limit: 'The limit on platforms of this kind is reached.',
  rotation_in_progress: 'A key rotation is already under way. Finish it, or cancel it, first.',
  no_rotation: 'No key rotation is under way.',
  rotation_too_early:
    'The identity provider needs time to read the next certificate. Finish after a day, or finish at once if you have already given it the certificate.',
  secret_unreadable: "The provider's signing key cannot be read with this server's key.",
  saml_logout_refused: 'The logout request was refused.',
  provider_host_mismatch:
    'People have linked accounts to this GitHub provider on its current host, so it cannot move to another GitHub host. Delete the provider, or remove its linked accounts, first.',
  subject_fixed:
    'Accounts are linked to this provider, so the path of the subject and the host of the user info address cannot change. Delete the provider, or remove its linked accounts, first.',
  name_taken: 'That name is already taken. Choose another.',
  ref_refused: 'GitHub refused to change a branch or a tag: a rule of the organization or the repository protects it.',
  push_failed: 'The content could not be pushed to the repository, so the space was not created.',
  repo_not_in_installation: 'The repository is not among those the installed app reaches. Add it on the platform.',
  app_not_installed: 'The app is not installed on that account yet. Install it first.',
  app_not_allowed: 'This app is not allowed to connect.',
  app_missing_permission: (p) =>
    `The app lacks a permission${p.permission ? ` ("${p.permission}")` : ''}. Update its permissions on the platform.`,
  app_rejected: 'The platform does not accept what was given for the app. Check it and try again.',
  client_rejected: 'The platform refused the authorization.',
  client_too_old: 'This version of the app is no longer supported. Update the app.',
  page_format_newer: 'This page was made by a newer version of PetalBook, and this version cannot change it.',
  key_invalid: 'That is not a valid private key.',
  connection_expired: 'Your connection to this platform has ended. Connect again.',
  connection_missing: 'This connection no longer exists.',
  installation_gone: 'The app has been uninstalled from that account.',
  installation_taken: 'That GitHub installation is already connected to another organization or person on this server.',
  not_installer: 'Only the person who installed the App on the GitHub organization can connect its installation.',

  // The daily text.
  bad_language: 'That is not a valid language tag.',
  api_not_found: 'There is no such interface.',
  bucket_check_failed: 'The bucket did not pass its check, so nothing was saved.',
  builtin: 'This part of a built-in interface is fixed and cannot be changed.',
  header_reenter: (p) =>
    `Enter the value of the header${p.header ? ` ${p.header}` : ''} again: the address changed, so the old value is not sent.`,
  header_missing: (p) => `The header${p.header ? ` ${p.header}` : ''} has no value yet.`,
  not_json: 'The answer is not JSON.',
  too_large: 'The answer is too large.',
  path_error: (p) => `The path${p.field ? ` of "${p.field}"` : ''} is not right.`,
  path_reveals_secret: (p) => `The path${p.field ? ` of "${p.field}"` : ''} would show a secret, so it was refused.`,
  link_uses_header: 'A link cannot use an interface with headers.',
  skip_too_large: 'There is too much to skip.',
  in_use: 'The space is still being used. Try again in a moment.',
  external_path: 'This space is kept in a folder of yours, so its files are left for you to delete.',
  sync_unrelated:
    'That repository has a history of its own that shares nothing with this space, so they cannot be joined. Nothing was changed. Use an empty repository, or join it as a new space.',
  sync_auth:
    'The repository refused the key or token, or does not show this space’s repository to it. Check the address and the access it has (write access is needed to sync).',
  sync_hostkey:
    'The repository’s host key is not the one trusted before. Nothing was sent. If the host really changed its key, disconnect and connect again.',
  sync_dirty:
    'Some files of this space were changed outside PetalBook, and syncing would overwrite them. Let PetalBook save them first (open the space’s folder in Git and commit them), then sync again.',
  sync_busy:
    'The repository is in the middle of a merge or a rebase started somewhere else. Finish or cancel it, then sync again.',
  sync_case:
    'The repository has two files whose names differ only in capital letters, and this computer treats them as one. Rename one of them in the repository, then sync again.',
  sync_moved: 'The repository kept changing while syncing. Try again in a moment.',
  sync_nobranch:
    'The repository no longer has the branch this space syncs with. Check the branch name, or connect it again.',
  sync_failed: 'Syncing did not finish.',
  announcement_state: 'The announcement cannot be changed this way now. Open it again to see where it stands.',
  announcement_problems: 'The announcement cannot be sent yet. Correct what is marked, then send it again.',
}
