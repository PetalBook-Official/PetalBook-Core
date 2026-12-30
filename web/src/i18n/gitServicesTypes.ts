export interface GitServicesMessages {
  accepted: string
  any: string
  unknown: string
  refused: (host: string) => string
  full: (host: string) => string
  fullMark: string
  join: string
  github: string
  ssh: (names: string) => string
  readOnlyKeys: string
  token: (names: string) => string
  githubOnly: string
  device: string
}
