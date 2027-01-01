// Which of the settings the server lists have a row in each layer: the page's rows, and what the search finds.

// Settings with a page of their own: the welcome pages' space is picked there, not typed as an id; the storage budget's
// page has its details; the allowed apps are a list, on the page of third-party apps and tokens.
const OWN_PAGE = new Set(['welcome.space', 'storage.advanced', 'thirdParty.apps'])

export const siteRows = <S extends { key: string }>(settings: readonly S[]) =>
  settings.filter((s) => !OWN_PAGE.has(s.key))

export const tenantRows = <S extends { key: string; layers: readonly string[] }>(settings: readonly S[]) =>
  siteRows(settings).filter((s) => s.layers.includes('tenant'))
