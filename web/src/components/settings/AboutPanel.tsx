import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, Ellipsis, FileText, Lock } from 'lucide-react'
import { api } from '@/api/client'
import { useSession } from '@/api/hooks'
import { Logo } from '@/components/brand/Logo'
import { MeRow } from '@/components/layout/MeRow'
import { UpdateAbout } from '@/components/update/UpdateAbout'
import { useTenant } from '@/components/layout/TenantProvider'
import { Button } from '@/components/ui/button'
import { Rows } from '@/components/ui/motion'
import { toast } from 'sonner'
import { fewLinks } from '@/lib/fewLinks'
import { browserOs, systemName, webBuild } from '@/lib/clientInfo'
import { ROW_LIST, ROW_LIST_OUT, ROW_MARK, ROW_SECOND } from '@/lib/listRow'
import { LinkIcon } from '@/components/links/LinkIcon'
import { useHelpItems } from '@/components/onboarding/useHelpItems'
import { useSiteLinks } from '@/components/links/useSiteLinks'
import { viewAsId } from '@/lib/viewAs'
import { isOn, SITE_PLACE, usePresence } from '@/lib/known'
import { shellIdentity, shellInfo, type ShellInfo } from '@/lib/shell'
import { t } from '@/i18n'
import { tab } from '@/i18n/about'
import { ts } from '@/i18n/signin'
import { tnav } from '@/i18n/nav'

// The site's links before the entry that shows all of them.
const LINKS_SHOWN = 5

// Which version of PetalBook this is, and the lines to copy into a report of a fault: versions, system and window size,
// never a name or an address.

// What the app says of itself: undefined while it is asked, null on the web and where it cannot say.
function useShellInfo(): ShellInfo | null | undefined {
  const [info, setInfo] = useState<ShellInfo | null | undefined>(() => (shellIdentity() ? undefined : null))
  useEffect(() => {
    let on = true
    void shellInfo().then((answer) => on && setInfo(answer))
    return () => void (on = false)
  }, [])
  return info
}

export default function AboutPanel() {
  const session = useSession().data
  const signedIn = session?.mode === 'accounts' && !!session.user
  const shell = shellIdentity()
  const info = useShellInfo()
  // Told to a site's administrators and by the engine on this device only (docs/api.md, "Meta").
  const meta = useQuery({ queryKey: ['meta'], queryFn: ({ signal }) => api.meta(signal), staleTime: Infinity })
  const server = meta.data?.version
  // Whoever had the server's row the last time keeps its room while it is asked, so nothing under it moves.
  const serverComes = isOn(usePresence('about.server', meta.data && !!server, SITE_PLACE)) && meta.isPending
  const { places, current } = useTenant()
  const slug = places.find((p) => p.id === current)?.slug
  const links = useSiteLinks('about')
  // Without an account menu (no accounts, or a view as another person) the tour and the guides are opened from here.
  const help = useHelpItems()
  const noMenu = session?.mode !== 'accounts' || viewAsId() !== null
  const [allLinks, setAllLinks] = useState(false)
  const { first, rest } = fewLinks(links, allLinks ? Infinity : LINKS_SHOWN)
  const legal = useQuery({
    queryKey: ['register', slug ?? ''],
    queryFn: ({ signal }) => api.registerInfo(slug, signal),
    enabled: signedIn,
    retry: false,
  }).data

  const appVersion = info && (info.build ? tab.withBuild(info.app, info.build) : info.app)
  const channel =
    info?.channel === 'test' ? tab.testBuild : info?.channel === 'development' ? tab.developmentBuild : null
  const serverRow =
    server || serverComes ? [{ id: 'server', label: tab.server, note: tab.serverNote, value: server ?? '\u00a0' }] : []
  const web = { id: 'web', label: tab.web, note: tab.webNote, value: webBuild }
  // Under the name stands the version of what this is, the app's in an app, and it has no row of its own.
  const rows = [...(shell ? [web] : []), ...serverRow]

  const copy = async () => {
    const lines = [
      t.appName,
      ...(appVersion ? [t.fmt.labeled(tab.app, appVersion)] : []),
      ...(channel ? [channel] : []),
      ...[web, ...serverRow.filter(() => !!server)].map((v) => t.fmt.labeled(v.label, v.value)),
      t.fmt.labeled(tab.system, systemName(shell?.os ?? browserOs()) || tab.unknownSystem),
      t.fmt.labeled(tab.window, `${window.innerWidth} × ${window.innerHeight}`),
    ]
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      toast.success(tab.copied)
    } catch {
      toast.error(tab.copyFailed)
    }
  }

  // In an app the version is the app's; until it says one there is none to name.
  const headline = shell ? info?.app : webBuild
  return (
    <div data-slot="about" className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Logo className="size-12 shrink-0 rounded-xl" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-base font-semibold">{t.appName}</span>
            {channel && (
              <span data-about="channel" className="rounded-full bg-brand/15 px-2 py-0.5 text-xs/4 text-brand">
                {channel}
              </span>
            )}
          </div>
          <p data-about="version" className="text-sm break-words tabular-nums select-text">
            {headline ? tab.version(headline) : '\u00a0'}
            {info?.build && (
              <span data-about="build" className="text-muted-foreground">
                {tab.buildAside(info.build)}
              </span>
            )}
          </p>
        </div>
      </div>

      <UpdateAbout />

      {noMenu && (
        <Rows className={`${ROW_LIST} ${ROW_LIST_OUT} empty:hidden`}>
          {help.map(({ key, label, Icon, run }) => (
            <li key={key}>
              <MeRow Icon={Icon} label={label} onClick={run} />
            </li>
          ))}
        </Rows>
      )}

      <Rows className={`${ROW_LIST} ${ROW_LIST_OUT} empty:hidden`}>
        {rows.map((v) => (
          <li key={v.id} data-about={v.id} className="flex min-h-14 items-center gap-3 px-2 py-1">
            <span className="min-w-0 flex-1">
              <span className="block text-sm/5 font-medium">{v.label}</span>
              <span className="block text-xs/4 text-muted-foreground">{v.note}</span>
            </span>
            {/* (A new element when the value comes: words that replace others are not seen to move.) */}
            <span key={v.value} className="max-w-1/2 text-right text-sm break-words tabular-nums select-text">
              {v.value}
            </span>
          </li>
        ))}
      </Rows>

      <div className="flex flex-col items-start gap-2">
        <Button variant="outline" data-slot="about-copy" onClick={() => void copy()}>
          <Copy />
          {tab.copy}
        </Button>
        <p className={`${ROW_SECOND} whitespace-normal`}>{tab.copyNote}</p>
      </div>

      {signedIn && (
        <Rows className={`${ROW_LIST} ${ROW_LIST_OUT} empty:hidden`}>
          {/* The site's links first: the terms come with another answer, under them. */}
          {first.map(({ key, link, label, href }) => (
            <li key={`link-${key}`}>
              <MeRow mark={<LinkIcon link={link} className={ROW_MARK} />} label={label} href={href} />
            </li>
          ))}
          {rest.length > 0 && (
            <li key="links">
              <MeRow Icon={Ellipsis} label={tnav.allLinks(links.length)} onClick={() => setAllLinks(true)} />
            </li>
          )}
          {legal?.termsUrl && (
            <li key="terms">
              <MeRow Icon={FileText} label={ts.terms.termsLink} href={legal.termsUrl} />
            </li>
          )}
          {legal?.privacyUrl && (
            <li key="privacy">
              <MeRow Icon={Lock} label={ts.terms.privacyLink} href={legal.privacyUrl} />
            </li>
          )}
        </Rows>
      )}
    </div>
  )
}
