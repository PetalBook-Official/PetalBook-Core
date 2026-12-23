// An organization's email domains (3.6 d2): the claim, the DNS record that proves it, the daily recheck, and the
// confirmation before the feature is switched off.

import type { DomainsMessages } from '../domainsTypes.ts'

export const domainsEn: DomainsMessages = {
  title: 'Email domains',
  // The organization console's Sign-in tab: its single sign-on and its email domains.
  signinTab: 'Sign-in',
  // A verified domain routed to one of the organization's own sign-in providers (3.6 d3).
  route: {
    label: (domain: string) => `Sign-in provider for ${domain}`,
    short: 'Sign-in provider',
    none: 'Not routed',
    help: 'The sign-in page sends users with an address on this domain to this provider.',
    own: 'This organization’s',
    site: 'Offered by the site',
    saved: 'Saved',
  },
  help: 'Claim the email domains your members use, then publish a DNS record to prove you manage each. Only the exact domain counts: claim subdomains one by one. A claim that is not verified has no effect.',
  featureOff: 'The email domains feature is off for this organization: the claims are kept but have no effect.',
  loadFailed: "Could not load this organization's domains",
  add: {
    label: 'Domain',
    placeholder: 'example.com',
    title: 'Claim a domain',
    help: 'Only the exact domain counts: claim subdomains one by one.',
    submit: 'Claim',
    adding: 'Claiming…',
    added: (domain: string) => `Claimed ${domain}. Publish one of the records below, then choose Check now.`,
  },
  empty: 'No domains have been claimed yet.',
  states: {
    unverified: 'Unverified',
    verified: 'Verified',
    missing: (since: string) => `Missing since ${since}`,
    lapsed: 'Lapsed',
  },
  restrictedBadge: 'No other organizations',
  mixedBadge: 'Mixed scripts',
  mixedHelp:
    'A part of this domain mixes scripts (such as a Cyrillic letter among Latin ones), which can make a name look like another one. Make sure it is the domain you intend before you trust or move it.',
  // The site's list: every organization's claims, and moving a verified domain to another organization.
  site: {
    title: 'Email domains',
    help: 'The email domains every organization has claimed. A verified domain can be moved to another organization: its DNS record remains valid.',
    loadFailed: 'Could not load the domains',
    empty: 'No organization has claimed a domain yet.',
    more: 'Load more',
    tenant: (name: string) => `Organization: ${name}`,
    transfer: 'Transfer',
    transferLabel: (domain: string) => `Transfer ${domain}`,
    transferTitle: (domain: string) => `Transfer ${domain}`,
    transferHelp:
      'Move this verified domain to another organization. The organization that holds it loses it; each organization sees only its own side in its audit log.',
    to: 'To',
    pick: 'Choose an organization',
    confirm: 'Transfer',
    cancel: 'Cancel',
    done: (domain: string, name: string) => `Moved ${domain} to ${name}`,
  },
  punycode: (key: string) => `In DNS: ${key}`,
  records: {
    title: 'Publish one of these records',
    help: "Add either record to the domain's DNS. The code is shown here only once.",
    type: 'Type',
    name: 'Name',
    value: 'Value',
    copy: (what: string) => `Copy the ${what}`,
    copied: 'Copied',
    copyFailed: 'Could not copy. Select it and copy it manually.',
    txtFirst: 'TXT (recommended)',
    cname: 'CNAME',
  },
  hidden: {
    title: 'Name of the record',
    help: 'The code is shown once, when it is generated. If you no longer have it, generate a new one and publish the new record.',
  },
  code: {
    validUntil: (when: string) => `Code valid until ${when}`,
    expired: 'Code expired',
    renew: 'New code',
    renewing: 'Generating a code…',
    renewed: 'A new code was generated: publish the new record. The old code is no longer valid.',
  },
  check: {
    now: 'Check now',
    checking: 'Checking…',
    again: (s: number) => `Check again in ${s} s`,
    last: (when: string, by: string) => `Last checked ${when} (${by})`,
    by: { manual: 'manual', daily: 'daily recheck' },
    results: {
      found: (via: string) => `The record was found (${via}).`,
      missing: 'No record was found.',
      wrong_value: 'A record is there, but not with this code:',
      dns_error: 'The DNS lookup failed; this does not count as missing:',
    },
    verified: (domain: string) => `${domain} is verified.`,
    nextDaily: (when: string) => `Next daily recheck: ${when}`,
    lapsedHelp:
      'Its record was missing for 7 days, so the claim lapsed. Generate a new code, publish the record, and check it to verify again.',
    missingHelp: 'The daily recheck cannot find its record. If it is still missing after 7 days, the claim lapses.',
  },
  restrict: {
    label: 'Prevent others from creating organizations on this domain',
    help: 'Registering a new organization with an address on this domain is refused, with a prompt to join yours. It applies to verified domains only.',
    on: 'On: no one else can create an organization on this domain.',
    off: 'Off: others can create organizations on this domain.',
  },
  remove: {
    action: 'Remove',
    label: (domain: string) => `Remove ${domain}`,
    title: (domain: string) => `Remove ${domain}?`,
    body: 'The claim and its checks are deleted. To use the domain later, claim and verify it again.',
    verifiedBody:
      'This domain is verified: removing it takes effect at once. Another organization can verify it afterwards.',
    confirm: 'Remove',
    cancel: 'Cancel',
    done: (domain: string) => `Removed ${domain}`,
  },
  failed: 'The action did not succeed',
  // Joining by email domain (3.6 d5): each verified domain's join mode, and the requests that wait for approval.
  join: {
    label: (domain: string) => `How users with an address on ${domain} join`,
    short: 'Joining at sign-up',
    modes: { off: 'Off', auto: 'Join automatically', request: 'Request, then administrator approval' },
    help: 'Users who sign up with an address on this domain either become members of this organization at once, or request to join and wait for an administrator. Verified domains only; subdomains do not count.',
    badge: { auto: 'Joins automatically', request: 'Approval needed' },
    saved: 'Saved',
  },
  // The role of a person who joins by domain, automatically or by approval (domains.joinRole).
  joinRole: {
    title: 'Role of users who join',
    help: 'The role given to a user who joins this organization by the domain of their address, at once or when an administrator approves the request. Administrators are never created this way.',
    label: 'Role at joining',
    roles: { member: 'Member', viewer: 'Viewer' } as Record<string, string>,
    saved: 'Saved',
  },
  // Turning join off or removing the domain cancels the requests that wait (domain_join_off).
  joinOff: {
    title: (domain: string) => `Cancel the requests waiting on ${domain}?`,
    body: (n: number) =>
      `${n} ${n === 1 ? 'request to join is' : 'requests to join are'} waiting. If you continue, ${n === 1 ? 'it is' : 'they are'} canceled. No account is created, and the ${n === 1 ? 'username is' : 'usernames are'} released.`,
    loading: 'Counting the waiting requests…',
    confirm: 'Continue',
    cancel: 'Back',
  },
  requests: {
    title: 'Requests to join',
    help: 'Users who asked to join: by an address on one of your verified domains, or on their own while new members need approval. Approving lets them in (a new account is created then) and notifies them by email; denying also notifies them by email and releases the username.',
    loadFailed: 'Could not load the requests to join',
    empty: 'No requests are waiting.',
    emptyAll: 'There are no requests yet.',
    showAll: 'Also show decided requests',
    more: 'Load more',
    line: (username: string, email: string) => `${username} · ${email}`,
    asked: (when: string) => `Asked ${when}`,
    expires: (when: string) => `Expires ${when}`,
    decided: (when: string, by: string) => (by ? `${when} by ${by}` : when),
    states: {
      pending: 'Waiting',
      approved: 'Approved',
      denied: 'Denied',
      withdrawn: 'Withdrawn',
      expired: 'Expired',
      cancelled: 'Canceled',
    },
    approve: 'Approve',
    deny: 'Deny',
    approveLabel: (username: string) => `Approve ${username}`,
    denyLabel: (username: string) => `Deny ${username}`,
    approved: (username: string) => `Approved ${username}: the account was created`,
    denied: (username: string) => `Denied ${username}`,
    denyTitle: (username: string) => `Deny ${username}'s request?`,
    denyBody: 'No account is created. The user is notified by email, and the username is released.',
    cancel: 'Cancel',
  },
  // Before a feature that is in use is switched off (change_capabilities).
  capability: {
    title: (feature: string) => `Turn off ${feature}?`,
    help: 'This feature is in use. Turning it off stops it for the organizations below and deletes nothing: turning it on again restores everything as it was.',
    loading: 'Counting what would stop working…',
    line: (domains: number, verified: number) =>
      `${domains} ${domains === 1 ? 'domain' : 'domains'}, ${verified} verified`,
    requestsLine: (n: number) => `${n} ${n === 1 ? 'request' : 'requests'} to join waiting`,
    providersLine: (providers: number, enabled: number) =>
      `${providers} sign-in ${providers === 1 ? 'provider' : 'providers'}, ${enabled} on`,
    captchaLine: (provider: string) => `own captcha provider: ${provider}`,
    typeLabel: (n: number) => `Type ${n} to confirm`,
    confirm: 'Turn off',
    cancel: 'Cancel',
    failed: 'The action did not succeed',
  },
}
