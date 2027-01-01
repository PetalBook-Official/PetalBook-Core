import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { Copy, ExternalLink, EyeOff, Globe, RefreshCw, Save, Upload } from 'lucide-react'
import { Link } from 'react-router'
import { useSettingsLink } from '@/components/settings/useSettings'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import {
  errorMessage,
  useConnectionRepos,
  useMorePublishedPages,
  usePublishGithubPages,
  usePublishing,
  usePublishNameCheck,
  usePublishPage,
  usePutPublishing,
  useSpaceId,
  useSpacePermissions,
} from '@/api/hooks'
import type { ContentRefused, GithubPagesState, PublishedPage, Publishing, PublishSection } from '@/api/types'
import { ErrorState } from '@/components/common'
import { PanelSkeleton } from '@/components/skeletons'
import { Guide, GuideSwitch, type GuideStepDef } from '@/components/guide/Guide'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { useRefusal } from '@/components/layout/useSpaceState'
import { useOwnToast } from '@/lib/ownToast'
import { useDebounced } from '@/lib/useDebounced'
import { usePublicOrigin } from '@/lib/publicAddress'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { tp } from '@/i18n/publish'
import PublicTraffic from './PublicTraffic'
import { GuestTextsSection } from '@/components/guests/GuestTextsSection'
import { SettingsNote, SettingsRow, SettingsRows, SettingsSave, SettingsSection } from './SettingsParts'
import { CARD_EDGE } from '@/lib/density'
import { Reveal, Rows, Swap } from '@/components/ui/motion'
import { RowMenu } from '@/components/people/RowMenu'
import { LongList, useListView } from '@/components/sharing/People'
import { RefusedDialog } from '@/components/moderation/RefusedNotice'
import { refusalOf } from '@/components/moderation/refusal'
import { tfl } from '@/i18n/filter'

const a = tp.panel
const SLUG = /^[a-z0-9-]{1,63}$/
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/
const DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/

// What a refusal says: the words of the code when the panel has them, else what the server said.
function why(e: unknown, fallback: string): string {
  if (e instanceof ApiError && e.code === 'target_unreachable') {
    const reason = (e.body as { reason?: string } | undefined)?.reason ?? ''
    if (Object.hasOwn(a.github.reasons, reason)) return (a.github.reasons as Record<string, string>)[reason] as string
  }
  if (e instanceof ApiError && Object.hasOwn(a.errors, e.code)) return (a.errors as Record<string, string>)[e.code]
  return errorMessage(e, fallback)
}

// How the space is published (docs/api.md, "Public pages"): the settings of its public pages, and a list of them with
// a way to take each off. Those who read the space see it; those who manage it change it.
export default function PublishingPanel() {
  const q = usePublishing()
  return (
    <>
      <SettingsSection title={a.title} id="publishing-title" icon={<Globe className="size-4" />}>
        {q.isPending ? (
          <PanelSkeleton />
        ) : q.isError ? (
          <ErrorState error={q.error} message={errorMessage(q.error, a.loadFailed)} onRetry={() => void q.refetch()} />
        ) : (
          <Body v={q.data} />
        )}
      </SettingsSection>
      <GuestTextsSection />
    </>
  )
}

function Body({ v }: { v: Publishing }) {
  const { manage } = useSpacePermissions()
  // Whether the form has a way of publishing switched on: off, the switches are all there is to see.
  const [on, setOn] = useState(v.publish.site || !!v.publish.githubPages)
  // A save draws the form anew: the version that was left, so that the keyboard that was in it is given a place.
  const leftRef = useRef('')
  const version = JSON.stringify(v.publish)
  return (
    <div className="flex flex-col gap-6">
      <Reveal open={!!v.takenDown}>
        {v.takenDown && (
          <p
            role="alert"
            className={`rounded-lg border border-destructive/40 p-3 text-sm text-destructive ${CARD_EDGE}`}
          >
            {(v.takenDown.by === 'site' ? a.takenDownBySite : a.takenDown)(v.takenDown.reason)}
          </p>
        )}
      </Reveal>
      <Reveal open={v.notPublished > 0}>
        <p role="alert" className={`rounded-lg border border-destructive/40 p-3 text-sm text-destructive ${CARD_EDGE}`}>
          {a.notPublished(v.notPublished)}
        </p>
      </Reveal>
      {!v.targets.site && !v.publish.site && !v.targets.githubPages && !v.publish.githubPages && (
        <SettingsNote>{a.targetOff}</SettingsNote>
      )}
      {!manage && <p className="text-xs text-muted-foreground">{a.noManage}</p>}
      <Form key={version} v={v} manage={manage} onToggle={setOn} leftRef={leftRef} />
      <Reveal open={!!v.githubPages}>{v.githubPages && <GithubStatus g={v.githubPages} manage={manage} />}</Reveal>
      <Reveal open={v.withheld.length > 0}>{v.withheld.length > 0 && <WithheldPages v={v} manage={manage} />}</Reveal>
      {/* Who only reads has no switch to turn: the pages marked for publishing are listed for them either way. */}
      <Reveal open={on || (!manage && v.pages.length > 0)}>
        {(on || (!manage && v.pages.length > 0)) && <PublicPages v={v} manage={manage} />}
      </Reveal>
      {manage && v.publish.site && v.publish.slug && <PublicTraffic />}
    </div>
  )
}

