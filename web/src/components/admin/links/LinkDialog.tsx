import { useId, useState } from 'react'
import { SmilePlus } from 'lucide-react'
import { toast } from 'sonner'
import { isLinksConflict, LinkGone, useChangeLinks } from '@/api/siteLinks'
import type { AdminSiteLink, SiteLinkLook, SiteLinkPlace } from '@/api/types'
import { Field } from '@/components/auth/Field'
import { IconPicker } from '@/components/icons/IconPicker'
import { LinkIcon } from '@/components/links/LinkIcon'
import { FormDialog } from '@/components/people/FormDialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { Segmented } from '@/components/ui/segmented'
import { SwitchField } from '@/components/ui/switch-field'
import { failureText } from '@/lib/failure'
import { firstLook, hasLooks, LINK_PLACES, placesAmong } from '@/lib/linkPlaces'
import { builtInName, linkName } from '@/lib/siteLinks'
import { tsl } from '@/i18n/siteLinks'
import { fromForm, isSound, problemsOf, toForm, type Problems } from './linkForm'

const tf = tsl.form

// One link: a new one (its id is '') or one of the list. What is wrong is said at its field once it was asked to be saved.
export function LinkDialog({
  link,
  open,
  onOpenChange,
}: {
  link: AdminSiteLink
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const change = useChangeLinks()
  const [form, setForm] = useState(() => toForm(link))
  const [tried, setTried] = useState(false)
  const [error, setError] = useState('')
  const [picking, setPicking] = useState(false)
  const placesId = useId()
  const own = link.kind === 'own'
  const said = {
    help: [tf.helpText, tf.helpAddressHelp],
    rules: [tf.rulesText, tf.rulesAddressHelp],
    apps: [tf.appsText, tf.appsAddressHelp],
    own: [tf.ownText, tf.addressHelp],
  }[link.kind]
  const isNew = link.id === ''
  const wrong: Problems = tried ? problemsOf(form) : {}
  const edit = (part: Partial<AdminSiteLink>) => setForm((f) => ({ ...f, ...part }))
  // A place is a key of `places`: there with a look, or not at all.
  const show = (place: SiteLinkPlace, look: SiteLinkLook | undefined) =>
    edit({ places: placesAmong({ ...form.places, [place]: look }) })
  const atAFoot = LINK_PLACES.some((p) => hasLooks(p) && form.places[p])

  const submit = async () => {
    setTried(true)
    setError('')
    if (!isSound(problemsOf(form))) return
    const next = fromForm(form)
    try {
      await change.mutateAsync((links) =>
        isNew
          ? [...links, next]
          : links.some((l) => l.id === link.id)
            ? links.map((l) => (l.id === link.id ? next : l))
            : null,
      )
      onOpenChange(false)
      toast.success(isNew ? tsl.done.added(linkName(next)) : tsl.done.saved)
    } catch (e) {
      setError(
        e instanceof LinkGone
          ? tsl.problems.gone
          : isLinksConflict(e)
            ? tsl.problems.conflict
            : failureText(e) || tsl.problems.failed,
      )
    }
  }

  const name = (tag: 'zh-CN' | 'en-US', label: string, problem?: string, help?: string) => (
    <Field
      label={label}
      help={help}
      error={problem}
      value={form.names[tag]}
      onChange={(e) => edit({ names: { ...form.names, [tag]: e.target.value } })}
      autoComplete="off"
      lang={tag}
    />
  )
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isNew ? tsl.add : own ? tf.editTitle : builtInName(link.kind)}
      description={said[0]}
      cancel={tf.cancel}
      submit={isNew ? (change.isPending ? tf.adding : tf.add) : change.isPending ? tf.saving : tf.save}
      busy={change.isPending}
      onSubmit={() => void submit()}
      error={error}
      slot="link-form"
    >
      {name('zh-CN', tf.zh, wrong.zh)}
      {name('en-US', tf.en, wrong.en, own ? tf.namesHelp : tf.builtInNamesHelp)}
      <Field
        label={tf.address}
        help={said[1]}
        error={wrong.address}
        value={form.url}
        onChange={(e) => edit({ url: e.target.value })}
        placeholder="https://"
        inputMode="url"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label>{tf.icon}</Label>
        <div className="flex items-center gap-3">
          <span
            className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/40"
            data-slot="link-icon"
          >
            <LinkIcon link={form} className="size-5" />
          </span>
          <Button type="button" variant="outline" onClick={() => setPicking(true)}>
            <SmilePlus aria-hidden="true" />
            {tf.chooseIcon}
          </Button>
        </div>
        <IconPicker
          open={picking}
          onOpenChange={setPicking}
          title={tf.iconTitle}
          description={tf.iconText}
          colors={false}
          icon={form.icon}
          color=""
          fallback={<LinkIcon link={{ kind: link.kind, icon: '' }} className="size-5" />}
          onSave={(icon) => {
            edit({ icon })
            return Promise.resolve()
          }}
        />
      </div>
      <div role="group" aria-labelledby={placesId} className="flex min-w-0 flex-col gap-3 pt-1">
        <span id={placesId} className="text-sm font-medium">
          {tf.places}
        </span>
        {LINK_PLACES.map((p) => (
          <div key={p} className="flex min-w-0 flex-col">
            <SwitchField
              label={tf.place[p]}
              help={tf.placeHelp[p]}
              checked={!!form.places[p]}
              onCheckedChange={(on) => show(p, on ? firstLook(p) : undefined)}
            />
            {hasLooks(p) && (
              <Reveal open={!!form.places[p]}>
                <div className="flex min-w-0 pt-2 pl-11">
                  <Segmented
                    label={tf.lookAt(tf.place[p])}
                    value={form.places[p] ?? 'label'}
                    options={[
                      { value: 'label', label: tf.look.label },
                      { value: 'icon', label: tf.look.icon },
                    ]}
                    onChange={(look) => show(p, look as SiteLinkLook)}
                  />
                </div>
              </Reveal>
            )}
          </div>
        ))}
        <Reveal open={atAFoot}>
          <p className="text-xs text-muted-foreground" data-slot="link-icon-note">
            {tf.iconNote}
          </p>
        </Reveal>
        <Reveal open={!!wrong.places}>
          <p role="alert" className="text-xs text-destructive">
            {wrong.places}
          </p>
        </Reveal>
      </div>
    </FormDialog>
  )
}
