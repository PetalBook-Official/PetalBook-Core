export interface LicensesMessages {
  title: string
  description: string
  loading: string
  failed: string
  retry: string
  // In place of a license's name and text where the package is not installed.
  unlisted: string
  missing: string
  within: (name: string) => string
}
