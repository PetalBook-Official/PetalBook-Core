// Who sees an announcement: its conditions as rows, a sentence that says them in words, and how many people meet them
// now, from the devices' records.
import { OverList } from '@/components/ui/layerHead'
import { useRef, useState } from 'react'
import { ChevronDown, Globe, Languages, Monitor, Plus, Smartphone, UserCog, X, type LucideIcon } from 'lucide-react'
import {
  useAnnouncementAudience,
  useAnnouncementDevices,
  type AnnouncementConditions,
  type AnnouncementPlatform,
  type PlatformCondition,
} from '@/api/announcements'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Rows, Swap } from '@/components/ui/motion'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Segmented } from '@/components/ui/segmented'
import { languages } from '@/i18n'
import { tan } from '@/i18n/announcements'
import {
  cannotBeMet,
  conditionsSentence,
  hasAny,
  languageName,
  NONE,
  PLATFORMS,
  versionOk,
  versionWords,
} from './conditions'
import { PickOrType } from './PickOrType'

const w = tan.who
const tv = tan.version
export const PLATFORM_ICON: Record<AnnouncementPlatform, LucideIcon> = {
  ios: Smartphone,
  android: Smartphone,
  windows: Monitor,
  macos: Monitor,
  linux: Monitor,
  web: Globe,
}

// The number of people, once it is known. The last one stays while the next is counted.
export function PeopleCount({ conditions }: { conditions: AnnouncementConditions | null }) {
  const q = useAnnouncementAudience(conditions)
  const n = conditions === null ? { people: 0, estimate: false } : q.data
  if (!n) return q.isError ? <span className="pb-fade">{w.peopleShort}</span> : null
  return (
    <span
      data-slot="announcement-count"
      aria-live="polite"
      className={`pb-fade tabular-nums transition-opacity duration-fast motion-reduce:transition-none ${q.isPlaceholderData ? 'opacity-60' : ''}`}
    >
      {w.people(n.people, n.estimate)}
    </span>
  )
}