// What the name typed says: free, the space's own, taken, or not a name; "" while nothing is to be said.
type NameSay = '' | 'checking' | 'available' | 'current' | 'taken' | 'invalid' | 'refused' | 'failed'

// The check of the public name as it is typed: what can be told from the characters is told at once; the rest is asked
// of the server once the typing has paused. The save checks again and has the last word.
function useNameSay(name: string, saved: string, ask: boolean): NameSay {
  const typed = useDebounced(name, 400)
  const local = name === '' ? '' : !SLUG.test(name) ? 'invalid' : name === saved ? 'current' : null
  const q = usePublishNameCheck(typed, ask && local === null && typed === name)
  if (local !== null) return local
  if (!ask) return ''
  if (typed !== name || q.isPending) return 'checking'
  if (q.isError) return 'failed'
  return q.data.available ? 'available' : q.data.reason
}

function Form({
  v,
  manage,
  onToggle,
  leftRef,
}: {
  v: Publishing
  manage: boolean
  onToggle: (on: boolean) => void
  leftRef: RefObject<string>
}) {
  const toast = useOwnToast()
  const put = usePutPublishing()
  const s = v.publish
  const [site, setSite] = useState(s.site)
  const [slug, setSlug] = useState(s.slug)
  const [title, setTitle] = useState(s.title)
  const [home, setHome] = useState(s.home ?? '')
  const [fields, setFields] = useState(s.fields.join(', '))
  const [showFolders, setShowFolders] = useState(s.showFolders)
  const [index, setIndex] = useState(s.index)
  const g0 = s.githubPages
  const [gh, setGh] = useState(g0 !== null)
  const [ghVia, setGhVia] = useState<'app' | 'user'>(g0?.via ?? 'app')
  const [ghRepo, setGhRepo] = useState(g0?.repository ?? '')
  const [ghBranch, setGhBranch] = useState(g0?.branch ?? 'gh-pages')
  const [ghDomain, setGhDomain] = useState(g0?.domain ?? '')
  const repos = useConnectionRepos('github', gh && manage ? { mine: true } : null)
  const suggestions = (repos.data?.pages.flatMap((p) => p.items) ?? []).filter((r) => r.canPush)
  const ghOff = !v.targets.githubPages && !gh
  const [error, setError] = useRefusal()
  // The field the filter refused of what was last saved.
  const [refusedField, setRefusedField] = useState('')
  const locked = !manage || put.isPending
  // A target that is off for the layers above cannot be turned on; one that is on can always be turned off.
  const siteOff = !v.targets.site && !site
  const origin = usePublicOrigin()
  const base = v.url || `${origin ?? ''}/p/${slug || 'name'}/`
  const name = slug.trim()
  const say = useNameSay(name, s.slug, manage && site)
  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (locked) return
    // With both ways off the fields are put away: nothing of them is checked, and what is saved of them stays.
    if (!site && !gh) return send({ ...s, site, githubPages: null })
    if (site && name === '') return setError(a.slugRequired)
    if (name !== '' && !SLUG.test(name)) return setError(a.slugInvalid)
    if (site && say === 'taken') return setError(a.errors.slug_taken)
    const repo = ghRepo.trim()
    const domain = ghDomain.trim().toLowerCase()
    if (gh && !REPO.test(repo)) return setError(a.github.repositoryInvalid)
    if (gh && domain !== '' && !DOMAIN.test(domain)) return setError(a.github.domainInvalid)
    const input: PublishSection = {
      site,
      githubPages: gh
        ? { repository: repo, branch: ghBranch.trim() || 'gh-pages', via: ghVia, domain: domain === '' ? null : domain }
        : null,
      slug: name,
      title: title.trim(),
      home: home === '' ? null : home,
      fields: [
        ...new Set(
          fields
            .split(',')
            .map((f) => f.trim())
            .filter(Boolean),
        ),
      ],
      showFolders,
      index,
      theme: 'default',
    }
    send(input)
  }
  const send = (input: PublishSection) => {
    setError('')
    setRefusedField('')
    leftRef.current = JSON.stringify(v.publish)
    void put.mutateAsync(input).then(
      () => toast.success(a.saved),
      (e) => {
        setRefusedField(refusalOf(e)?.field ?? '')
        setError(why(e, a.saveFailed))
      },
    )
  }
  const nameBad =
    say === 'taken' ||
    say === 'invalid' ||
    say === 'refused' ||
    (error !== '' && refusedField === 'slug') ||
    error === a.slugInvalid ||
    error === a.slugRequired ||
    error === a.errors.slug_taken
  const github: GithubFields = {
    via: ghVia,
    setVia: setGhVia,
    repo: ghRepo,
    setRepo: (x) => {
      setGhRepo(x)
      setError('')
    },
    branch: ghBranch,
    setBranch: setGhBranch,
    domain: ghDomain,
    setDomain: (x) => {
      setGhDomain(x)
      setError('')
    },
    locked,
    suggestions: suggestions.map((r) => ({ id: r.id, fullName: r.fullName })),
    repoBad: error === a.github.repositoryInvalid,
    domainBad: error === a.github.domainInvalid,
  }
  const anyOn = site || gh
  useEffect(() => onToggle(anyOn), [anyOn, onToggle])
  // What is put away (both ways off) is no change.
  const dirty =
    site !== s.site ||
    gh !== (g0 !== null) ||
    (anyOn &&
      (slug !== s.slug ||
        title !== s.title ||
        home !== (s.home ?? '') ||
        fields !== s.fields.join(', ') ||
        showFolders !== s.showFolders ||
        index !== s.index)) ||
    (gh &&
      (ghVia !== (g0?.via ?? 'app') ||
        ghRepo !== (g0?.repository ?? '') ||
        ghBranch !== (g0?.branch ?? 'gh-pages') ||
        ghDomain !== (g0?.domain ?? '')))
  const form = useRef<HTMLFormElement>(null)
  const back = useCallback(() => form.current?.querySelector<HTMLElement>('[data-slot="switch"]') ?? null, [])
  useEffect(() => {
    if (!leftRef.current || leftRef.current === JSON.stringify(v.publish)) return
    leftRef.current = ''
    // Only where the keyboard was left nowhere: on the page, or on the dialog itself.
    const at = document.activeElement
    if (at && at !== document.body && at.getAttribute('role') !== 'dialog') return
    form.current
      ?.querySelector<HTMLElement>('[data-slot="switch"]:not([data-disabled])')
      ?.focus({ preventScroll: true })
  }, [leftRef, v.publish])
  return (
    <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-3">
      <SettingsRows>
        <SettingsRow
          inline
          title={a.site}
          // Turning it off takes the pages from those who read them: said where there is something to turn off.
          help={siteOff ? a.targetOff : s.site ? a.siteHelp : undefined}
          more={a.description}
          controlId="publishing-site"
        >
          <Switch
            id="publishing-site"
            checked={site}
            disabled={locked || siteOff}
            onCheckedChange={(x) => {
              setSite(x)
              setError('')
            }}
          />
        </SettingsRow>
        <SettingsRow
          inline
          title={a.github.on}
          help={ghOff ? a.github.targetOff : undefined}
          more={ghOff ? undefined : a.github.onHelp}
          controlId="publishing-github"
        >
          <Switch
            id="publishing-github"
            checked={gh}
            disabled={locked || ghOff}
            onCheckedChange={(x) => {
              setGh(x)
              setError('')
            }}
          />
        </SettingsRow>
      </SettingsRows>
      <Reveal open={gh}>
        {gh && (
          <GuideSwitch
            initial={g0 === null ? 'guide' : 'form'}
            guide={<GithubGuide f={github} manage={manage} saving={put.isPending} onSave={() => submit()} />}
            form={<GithubForm f={github} />}
          />
        )}
      </Reveal>
      <Reveal open={anyOn}>
        {anyOn && (
          <SettingsRows>
            <SettingsRow title={a.slug} help={a.slugHelp(base)} controlId="publishing-slug">
              <div className="grid w-full min-w-0 gap-1 @xl:w-64">
                <Input
                  id="publishing-slug"
                  value={slug}
                  maxLength={63}
                  disabled={locked}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full min-w-0"
                  aria-invalid={nameBad}
                  aria-describedby="publishing-slug-say"
                  onChange={(e) => {
                    setSlug(e.target.value.toLowerCase())
                    setError('')
                  }}
                />
                <p
                  id="publishing-slug-say"
                  aria-live="polite"
                  className={`min-h-4 text-xs ${say === 'taken' || say === 'invalid' || say === 'refused' ? 'text-destructive' : 'text-muted-foreground'}`}
                >
                  {say === 'checking' && a.name.checking}
                  {say === 'available' && a.name.available(name)}
                  {say === 'current' && a.name.current}
                  {say === 'taken' && a.name.taken}
                  {say === 'invalid' && a.name.invalid}
                  {say === 'refused' && a.name.refused}
                  {say === 'failed' && a.name.failed}
                </p>
              </div>
            </SettingsRow>
            <SettingsRow title={a.siteTitle} more={a.siteTitleHelp} controlId="publishing-title-field">
              <div className="grid w-full min-w-0 gap-1 @xl:w-64">
                <Input
                  id="publishing-title-field"
                  value={title}
                  maxLength={120}
                  disabled={locked}
                  className="w-full min-w-0"
                  aria-invalid={error !== '' && refusedField === 'title' ? true : undefined}
                  aria-describedby={v.titleWithheld.length > 0 ? 'publishing-title-withheld' : undefined}
                  onChange={(e) => {
                    setTitle(e.target.value)
                    setError('')
                  }}
                />
                <Reveal open={v.titleWithheld.length > 0}>
                  <p id="publishing-title-withheld" className="text-xs break-words text-destructive">
                    {tfl.withheld.publicTitle(v.titleWithheld.join(tfl.refused.join))}
                  </p>
                </Reveal>
              </div>
            </SettingsRow>
            <SettingsRow title={a.home} more={a.homeHelp} controlId="publishing-home">
              <NativeSelect
                id="publishing-home"
                value={home}
                disabled={locked}
                wrapperClassName="@xl:w-64"
                onChange={(e) => setHome(e.target.value)}
              >
                <option value="">{a.homeList}</option>
                {v.pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </NativeSelect>
            </SettingsRow>
            <SettingsRow title={a.fields} help={a.fieldsHelp} controlId="publishing-fields">
              <Input
                id="publishing-fields"
                value={fields}
                disabled={locked}
                className="w-full min-w-0 @xl:w-64"
                autoCapitalize="none"
                onChange={(e) => setFields(e.target.value)}
              />
            </SettingsRow>
            <SettingsRow inline title={a.showFolders} more={a.showFoldersHelp} controlId="publishing-folders">
              <Switch
                id="publishing-folders"
                checked={showFolders}
                disabled={locked}
                onCheckedChange={setShowFolders}
              />
            </SettingsRow>
            <SettingsRow inline title={a.index} more={a.indexHelp} controlId="publishing-index">
              <Switch id="publishing-index" checked={index} disabled={locked} onCheckedChange={setIndex} />
            </SettingsRow>
          </SettingsRows>
        )}
      </Reveal>
      <Reveal open={!!error}>
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      </Reveal>
      {manage && (
        <SettingsSave dirty={dirty} back={back}>
          <Button type="submit" variant="outline" busy={put.isPending && a.save}>
            <Save aria-hidden="true" />
            {a.save}
          </Button>
        </SettingsSave>
      )}
    </form>
  )
}

