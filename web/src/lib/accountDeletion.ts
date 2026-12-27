// How long a deletion of one's own account waits after it is asked for (docs/api.md, "Deleting your own account"). It
// is the server's AccountDeletionDays (internal/auth/accountdeletion.go): change both. Signed in, the number comes with
// the preview; this is for the public page, which is read without a sign-in.
export const ACCOUNT_DELETION_DAYS = 7

// How long it waits when the person ended Sign in with Apple, their only way in, at Apple: the server's
// AppleDeletionDays (the same file).
export const APPLE_DELETION_DAYS = 30
