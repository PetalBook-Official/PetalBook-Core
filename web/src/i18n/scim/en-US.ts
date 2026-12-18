// An organization's SCIM provisioning (docs/api.md, "Identity additions", "SCIM 2.0"): the switch, the address and the
// tokens its identity provider (Entra ID, Okta) uses to make and remove its people and groups.

import type { ScimMessages } from '../scimTypes.ts'

export const scimEn: ScimMessages = {
  tab: 'Provisioning',
  title: 'SCIM provisioning',
  help: "Let your identity provider (Microsoft Entra ID, Okta) make and remove this organization's people and groups. A person it provisions is a member of the organization; their account stays their own, and removing them here never deletes it. Turning someone off in the provider suspends their place in the organization at once.",
  loadFailed: "Could not read this organization's provisioning",
  enable: {
    label: 'Allow SCIM provisioning',
    help: 'While this is off, the provider is refused and its tokens do nothing.',
    on: 'SCIM provisioning is on.',
    off: 'SCIM provisioning is off.',
    failed: 'Could not change the setting.',
  },
  endpoint: {
    title: 'Where to point the provider',
    label: 'SCIM base URL',
    help: 'Enter this as the tenant URL (Entra ID) or the SCIM connector base URL (Okta), with a token below as the secret token or bearer token.',
  },
  sync: {
    last: (when: string) => `Last request from the provider: ${when}`,
    never: 'The provider has not called yet.',
  },
  tokens: {
    title: 'Tokens',
    help: 'A token lets one provider connection act for this organization only. It is shown once, when it is made, and kept only as a fingerprint: if it is lost, revoke it and make another.',
    empty: 'No token yet.',
    prefix: 'Starts with',
    by: (name: string) => `made by ${name}`,
    created: (when: string) => `Made ${when}`,
    used: (when: string) => `Last used ${when}`,
    unused: 'Never used',
    revoke: 'Revoke',
    revokeLabel: (name: string) => `Revoke the token ${name}`,
    revokeTitle: (name: string) => `Revoke the token ${name}?`,
    revokeBody: 'The provider using it is refused from this moment, and can no longer make or remove people or groups.',
    revoked: (name: string) => `Revoked ${name}.`,
    cancel: 'Cancel',
    full: (max: number) => `An organization has at most ${max} tokens. Revoke one to make another.`,
  },
  make: {
    label: 'Name',
    placeholder: 'Entra ID',
    submit: 'Make a token',
    making: 'Making…',
    failed: 'Could not make the token.',
  },
  fresh: {
    title: (name: string) => `Token ${name}`,
    help: 'Copy it now: it is not shown again.',
    label: 'Token',
    done: 'Done',
  },
  failed: 'Something went wrong. Try again.',
}
