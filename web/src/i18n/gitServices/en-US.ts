// The Git services a space can be connected to.

import type { GitServicesMessages } from '../gitServicesTypes.ts'

export const gitServicesEn: GitServicesMessages = {
  accepted: 'Git services accepted here:',
  any: 'This site accepts repositories on any Git server. By default a host that cannot send contents on demand is refused; an administrator can allow it.',
  unknown: 'The administrator decides which hosts are allowed.',
  refused: (host) => `This site does not accept repositories on ${host}.`,
  full: (host) =>
    `${host} cannot send file contents on demand, so it is refused by default. An administrator can allow it; the server then keeps a complete copy, which takes more room.`,
  fullMark: ' (no contents on demand)',
  join: ', ',
  github: 'GitHub account',
  ssh: (names) =>
    names
      ? `For services whose deploy keys can write to the repository, such as ${names}.`
      : 'For services whose deploy keys can write to the repository.',
  readOnlyKeys: ' Bitbucket access keys can only read and cannot be used.',
  token: (names) =>
    names
      ? `For services where an access token can read and write over HTTPS, such as ${names}.`
      : 'For services where an access token can read and write over HTTPS.',
  githubOnly: 'For GitHub only.',
  device: 'Any Git service with HTTPS or SSH access can be used. The repository is kept in full on this device.',
}
