// An organization asks a verification of the session before its member may read a page by the page's address
// (docs/api.md, "Sharing one page, and links"): the same step as in the app.

import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { ShieldCheck } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { keys, useSession } from '@/api/hooks'
import { VerifyGate } from '@/components/layout/TenantVerify'
import { Button } from '@/components/ui/button'
import { settingsPath } from '@/components/settings/sections'
import { tps } from '@/i18n/pageSharing'
import { ShareNotice } from './Notice'

export function Proof({ tenant, onVerified }: { tenant: string; onVerified: () => void }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const org = useSession().data?.user?.tenants?.find((x) => x.id === tenant)
  // What the organization asks may be newer than the session that was read.
  useEffect(() => void qc.invalidateQueries({ queryKey: keys.session }), [qc])
  if (org?.verify)
    return (
      <VerifyGate
        place={{ id: org.id, slug: org.slug, name: org.name, home: false, verify: org.verify }}
        onVerified={async () => {
          await qc.invalidateQueries({ queryKey: keys.session })
          onVerified()
        }}
        onHome={() => void navigate('/')}
        toSecurity={() => void navigate(settingsPath('security'))}
      />
    )
  return (
    <ShareNotice icon={ShieldCheck} title={tps.reader.proofTitle(org?.name ?? '')} text={tps.reader.proofText}>
      <Button type="button" variant="outline" onClick={() => void navigate('/')}>
        {tps.reader.home}
      </Button>
    </ShareNotice>
  )
}