// What the GitHub Pages target is made of, shared by the guide and the plain form: they fill in the same fields.
interface GithubFields {
  via: 'app' | 'user'
  setVia: (v: 'app' | 'user') => void
  repo: string
  setRepo: (v: string) => void
  branch: string
  setBranch: (v: string) => void
  domain: string
  setDomain: (v: string) => void
  locked: boolean
  suggestions: { id: number | string; fullName: string }[]
  repoBad: boolean
  domainBad: boolean
}

const ViaField = ({ f }: { f: GithubFields }) => (
  <NativeSelect
    id="publishing-github-via"
    aria-label={a.github.via}
    value={f.via}
    disabled={f.locked}
    wrapperClassName="@xl:w-64"
    onChange={(e) => f.setVia(e.target.value === 'user' ? 'user' : 'app')}
  >
    <option value="app">{a.github.viaApp}</option>
    <option value="user">{a.github.viaUser}</option>
  </NativeSelect>
)

const RepoField = ({ f }: { f: GithubFields }) => (
  <>
    <Input
      id="publishing-github-repo"
      aria-label={a.github.repository}
      value={f.repo}
      list="publishing-github-repos"
      disabled={f.locked}
      placeholder="owner/name"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      className="w-full min-w-0 @xl:w-64"
      aria-invalid={f.repoBad}
      onChange={(e) => f.setRepo(e.target.value)}
    />
    <datalist id="publishing-github-repos">
      {f.suggestions.map((r) => (
        <option key={r.id} value={r.fullName} />
      ))}
    </datalist>
  </>
)