// `keep` names the announcement: a version typed and not confirmed stays with it.
export function WhoSees({
  keep,
  conditions,
  onChange,
}: {
  keep: string
  conditions: AnnouncementConditions | null
  onChange: (c: AnnouncementConditions) => void
}) {
  const c = conditions ?? NONE
  // The platform whose versions are being picked. One just added opens once the menu has gone.
  const [picking, setPicking] = useState<AnnouncementPlatform | null>(null)
  const added = useRef<AnnouncementPlatform | null>(null)
  const add = useRef<HTMLButtonElement>(null)
  const removed = (next: AnnouncementConditions) => {
    onChange(next)
    add.current?.focus()
  }
  const platformsLeft = PLATFORMS.filter((p) => !c.platforms.some((x) => x.platform === p))
  const langsLeft = languages.filter((l) => !c.langs.includes(l.code))
  const sentence = conditionsSentence(conditions)
  return (
    <div className="grid min-w-0 gap-3" data-slot="announcement-who">
      <Rows as="div" className="grid min-w-0 gap-2 empty:hidden">
        {c.platforms.map((p) => (
          <Row
            key={p.platform}
            Icon={PLATFORM_ICON[p.platform]}
            what={w.platforms[p.platform]}
            onRemove={() => removed({ ...c, platforms: c.platforms.filter((x) => x.platform !== p.platform) })}
          >
            {p.platform !== 'web' && (
              <Versions
                keep={keep}
                p={p}
                open={picking === p.platform}
                onOpen={(o) => setPicking(o ? p.platform : null)}
                onChange={(next) =>
                  onChange({ ...c, platforms: c.platforms.map((x) => (x.platform === p.platform ? next : x)) })
                }
              />
            )}
          </Row>
        ))}
        {c.role && (
          <Row
            key="role"
            Icon={UserCog}
            what={w.role}
            value={w.orgAdmin}
            onRemove={() => removed({ ...c, role: '' })}
          />
        )}
        {c.langs.map((l) => (
          <Row
            key={`lang-${l}`}
            Icon={Languages}
            what={w.lang}
            value={languageName(l)}
            onRemove={() => removed({ ...c, langs: c.langs.filter((x) => x !== l) })}
          />
        ))}
      </Rows>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <DropdownMenu
          onOpenChangeComplete={(open) => {
            if (open || !added.current) return
            setPicking(added.current)
            added.current = null
          }}
        >
          <DropdownMenuTrigger
            render={
              <Button
                ref={add}
                variant="ghost"
                data-slot="announcement-add-condition"
                disabled={!platformsLeft.length && !langsLeft.length && c.role !== ''}
                className="-ml-2.5 text-brand hover:text-brand"
              />
            }
          >
            <Plus aria-hidden="true" />
            {w.add}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={10} className="min-w-52">
            {platformsLeft.length > 0 && (
              <DropdownMenuGroup>
                <DropdownMenuLabel>{w.addPlatform}</DropdownMenuLabel>
                {platformsLeft.map((p) => {
                  const Icon = PLATFORM_ICON[p]
                  return (
                    <DropdownMenuItem
                      key={p}
                      data-add={p}
                      className="min-h-9"
                      onClick={() => {
                        if (p !== 'web') added.current = p
                        onChange({ ...c, platforms: [...c.platforms, { platform: p, from: '', below: '' }] })
                      }}
                    >
                      <Icon aria-hidden="true" />
                      {w.platforms[p]}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuGroup>
            )}
            {c.role === '' && (
              <DropdownMenuGroup>
                <DropdownMenuLabel>{w.addRole}</DropdownMenuLabel>
                <DropdownMenuItem
                  data-add="org_admin"
                  className="min-h-9"
                  onClick={() => onChange({ ...c, role: 'org_admin' })}
                >
                  <UserCog aria-hidden="true" />
                  {w.orgAdmin}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            )}
            {langsLeft.length > 0 && (
              <DropdownMenuGroup>
                <DropdownMenuLabel>{w.addLang}</DropdownMenuLabel>
                {langsLeft.map((l) => (
                  <DropdownMenuItem
                    key={l.code}
                    data-add={l.code}
                    className="min-h-9"
                    onClick={() => onChange({ ...c, langs: [...c.langs, l.code] })}
                  >
                    <Languages aria-hidden="true" />
                    <span lang={l.code}>{l.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {conditions === null && (
          <Button variant="ghost" onClick={() => onChange(NONE)}>
            {w.clear}
          </Button>
        )}
      </div>
      <Swap on={sentence}>
        <span
          data-slot="announcement-sentence"
          className={`block text-xs/5 ${cannotBeMet(conditions) ? 'text-danger-text' : 'text-muted-foreground'}`}
        >
          {sentence}
        </span>
      </Swap>
    </div>
  )
}

export const everyone = (c: AnnouncementConditions | null) => c !== null && !hasAny(c)

function Row({
  Icon,
  what,
  value,
  onRemove,
  children,
}: {
  Icon: LucideIcon
  what: string
  value?: string
  onRemove: () => void
  children?: React.ReactNode
}) {
  const label = w.remove([what, value].filter(Boolean).join(' '))
  return (
    <div
      data-slot="announcement-condition"
      className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg bg-background pr-1.5 pl-3 text-sm shadow-xs ring-1 ring-foreground/5 dark:bg-card"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
        <span className="shrink-0">{what}</span>
        {value && <span className="min-w-0 truncate font-medium">{value}</span>}
        {children}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        title={label}
        onClick={onRemove}
        className="shrink-0 text-muted-foreground"
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}

function Versions({
  keep,
  p,
  open,
  onOpen,
  onChange,
}: {
  keep: string
  p: PlatformCondition
  open: boolean
  onOpen: (open: boolean) => void
  onChange: (p: PlatformCondition) => void
}) {
  const [bound, setBound] = useState<'below' | 'from'>(p.from && !p.below ? 'from' : 'below')
  const q = useAnnouncementDevices(open)
  const here = q.data?.platforms.find((x) => x.platform === p.platform)
  const known = here?.versions ?? []
  const value = p[bound]
  const count = (v: (typeof known)[number]) => (bound === 'below' ? v.older : here!.devices - here!.unknown - v.older)
  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            data-slot="announcement-version"
            className="-mx-1.5 inline-flex min-h-8 min-w-0 touch-hit-y items-center gap-1.5 rounded-md px-1.5 text-left font-medium outline-none transition-colors duration-fast hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:bg-muted motion-reduce:transition-none"
          />
        }
      >
        <span className="min-w-0 wrap-anywhere">{versionWords(p) || w.anyVersion}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={10} className="w-72 max-w-[calc(100vw-2rem)] gap-1.5 p-1.5">
        <OverList className="grid gap-1.5">
          <Segmented
            label={tv.mode}
            value={bound}
            onChange={(v) => setBound(v as 'below' | 'from')}
            className="pointer-coarse:my-1.5"
            options={[
              { value: 'below', label: tv.below },
              { value: 'from', label: tv.from },
            ]}
          />
          <p key={bound} className="pb-fade px-2 pt-1 text-xs text-muted-foreground">
            {bound === 'below' ? tv.belowHelp : tv.fromHelp}
          </p>
        </OverList>
        <PickOrType
          key={`${bound}-list`}
          label={bound === 'below' ? tv.belowHelp : tv.fromHelp}
          value={value}
          options={[
            { value: '', label: tv.none },
            // One that nobody uses any more is still the one that was set.
            ...(value && !known.some((v) => v.version === value) ? [{ value, label: value }] : []),
            ...known.map((v) => ({ value: v.version, label: v.version, note: tv.devices(count(v)) })),
          ]}
          onPick={(v) => {
            onChange({ ...p, [bound]: v })
            onOpen(false)
          }}
          type={tv.type}
          field={tv.field}
          ok={versionOk}
          invalid={tv.invalid}
          placeholder="1.4.0"
          keep={`${keep}:version:${p.platform}:${bound}`}
          empty={
            known.length === 0 && (
              <p className="pb-fade px-2 py-2 text-xs text-muted-foreground">
                {q.isError ? tv.failed : q.data ? tv.noVersions : tv.loading}
              </p>
            )
          }
        />
        {!!here?.unknown && (
          <p className="pb-fade px-2 pb-1.5 text-xs text-muted-foreground" data-slot="announcement-unknown">
            {tv.unknown(here.unknown)}
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}
