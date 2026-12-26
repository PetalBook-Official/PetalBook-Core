// How long a deletion of one's own account waits after it is asked for (docs/api.md, "Deleting your own account"). It
// is the server's AccountDeletionDays (internal/api/accountdeletion.go): change both. Signed in, the number comes with
// the preview; this is for the public page, which is read without a sign-in.
export const ACCOUNT_DELETION_DAYS = 7