const BranchField = ({ f }: { f: GithubFields }) => (
  <Input
    id="publishing-github-branch"
    aria-label={a.github.branch}
    value={f.branch}
    disabled={f.locked}
    autoCapitalize="none"
    spellCheck={false}
    className="w-full min-w-0 @xl:w-64"
    onChange={(e) => f.setBranch(e.target.value)}
  />
)

const DomainField = ({ f }: { f: GithubFields }) => (
  <Input
    id="publishing-github-domain"
    aria-label={a.github.domain}
    value={f.domain}
    disabled={f.locked}
    placeholder="docs.example.com"
    autoCapitalize="none"
    spellCheck={false}
    className="w-full min-w-0 @xl:w-64"
    aria-invalid={f.domainBad}
    onChange={(e) => f.setDomain(e.target.value)}
  />
)

// The plain form of the target: every value in its own row.
function GithubForm({ f }: { f: GithubFields }) {
  return (
    <SettingsRows>
      <SettingsRow title={a.github.via} controlId="publishing-github-via">
        <ViaField f={f} />
      </SettingsRow>
      <SettingsRow title={a.github.repository} more={a.github.repositoryHelp} controlId="publishing-github-repo">
        <RepoField f={f} />
      </SettingsRow>
      <SettingsRow title={a.github.branch} more={a.github.branchHelp} controlId="publishing-github-branch">
        <BranchField f={f} />
      </SettingsRow>
      <SettingsRow title={a.github.domain} more={a.github.domainHelp} controlId="publishing-github-domain">
        <DomainField f={f} />
      </SettingsRow>
    </SettingsRows>
  )
}

