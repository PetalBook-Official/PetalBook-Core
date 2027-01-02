import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useAdminConnectionProviders, useCreateGitHubProvider } from '@/api/admin'
import { ApiError } from '@/api/client'
import { Field, FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Reveal } from '@/components/ui/motion'
import { tf } from '@/i18n/forge'
import { tg } from '@/i18n/github'
import { AddForge, ForgeCards } from './ForgeCards'
import { GitHubLine } from './GitHubLine'
import { OpenRowsProvider } from './SettingsPanel'
import { CARD_EDGE } from '@/lib/density'

// The connections of "Storage & sync": one line per platform the server can connect to, and under an opened line its
// settings. GitHub comes first; the hosts with an OAuth application (GitLab, Gitea) follow. The GitHub App's
// installations are not the site's to hand out: each person and each organization installs it on their own GitHub
// account and manages that themselves (docs/api.md, "Administration", "Connections").
export function ConnectionsSection({
  before,
  asked,
}: {
  // Lines that stand before the platforms', and the one of them the address asks for.
  before?: ReactNode
  asked?: string
} = {}) {
  const list = useAdminConnectionProviders()
  const [addingGitHub, setAddingGitHub] = useState(false)
  // The kind of host being added ('' while none is).
  const [hostKind, setHostKind] = useState('')
  // The GitHub providers: the first one is always there, even before the list is read.
  const ids = (list.data?.providers ?? []).filter((p) => p.type === 'github').map((p) => p.id)
  const githubs = ids.includes('github') ? ids : ['github', ...ids]
  const kinds = [
    { label: tg.providers.addTitle, add: () => setAddingGitHub(true) },
    { label: tf.admin.typeGitLab, add: () => setHostKind('gitlab') },
    { label: tf.admin.typeGitea, add: () => setHostKind('gitea') },
  ]
  return (
    <SettingsSection
      id="connections-title"
      title={tg.admin.connectionsTitle}
      help={<p>{tg.admin.connectionsIntro}</p>}
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" />}>
            <Plus aria-hidden="true" />
            {tg.admin.add}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-60">
            {kinds.map((k) => (
              <DropdownMenuItem key={k.label} onClick={k.add}>
                {k.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      <OpenRowsProvider single asked={asked}>
        <ul className="-mx-3" data-testid="github-providers">
          {before}
          {githubs.map((id) => (
            <GitHubLine key={id} of={id === 'github' ? {} : { id }} />
          ))}
          <ForgeCards />
        </ul>
      </OpenRowsProvider>
      <Reveal open={addingGitHub}>
        {addingGitHub && (
          <Arrival>
            <AddGitHubProvider onDone={() => setAddingGitHub(false)} />
          </Arrival>
        )}
      </Reveal>
      <Reveal open={!!hostKind && !!list.data}>
        {!!hostKind && list.data && (
          <Arrival>
            <AddForge
              callback={list.data.linkCallback}
              type={hostKind}
              onType={setHostKind}
              onDone={() => setHostKind('')}
            />
          </Arrival>
        )}
      </Reveal>
    </SettingsSection>
  )
}

// A form asked for at the head of the page opens under the list: brought into view.
function Arrival({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])
  return <div ref={ref}>{children}</div>
}

// The form that adds a GitHub provider: where its GitHub is (and, if wanted now, its App as `PUT` takes it).
export function AddGitHubProvider({ org = false, onDone }: { org?: boolean; onDone: () => void }) {
  const create = useCreateGitHubProvider(org)
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('https://')
  const [error, setError] = useState('')
  const pt = tg.providers
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (create.isPending) return
    setError('')
    if (id.trim() === '' || baseUrl.trim() === '') return setError(pt.needFields)
    try {
      await create.mutateAsync({
        id: id.trim(),
        ...(name.trim() ? { name: name.trim() } : {}),
        baseUrl: baseUrl.trim(),
      })
      toast.success(pt.created)
      onDone()
    } catch (err) {
      setError(explainProvider(err))
    }
  }
  return (
    <form
      className={`grid grid-cols-1 gap-4 rounded-lg border p-3 ${CARD_EDGE}`}
      onSubmit={(e) => void submit(e)}
      noValidate
      data-testid="add-github-provider"
    >
      <div className="flex items-center gap-1">
        <h3 className="min-w-0 text-sm font-medium">{pt.addTitle}</h3>
        <HelpPopover>
          <p>{org ? pt.addHelpOrg : pt.addHelp}</p>
        </HelpPopover>
      </div>
      <Field
        label={pt.id}
        help={pt.idHelp}
        value={id}
        onChange={(e) => setId(e.target.value)}
        maxLength={40}
        autoComplete="off"
        spellCheck={false}
        className="w-full min-w-0"
      />
      <Field
        label={pt.name}
        help={pt.nameHelp}
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={80}
        autoComplete="off"
        className="w-full min-w-0"
      />
      <Field
        label={pt.baseUrl}
        help={pt.baseUrlHelp}
        value={baseUrl}
        onChange={(e) => setBaseUrl(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        inputMode="url"
        className="w-full min-w-0"
      />
      <FormNotice>{error}</FormNotice>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={create.isPending && pt.creating}>
          <Plus aria-hidden="true" />
          {pt.create}
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          {tg.admin.cancel}
        </Button>
      </div>
    </form>
  )
}

// The way a refused provider request failed, in words: the reason first, then the code, then what the server said.
function explainProvider(e: unknown): string {
  if (!(e instanceof ApiError)) return tg.admin.errors.failed
  const body = (e.body ?? {}) as { reason?: unknown }
  const reasons = tg.providers.errors.reasons as Record<string, string>
  const codes = tg.providers.errors.codes as Record<string, string>
  if (typeof body.reason === 'string' && Object.hasOwn(reasons, body.reason)) return reasons[body.reason]
  const code = e.code as string
  if (Object.hasOwn(codes, code)) return codes[code]
  if (Object.hasOwn(tg.admin.errors.codes, code)) return (tg.admin.errors.codes as Record<string, string>)[code]
  return e.message || tg.admin.errors.failed
}
