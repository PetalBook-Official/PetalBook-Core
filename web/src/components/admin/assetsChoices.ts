import { useBucketAllowed, useSiteBucket } from '@/api/siteBucket'
import { useAcrossSite } from './TenantScope'

// The values `storage.assets` offers, without "bucket" while the site has no bucket (the server lists the value always;
// choosing it then is refused). A value already set stays, so a row never shows a value it cannot name. The site's
// administrators ask the site's bucket; an organisation's administrators read what the settings allow them.
export function useAssetsChoices(key: string, choices: string[] | undefined, current?: unknown): string[] | undefined {
  const site = useAcrossSite()
  const bucket = useSiteBucket(site && key === 'storage.assets')
  const allowed = useBucketAllowed(!site && key === 'storage.assets')
  if (key !== 'storage.assets' || !choices) return choices
  const has = site ? !!bucket.data?.bucket : allowed
  return has || current === 'bucket' ? choices : choices.filter((c) => c !== 'bucket')
}