// The same values, one step at a time: what to do on GitHub, then what to write here.
function GithubGuide({
  f,
  manage,
  saving,
  onSave,
}: {
  f: GithubFields
  manage: boolean
  saving: boolean
  onSave: () => void
}) {
  // Settings is open over a page: the place to return to travels along to the next section.
  const { state } = useSettingsLink()
  const g = a.github.guide
  const repo = f.repo.trim()
  const domain = f.domain.trim().toLowerCase()
  const owner = repo.split('/')[0] ?? ''
  const repoOk = REPO.test(repo)
  const domainOk = DOMAIN.test(domain)
  const steps: GuideStepDef[] = [
    {
      id: 'via',
      title: g.via.title,
      outside: false,
      body: (
        <>
          <p>{g.via.body}</p>
          <p>
            <Link to="/settings/connections" state={state} replace className="underline underline-offset-4">
              {g.via.connect}
            </Link>
          </p>
        </>
      ),
      children: <ViaField f={f} />,
    },
    {
      id: 'repo',
      title: g.repo.title,
      outside: true,
      body: <p>{g.repo.body}</p>,
      links: [{ label: g.repo.create, href: 'https://github.com/new' }],
      children: <RepoField f={f} />,
      ready: repoOk,
      hint: g.repo.needed,
    },
    {
      id: 'branch',
      title: g.branch.title,
      outside: true,
      body: <p>{g.branch.body}</p>,
      links: repoOk ? [{ label: g.branch.pages, href: `https://github.com/${repo}/settings/pages` }] : [],
      children: <BranchField f={f} />,
    },
    {
      id: 'domain',
      title: g.domain.title,
      outside: true,
      body: (
        <>
          <p>{g.domain.body}</p>
          {domainOk && isApex(domain) && <p>{g.domain.apex}</p>}
        </>
      ),
      links: [
        {
          label: g.domain.docs,
          href: 'https://docs.github.com/pages/configuring-a-custom-domain-for-your-github-pages-site',
        },
      ],
      copy: domainOk && owner !== '' ? dnsRecords(domain, owner, g.domain) : [],
      children: <DomainField f={f} />,
      ready: domain === '' || domainOk,
      hint: a.github.domainInvalid,
    },
    { id: 'save', title: g.save.title, outside: false, body: <p>{g.save.body}</p> },
  ]
  return (
    <Guide
      title={g.title}
      intro={g.intro}
      steps={steps}
      finish={manage ? { label: g.save.action, onClick: onSave, pending: saving } : undefined}
    />
  )
}

