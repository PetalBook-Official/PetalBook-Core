import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { adminApi, useTenant } from '@/api/admin'
import { ApiError } from '@/api/client'
import { applyLogo } from '@/api/hooks'
import { FormMessage } from '@/components/auth/Field'
import { ImagePicker } from '@/components/people/ImagePicker'
import { OrgLogo } from '@/components/people/Avatar'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { tp } from '@/i18n/people'
import { useInScope } from '@/lib/scopedClient'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'

const say = (e: unknown, fallback: string) => (e instanceof ApiError || e instanceof Error ? e.message : fallback)

// An organisation's logo, for its administrators (and a site administrator in its scope, or on its page): what it is
// now, upload, remove. Both go through the server's checks (docs/api.md, "An organisation's logo"); the switcher takes
// the new logo at once (api/hooks applyLogo).
export function TenantLogo({ tenant, name }: { tenant: string; name: string }) {
  const qc = useQueryClient()
  const inScope = useInScope()
  const known = useTenant(tenant)
  // What the logo is is not known until the organisation is: "none yet" is not said before that.
  const current = known.data?.logo ?? null
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const w = tp.logo

  const upload = async (file: File) => {
    const r = await inScope(() => adminApi.setTenantLogo(tenant, file)).catch((e: unknown) => {
      throw new Error(say(e, w.failed))
    })
    applyLogo(qc, tenant, r.logo)
    toast.success(w.saved)
  }
  const remove = async () => {
    setBusy(true)
    setProblem('')
    try {
      await inScope(() => adminApi.removeTenantLogo(tenant))
      applyLogo(qc, tenant, null)
      toast.success(w.removed)
    } catch (e) {
      setProblem(say(e, w.failed))
    }
    setBusy(false)
  }
  return (
    <SettingsSection title={w.title} id={`logo-heading-${tenant}`} description={w.help}>
      <div className="flex items-center gap-4" data-slot="tenant-logo">
        <OrgLogo logo={current} name={name} size={64} beside={false} letter />
        {known.isPending ? (
          <span role="status" aria-busy="true" className="min-w-0">
            <span className="sr-only">{t.common.loading}</span>
            <Skeleton className="h-4 w-32" />
          </span>
        ) : (
          <p className="min-w-0 text-sm text-muted-foreground">{current ? w.has : w.none}</p>
        )}
      </div>
      <ImagePicker
        words={w}
        round={false}
        has={current !== null}
        send={upload}
        disabled={busy || known.isPending}
        extra={
          current && (
            <Button
              type="button"
              variant="outline"
              className="h-11 lg:h-8"
              disabled={busy}
              onClick={() => void remove()}
            >
              <Trash2 aria-hidden="true" />
              {busy ? w.removing : w.remove}
            </Button>
          )
        }
      />
      <FormMessage>{problem}</FormMessage>
    </SettingsSection>
  )
}
