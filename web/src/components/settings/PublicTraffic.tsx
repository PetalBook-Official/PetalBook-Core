import { errorMessage, useSpaceTraffic } from '@/api/hooks'
import { ErrorState } from '@/components/common'
import { SiteFigures } from '@/components/admin/traffic/SiteFigures'
import { TrafficChart } from '@/components/admin/traffic/TrafficChart'
import { PanelSkeleton } from '@/components/skeletons'
import { Arrive } from '@/components/ui/motion'
import { tp } from '@/i18n/publish'

const words = tp.traffic

// How often the space's public pages were opened and what was sent for them (docs/api.md, "Traffic of public sites"),
// for those who manage the space. The same figures and days the site's administrators see of it.
export default function PublicTraffic() {
  const q = useSpaceTraffic()
  return (
    <section data-slot="own-traffic" aria-labelledby="own-traffic-title" className="@container/stats space-y-3">
      <div>
        <h3 id="own-traffic-title" className="text-sm font-medium">
          {words.owner.title}
        </h3>
        <p className="text-xs text-muted-foreground">{words.owner.help}</p>
      </div>
      {q.isError && !q.data ? (
        <ErrorState
          error={q.error}
          message={errorMessage(q.error, words.owner.loadFailed)}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <Arrive waiting={!q.data && <PanelSkeleton />}>
          {q.data && (
            <div className="space-y-3">
              <SiteFigures site={q.data} />
              <TrafficChart series={q.data.series} period="days30" />
            </div>
          )}
        </Arrive>
      )}
    </section>
  )
}