// GitHub's addresses for a root domain (a CNAME cannot be at the root).
const PAGES_IPS = ['185.199.108.153', '185.199.109.153', '185.199.110.153', '185.199.111.153']
// Second-level names that registries share out (example.co.uk): the domain to buy is one label more.
const SHARED = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu'])
// How many trailing labels are the domain itself: two (example.com), or three under a shared second level.
const registrable = (labels: string[]): number =>
  labels.length >= 3 && labels.at(-1)!.length === 2 && SHARED.has(labels.at(-2)!) ? 3 : 2
const isApex = (domain: string): boolean => {
  const labels = domain.split('.')
  return labels.length <= registrable(labels)
}
// The records to make at the domain provider: a CNAME for a subdomain, A records for a root domain. The host is what the
// provider's form asks for, the label before the domain ("docs"), or "@" for the root.
function dnsRecords(domain: string, owner: string, w: { host: string; type: string; target: string; a: string }) {
  const labels = domain.split('.')
  if (isApex(domain))
    return [
      { label: w.type, value: 'A' },
      { label: w.host, value: '@' },
      ...PAGES_IPS.map((ip, i) => ({ label: `${w.a} ${i + 1}`, value: ip })),
    ]
  return [
    { label: w.type, value: 'CNAME' },
    { label: w.host, value: labels.slice(0, labels.length - registrable(labels)).join('.') },
    { label: w.target, value: `${owner.toLowerCase()}.github.io` },
  ]
}

