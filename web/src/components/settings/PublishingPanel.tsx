import { useState, type FormEvent } from 'react'
import { Copy, ExternalLink, Globe, Save } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import {
  errorMessage,
  useMorePublishedPages,
  usePublishing,
  usePublishPage,
  usePutPublishing,
  useSpaceId,
  useSpacePermissions,
} from '@/api/hooks'
import type { PublishedPage, Publishing, PublishSection } from '@/api/types'
import { ErrorState, PageFallback, Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { spaceUrls } from '@/lib/urls'
import { tp } from '@/i18n/publish'
import { SettingsNote, SettingsRow, SettingsRows, SettingsSection } from './SettingsParts'

const a = tp.panel
const SLUG = /^[a-z0-9-]{1,63}$/

// What a refusal says: the words of the code when the panel has them, else what the server said.
function why(e: unknown, fallback: string): string {
  if (e instanceof ApiError && Object.hasOwn(a.errors, e.code)) return (a.errors as Record<string, string>)[e.code]
  return errorMessage(e, fallback)
}

// How the space is published (docs/api.md, "Public pages"): the settings of its public pages, and a list of them with
// a way to take each off. Those who read the space see it; those who manage it change it.
export default function PublishingPanel() {
  const q = usePublishing()
  return (
    <SettingsSection
      title={a.title}
      id="publishing-title"
      description={a.description}
      icon={<Globe className="size-4" />}
    >
      {q.isPending ? (
        <PageFallback />
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error, a.loadFailed)} onRetry={() => void q.refetch()} />
      ) : (
        <Body v={q.data} />
      )}
    </SettingsSection>
  )
}

function Body({ v }: { v: Publishing }) {
  const { manage } = useSpacePermissions()
  return (
    <div className="grid gap-6">
      {v.takenDown && (
        <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
          {a.takenDown(v.takenDown.reason)}
        </p>
      )}
      {v.notPublished > 0 && (
        <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
          {a.notPublished(v.notPublished)}
        </p>
      )}
      {!v.targets.site && !v.publish.site && <SettingsNote>{a.targetOff}</SettingsNote>}
      {!manage && <p className="text-xs text-muted-foreground">{a.noManage}</p>}
      <Form key={JSON.stringify(v.publish)} v={v} manage={manage} />
      <PublicPages v={v} manage={manage} />
    </div>
  )
}

