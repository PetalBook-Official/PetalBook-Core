// The shape of the texts of the server's error codes (see apiErrors/): a text, or a function of what the error is
// about. The parameters arrive already written for people (a size as "10 MB", a wait as "30 秒").

export interface ErrorParams {
  // The limit that was hit, and what is used or the size that was sent.
  limit?: string
  used?: string
  size?: string
  // A refused type (415 file_type_not_allowed): the file's extension ("" for none) and the types allowed, in words.
  type?: string
  types?: string
  // What it is about: a file name, a provider, a permission an App lacks, a request header, a field.
  name?: string
  provider?: string
  // The host a refused connection is about (409 partial_unsupported).
  host?: string
  permission?: string
  header?: string
  field?: string
  // The words a refusal is about (422 content_refused), joined for the language.
  words?: string
  // The quota that ran out, and how many spaces or accounts a refusal counts.
  quota?: string
  // Whose it is (507 quota_exceeded of bytes or pages): `person` (the first owner's own limit) or `tenant`.
  scope?: string
  // The feature that is off (403 feature_off), in words.
  feature?: string
  spaces?: string
  accounts?: string
  // 503 temporarily_unavailable: what was refused (`upload_attachment`, `create_space`), and whether the site's
  // administrators were told ("1").
  action?: string
  notified?: string
  // How long to wait before asking again (Retry-After), as a phrase.
  wait?: string
  // The most pages one change may cover (409 link_pages_limit).
  max?: string
  // The seconds a restore is estimated to need (a restoring answer).
  eta?: string
  // The day something may be done again (409 username_change_limit).
  date?: string
  // The time something may be done again (409 move_cooldown).
  when?: string
  // Why the server said no, where a code has several cases (409 remote_required).
  reason?: string
  // What a refusal is about where it is not the whole space: "assets" (409 remote_required).
  about?: string
  // How many files are over the limit (409 attachments_too_large).
  count?: string
  // Some of those files are only in old versions ("1").
  inHistory?: string
  // Another repository is at the address of the one meant.
  replaced?: string
}

export type ErrorText = string | ((p: ErrorParams) => string)
export type ApiErrorTexts = Record<string, ErrorText>