// What the pushes to GitHub Pages did: the last one, the last failure, the address of the site, and the note when
// GitHub's own setting is not on. "Publish now" asks for a push at once.
function GithubStatus({ g, manage }: { g: GithubPagesState; manage: boolean }) {
  const toast = useOwnToast()
  const now = usePublishGithubPages()
  const when = (iso: string) => new Date(iso).toLocaleString()
  return (
    <section aria-labelledby="github-status" className="flex flex-col gap-2">
      <h3 id="github-status" className="text-sm font-semibold">
        {a.github.status}
      </h3>
      <Swap on={g.state}>
        <p className="text-sm" role="status">
          {a.github.state[g.state]}
        </p>
      </Swap>
      <p className="text-sm text-muted-foreground">
        {g.lastPush ? a.github.lastPush(when(g.lastPush.at), g.lastPush.files) : a.github.noPush}
      </p>
      <Reveal open={!!g.lastError}>
        {g.lastError && (
          <p
            role="alert"
            className={`rounded-lg border border-destructive/40 p-3 text-sm text-destructive ${CARD_EDGE}`}
          >
            {a.github.lastError(g.lastError.message, g.lastError.attempts)}
            {g.lastError.next && ` ${a.github.retryAt(when(g.lastError.next))}`}
          </p>
        )}
      </Reveal>
      {g.pages.state === 'on' && g.pages.url && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">{a.github.site}</span>
          <a
            href={g.pages.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-w-0 items-center gap-1 break-all underline underline-offset-4"
          >
            {g.pages.url}
            <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="sr-only">{a.openAddress}</span>
          </a>
        </p>
      )}
      <Reveal open={g.pages.state === 'off'}>
        <SettingsNote>{a.github.pagesOff}</SettingsNote>
      </Reveal>
      <Reveal open={g.pages.state === 'unknown'}>
        <SettingsNote>{a.github.pagesUnknown}</SettingsNote>
      </Reveal>
      <Reveal open={g.pages.state === 'on' && g.pages.branch !== '' && g.pages.branch !== g.branch}>
        <SettingsNote>{a.github.pagesBranch(g.pages.branch)}</SettingsNote>
      </Reveal>
      <Reveal open={g.notPublished.length > 0}>
        <div className="grid gap-1" role="alert">
          <h4 className="text-sm font-medium">{a.github.notPublished}</h4>
          <Rows className="grid gap-1 text-sm">
            {g.notPublished.map((n) => (
              <li key={n.path} className={`rounded-lg border p-2 ${CARD_EDGE}`}>
                <span className="break-all font-mono text-xs">{n.path}</span>
                {n.title !== '' && <span className="ml-2">{n.title}</span>}
                <span className="block text-muted-foreground">{a.github.leftOut[n.reason]}</span>
              </li>
            ))}
          </Rows>
        </div>
      </Reveal>
      <p className="text-xs text-muted-foreground">{a.github.removal}</p>
      {manage && (
        <div>
          <Button
            type="button"
            variant="outline"

            busy={now.isPending && a.github.publishNow}
            disabled={g.state === 'pushing'}
            onClick={() =>
              void now.mutateAsync(undefined).then(
                () => toast.success(a.github.publishStarted),
                (e) => toast.error(why(e, a.github.publishFailed)),
              )
            }
          >
            <Upload aria-hidden="true" />
            {a.github.publishNow}
          </Button>
        </div>
      )}
    </section>
  )
}

function PublicPages({ v, manage }: { v: Publishing; manage: boolean }) {
  const space = useSpaceId()
  const more = useMorePublishedPages()
  const [extra, setExtra] = useState<PublishedPage[]>([])
  const [next, setNext] = useState(v.next)
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const pages = [...v.pages, ...extra].filter((p) => !gone.has(p.id))
  return (
    <section aria-labelledby="published-pages" className="flex flex-col gap-2">
      <h3 id="published-pages" className="text-sm font-semibold">
        {a.pages}
      </h3>
      {v.serving && v.url && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">{a.address}</span>
          <a
            href={v.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-w-0 items-center gap-1 break-all underline underline-offset-4"
          >
            {v.url}
            <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="sr-only">{a.openAddress}</span>
          </a>
        </p>
      )}
      <Reveal open={!v.serving && !v.githubPages && pages.length > 0 && !v.takenDown}>
        <p className="text-sm text-muted-foreground">{a.notServing}</p>
      </Reveal>
      {pages.length === 0 && <p className="pb-fade text-sm text-muted-foreground">{a.pagesEmpty}</p>}
      <Rows className="empty:hidden">
        {pages.map((p) => (
          <Row
            key={p.id}
            space={space}
            p={p}
            site={v.serving ? v.url : ''}
            manage={manage}
            onGone={() => setGone((g) => new Set(g).add(p.id))}
          />
        ))}
      </Rows>
      {next && (
        <div>
          <Button
            type="button"
            variant="ghost"

            busy={more.isPending && a.more}
            onClick={() =>
              more.mutate(next, {
                onSuccess: (r) => {
                  setExtra((e) => [...e, ...r.pages])
                  setNext(r.next)
                },
                onError: (e) => toast.error(why(e, a.loadFailed)),
              })
            }
          >
            {a.more}
          </Button>
        </div>
      )}
    </section>
  )
}