function Form({ v, manage }: { v: Publishing; manage: boolean }) {
  const put = usePutPublishing()
  const s = v.publish
  const [site, setSite] = useState(s.site)
  const [slug, setSlug] = useState(s.slug)
  const [title, setTitle] = useState(s.title)
  const [home, setHome] = useState(s.home ?? '')
  const [fields, setFields] = useState(s.fields.join(', '))
  const [showFolders, setShowFolders] = useState(s.showFolders)
  const [index, setIndex] = useState(s.index)
  const [error, setError] = useState('')
  const locked = !manage || put.isPending
  // A target that is off for the layers above cannot be turned on; one that is on can always be turned off.
  const siteOff = !v.targets.site && !site
  const base = v.url || `${window.location.origin}/p/${slug || 'name'}/`
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (locked) return
    const name = slug.trim()
    if (site && name === '') return setError(a.slugRequired)
    if (name !== '' && !SLUG.test(name)) return setError(a.slugInvalid)
    const input: PublishSection = {
      site,
      githubPages: null,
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
    setError('')
    put.mutate(input, {
      onSuccess: () => toast.success(a.saved),
      onError: (e) => setError(why(e, a.saveFailed)),
    })
  }
  return (
    <form onSubmit={submit} noValidate>
      <SettingsRows>
        <SettingsRow title={a.site} help={siteOff ? a.targetOff : a.siteHelp} controlId="publishing-site">
          <Switch id="publishing-site" checked={site} disabled={locked || siteOff} onCheckedChange={setSite} />
        </SettingsRow>
        <SettingsRow title={a.slug} help={a.slugHelp(base)} controlId="publishing-slug">
          <Input
            id="publishing-slug"
            value={slug}
            maxLength={63}
            disabled={locked}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="w-full min-w-0 @xl:w-64"
            aria-invalid={
              error !== '' && (error === a.slugInvalid || error === a.slugRequired || error === a.errors.slug_taken)
            }
            onChange={(e) => {
              setSlug(e.target.value.toLowerCase())
              setError('')
            }}
          />
        </SettingsRow>
        <SettingsRow title={a.siteTitle} help={a.siteTitleHelp} controlId="publishing-title-field">
          <Input
            id="publishing-title-field"
            value={title}
            maxLength={120}
            disabled={locked}
            className="w-full min-w-0 @xl:w-64"
            onChange={(e) => setTitle(e.target.value)}
          />
        </SettingsRow>
        <SettingsRow title={a.home} help={a.homeHelp} controlId="publishing-home">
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
        <SettingsRow title={a.showFolders} help={a.showFoldersHelp} controlId="publishing-folders">
          <Switch id="publishing-folders" checked={showFolders} disabled={locked} onCheckedChange={setShowFolders} />
        </SettingsRow>
        <SettingsRow title={a.index} help={a.indexHelp} controlId="publishing-index">
          <Switch id="publishing-index" checked={index} disabled={locked} onCheckedChange={setIndex} />
        </SettingsRow>
        <SettingsRow title={a.theme} controlId="publishing-theme">
          <NativeSelect id="publishing-theme" value="default" disabled wrapperClassName="@xl:w-64">
            <option value="default">{a.themeDefault}</option>
          </NativeSelect>
        </SettingsRow>
      </SettingsRows>
      <p className="mt-2 text-xs text-muted-foreground">{a.github}</p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {manage && (
        <div className="mt-4">
          <Button
            type="submit"
            variant="outline"
            className="max-md:h-10 pointer-coarse:min-h-11"
            disabled={put.isPending}
          >
            {put.isPending ? <Spinner /> : <Save aria-hidden="true" />}
            {a.save}
          </Button>
        </div>
      )}
    </form>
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
    <section aria-labelledby="published-pages" className="grid gap-2">
      <h3 id="published-pages" className="border-b pb-2 text-sm font-semibold">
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
      {!v.serving && pages.length > 0 && !v.takenDown && (
        <p className="text-sm text-muted-foreground">{a.notServing}</p>
      )}
      {pages.length === 0 ? (
        <p className="text-sm text-muted-foreground">{a.pagesEmpty}</p>
      ) : (
        <ul className="divide-y divide-border/70">
          {pages.map((p) => (
            <Row key={p.id} space={space} p={p} manage={manage} onGone={() => setGone((g) => new Set(g).add(p.id))} />
          ))}
        </ul>
      )}
      {next && (
        <div>
          <Button
            type="button"
            variant="ghost"
            className="max-md:h-10 pointer-coarse:min-h-11"
            disabled={more.isPending}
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
            {more.isPending && <Spinner />}
            {a.more}
          </Button>
        </div>
      )}
    </section>
  )
}

function Row({ space, p, manage, onGone }: { space: string; p: PublishedPage; manage: boolean; onGone: () => void }) {
  const unpublish = usePublishPage()
  const copy = () =>
    navigator.clipboard.writeText(p.url).then(
      () => toast.success(tp.menu.copied),
      () => toast.error(tp.menu.copyFailed),
    )
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
      <div className="min-w-0 flex-1">
        <Link
          to={spaceUrls(space).page(p.id)}
          className="block truncate text-sm font-medium underline-offset-4 hover:underline"
        >
          {p.title}
        </Link>
        <a
          href={p.url}
          target="_blank"
          rel="noopener noreferrer"
          className="block truncate text-xs text-muted-foreground underline-offset-4 hover:underline"
        >
          {p.url}
        </a>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="max-md:h-10 pointer-coarse:min-h-11"
          onClick={() => void copy()}
        >
          <Copy aria-hidden="true" />
          {a.copy}
        </Button>
        {manage && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="max-md:h-10 pointer-coarse:min-h-11"
            disabled={unpublish.isPending}
            onClick={() =>
              unpublish.mutate(
                { id: p.id, publish: false },
                {
                  onSuccess: () => {
                    toast.success(a.unpublished)
                    onGone()
                  },
                  onError: (e) => toast.error(why(e, tp.menu.unpublishFailed)),
                },
              )
            }
          >
            {a.unpublish}
          </Button>
        )}
      </div>
    </li>
  )
}
