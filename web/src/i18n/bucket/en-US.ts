// The site's bucket for attachments (5.5): an S3-compatible bucket where a space's attachments may be kept
// (storage.assets “bucket”).

import type { BucketMessages } from '../bucketTypes.ts'

export const bucketEn: BucketMessages = {
  title: 'Attachment bucket',
  intro:
    'A site administrator can set up one S3-compatible bucket where spaces keep their attachments (choose “In the site’s bucket” for “Where attachments go” under Storage & sync → Settings, or let a space’s owner move theirs there in the space’s sync settings). Attachments are always read through the server: the bucket’s address is never given out.',
  loadFailed: 'Could not load the attachment bucket',
  notSet: 'Not set up',
  none: 'Attachments can only be kept in the space or in an attachment repository.',
  setUp: 'Set up',
  setTitle: 'Set up the attachment bucket',
  edit: 'Edit',
  editTitle: 'Edit the attachment bucket',
  discard: { title: 'Discard what you entered?', text: 'It has not been saved.' },
  lastCheck: 'Last check',
  usage: 'In use',
  keyUnset: 'Not set',
  noPrefix: 'None',
  endpoint: 'Endpoint',
  endpointHelp: 'Starts with https://, for example https://s3.example.com. Plain http is for a loopback address only.',
  region: 'Region',
  bucket: 'Bucket',
  prefix: 'Prefix',
  prefixHelp: 'May be empty; otherwise folders that end in /, like pb/.',
  pathStyle: 'Path-style addresses',
  pathStyleHelp:
    'Use endpoint/bucket rather than bucket.endpoint. Most self-hosted services, MinIO among them, need this on.',
  accessKey: 'Access key ID',
  secretKey: 'Secret access key',
  keysHelp: 'The keys are write-only: once saved they are never shown again.',
  keySet: 'Set',
  replaceKeys: 'Replace keys',
  keepKeys: 'Keep the keys in use',
  save: 'Save and check',
  change: 'Save changes and check',
  saving: 'Checking…',
  saved: 'Saved',
  saveFailed: 'Could not save the attachment bucket',
  keysRequired: 'Give the access key ID and the secret access key.',
  states: { ok: 'Working', failing: 'Not working' },
  neverChecked: 'Not checked yet',
  check: 'Check again',
  checking: 'Checking…',
  checkFailed: 'Could not check the attachment bucket',
  spaces: (n: number) => (n === 1 ? '1 space' : `${n} spaces`),
  bytes: (size: string) => `${size} in all`,
  remove: 'Remove the bucket',
  removeTitle: 'Remove the attachment bucket?',
  removeBody: 'Attachments can no longer be kept in a bucket. Nothing in the bucket is changed.',
  removeConfirm: 'Remove',
  removeInUse:
    'Spaces still keep attachments in the bucket, or deletes in it are still owed: it can be removed once they have moved.',
  removeBlocked: (n: number) =>
    `${n === 1 ? '1 space keeps' : `${n} spaces keep`} attachments in the bucket: it can be removed once they have moved.`,
  removed: 'Removed',
  removeFailed: 'Could not remove the attachment bucket',
  cancel: 'Cancel',
  errors: {
    invalid: 'Check what you entered: the endpoint, region, bucket name, prefix and keys.',
    in_use:
      'Spaces still keep attachments in the bucket, or deletes in it are still owed: the endpoint, bucket and prefix stay until they have moved.',
    bucket_check_failed: 'The bucket did not pass its check, so nothing was saved',
    forbidden: 'You do not have permission.',
    not_found: 'The site has no attachment bucket.',
  },
}
