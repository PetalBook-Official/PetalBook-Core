// An organization's own addresses (docs/api.md, "An organization's own address"): the address the site gives it, its
// own domains, the CNAME that points one at the server and the TXT record that proves it.

import type { HostsMessages } from '../hostsTypes.ts'

export const hostsEn: HostsMessages = {
  tab: 'Hosts',
  title: 'Hosts',
  help: 'An organization can be opened at addresses of its own: the one the site gives it, or your own domains. Point a domain at the server, then publish a DNS record to prove you manage it. Until it is verified, the address does not work.',
  loadFailed: "Could not read this organization's hosts",
  slug: {
    badge: 'Given by the site',
    help: 'The address the site gives every organization. It cannot be changed here.',
  },
  own: 'Your own domains',
  empty: 'No domains of your own have been added yet.',
  add: {
    label: 'Domain',
    placeholder: 'docs.example.com',
    title: 'Add a domain',
    help: 'After adding it, set up its DNS as the page shows.',
    submit: 'Add',
    adding: 'Adding…',
    added: (host: string) => `Added ${host}. Set up its DNS as shown below, then choose Check now.`,
    full: (max: number) => `An organization can have at most ${max} domains of its own. Remove one to add another.`,
  },
  states: {
    unverified: 'Unverified',
    verified: 'Verified',
    missing: (since: string) => `Record missing since ${since}`,
  },
  open: (host: string) => `Open ${host}`,
  dns: {
    title: 'Set up DNS',
    cname: (host: string, target: string) =>
      `First point ${host} at the server: add a CNAME record with the value ${target}.`,
    cnameNone: (host: string) =>
      `First point ${host} at the server (a CNAME or an A record; ask the server's operator for the address).`,
    txt: 'Then publish a TXT record that proves you manage the domain:',
    txtName: 'Name',
    txtValue: 'Value',
    shownOnce: 'The code is shown only this once and not again. Copy it now.',
    notShown: 'The code was shown once, when the domain was added, and is not shown again. The name of the record is:',
    lostCode: 'If you lost the code, or it expired, remove the domain and add it again.',
    valid: (when: string) => `Code valid until ${when}`,
    expired: 'The code has expired. Remove the domain and add it again to get a new one.',
  },
  check: {
    tooSoon: 'Checked a moment ago. Try again shortly.',
    verified: (host: string) => `${host} is verified.`,
  },
  remove: {
    label: (host: string) => `Remove ${host}`,
    action: 'Remove',
    title: (host: string) => `Remove ${host}?`,
    body: 'The address and its checks are deleted. To use it later, add and verify it again.',
    verifiedBody:
      'This domain is verified: removing it takes effect at once, and users who sign in or open the organization at this address will no longer reach it.',
    done: (host: string) => `Removed ${host}`,
  },
  failed: 'The action did not succeed',
}
