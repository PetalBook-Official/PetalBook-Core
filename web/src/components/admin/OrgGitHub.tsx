import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useOrgGitHubProviders } from '@/api/admin'
import { GitHubInstallations } from '@/components/settings/GitHubInstallations'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { t } from '@/i18n'
import { tg } from '@/i18n/github'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { AddGitHubProvider } from './ConnectionsSection'
import { GitHubLine } from './GitHubLine'
import { OpenRowsProvider } from './SettingsPanel'
import { useAdminPaths } from './TenantScope'
import { SECTION_STACK_Y } from '@/lib/density'

// The organization's own GitHub installations, in its console (Storage, GitHub): any of its administrators installs the
// site's App on the organization's GitHub organization, sees it and disconnects it. GitHub sends the browser back
// here, in the same scope. Where the site allows it (features.ownGithub), the organization also has its own GitHub
// providers, an App on its own GitHub Enterprise Server, which only it uses.
export function OrgGitHub() {
  const { path } = useAdminPaths()
  return (
    <div className={`max-w-3xl ${SECTION_STACK_Y}`}>
      <OrgGitHubProviders />
      <GitHubInstallations of="org" returnTo={path('storage', 'github')} />
    </div>
  )
}

function OrgGitHubProviders() {
  const list = useOrgGitHubProviders()
  const [adding, setAdding] = useState(false)
  if (list.isPending) return <SectionSkeleton />
  if (list.isError)
    return (
      <ErrorState
        error={list.error}
        message={t.fmt.labeled(tg.providers.org.loadFailed, list.error.message)}
        onRetry={() => void list.refetch()}
      />
    )
  const own = list.data.providers.filter((p) => p.scope === 'organization')
  const site = list.data.providers.filter((p) => p.scope === 'site')
  // Nothing to show of it while the organization has none and may not add one.
  if (own.length === 0 && !list.data.own) return null
  const o = tg.providers.org
  return (
    <section
      aria-labelledby="org-github-providers-title"
      className="flex flex-col gap-4"
      data-testid="org-github-providers"
    >
      <div className="flex items-center gap-1">
        <h3 id="org-github-providers-title" className="min-w-0 text-sm font-medium">
          {o.title}
        </h3>
        <HelpPopover>
          <p>{o.intro}</p>
        </HelpPopover>
      </div>
      {site.length > 0 && (
        <p className="text-xs text-muted-foreground">{o.siteProviders(site.map((p) => `${p.label} (${p.host})`))}</p>
      )}
      {own.length > 0 && (
        <OpenRowsProvider single>
          <ul className="-mx-3">
            {own.map((p) => (
              <GitHubLine key={p.id} of={{ id: p.id, org: true }} />
            ))}
          </ul>
        </OpenRowsProvider>
      )}
      {!list.data.own && <p className="text-xs text-muted-foreground">{o.ownOff}</p>}
      <Reveal open={list.data.own && adding}>
        {list.data.own && adding && <AddGitHubProvider org onDone={() => setAdding(false)} />}
      </Reveal>
      <Reveal open={list.data.own && !adding}>
        {list.data.own && !adding && (
          <div>
            <Button type="button" variant="outline" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              {tg.providers.add}
            </Button>
          </div>
        )}
      </Reveal>
    </section>
  )
}