// The public pages whose latest version the filter refuses: not served until a version passes. A few, and the rest on
// request.
function WithheldPages({ v, manage }: { v: Publishing; manage: boolean }) {
  const space = useSpaceId()
  const toast = useOwnToast()
  const publish = usePublishPage()
  const view = useListView()
  const [refused, setRefused] = useState<ContentRefused | null>(null)
  // The page it is about: its text is changed there.
  const [asked, setAsked] = useState('')
  const words = tfl.withheld
  const run = (id: string, on: boolean) => {
    setAsked(id)
    void publish.mutateAsync({ id, publish: on }).then(
      () => toast.success(on ? words.shown : a.unpublished),
      (e) => {
        const refusal = refusalOf(e)
        if (refusal) setRefused(refusal)
        else toast.error(why(e, on ? words.checkFailed : tp.menu.unpublishFailed))
      },
    )
  }
  const rows = v.withheld.map((p) => {
    const found = words.contains(p.words.join(tfl.refused.join))
    return {
      key: p.id,
      words: [p.title, ...p.words],
      leaving: publish.isPending && publish.variables.id === p.id,
      node: (
        <>
          <div className="min-w-0 flex-1 py-1">
            <Link
              to={spaceUrls(space).page(p.id)}
              className="block truncate text-sm font-medium underline-offset-4 touch-hit-y hover:underline"
              title={p.title}
            >
              {p.title}
            </Link>
            <p className="text-xs break-words text-muted-foreground">{found}</p>
          </div>
          {manage && (
            <RowMenu
              label={words.actions(p.title)}
              actions={[
                {
                  label: words.checkAgain,
                  icon: <RefreshCw />,
                  onSelect: () => run(p.id, true),
                  disabled: publish.isPending,
                },
                { label: words.stop, icon: <EyeOff />, onSelect: () => run(p.id, false), disabled: publish.isPending },
              ]}
            />
          )}
        </>
      ),
    }
  })
  return (
    <section aria-labelledby="withheld-pages" className="flex flex-col gap-2 pb-2">
      <div>
        <h3 id="withheld-pages" className="text-sm font-semibold">
          {words.title}
        </h3>
        <p className="text-xs text-pretty text-muted-foreground">{words.help}</p>
      </div>
      <LongList
        rows={rows}
        view={view}
        search={words.search}
        none={words.none}
        all={words.viewAll}
        labelledBy="withheld-pages"
      />
      {v.withheldCount > v.withheld.length && (
        <p className="text-xs text-muted-foreground">{words.more(v.withheldCount - v.withheld.length)}</p>
      )}
      <RefusedDialog refused={refused} to={spaceUrls(space).page(asked)} onClose={() => setRefused(null)} />
    </section>
  )
}

function Row({
  space,
  p,
  site,
  manage,
  onGone,
}: {
  space: string
  p: PublishedPage
  // The address of the space's public pages, which stands above the list.
  site: string
  manage: boolean
  onGone: () => void
}) {
  const toast = useOwnToast()
  const unpublish = usePublishPage()
  const copy = () =>
    navigator.clipboard.writeText(p.url).then(
      () => toast.success(tp.menu.copied),
      () => toast.error(tp.menu.copyFailed),
    )
  const stop = () =>
    void unpublish.mutateAsync({ id: p.id, publish: false }).then(
      () => {
        toast.success(a.unpublished)
        onGone()
      },
      (e) => toast.error(why(e, tp.menu.unpublishFailed)),
    )
  return (
    <li className="flex min-h-12 items-center gap-2 py-1 pointer-coarse:min-h-14">
      <div className="min-w-0 flex-1">
        <Link
          to={spaceUrls(space).page(p.id)}
          className="block truncate text-sm font-medium underline-offset-4 touch-hit-y hover:underline"
          title={p.title}
        >
          {p.title}
        </Link>
        {/* Only what sets this address apart: cut short, the whole one would look the same in every row. */}
        <p className="truncate text-xs text-muted-foreground" title={p.url}>
          {site && p.url.startsWith(site) ? `/${p.url.slice(site.length).replace(/^\/+/, '')}` : p.url}
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="shrink-0"
        aria-label={t.fmt.labeled(tp.menu.copy, p.title)}
        title={tp.menu.copy}
        onClick={() => void copy()}
      >
        <Copy aria-hidden="true" />
      </Button>
      <RowMenu
        label={tfl.withheld.actions(p.title)}
        actions={[
          {
            label: a.openPublic,
            icon: <ExternalLink />,
            onSelect: () => void window.open(p.url, '_blank', 'noopener,noreferrer'),
          },
          ...(manage ? [{ label: a.unpublish, icon: <EyeOff />, onSelect: stop, disabled: unpublish.isPending }] : []),
        ]}
      />
    </li>
  )
}
