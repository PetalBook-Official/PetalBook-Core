import { useId, useState } from 'react'
import { SmilePlus } from 'lucide-react'
import { toast } from 'sonner'
import { isLinksConflict, LinkGone, useChangeLinks } from '@/api/siteLinks'
import type { AdminSiteLink, SiteLinkPlace } from '@/api/types'
import { Field } from '@/components/auth/Field'
import { IconPicker } from '@/components/icons/IconPicker'
import { LinkIcon } from '@/components/links/LinkIcon'
import { FormDialog } from '@/components/people/FormDialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { SwitchField } from '@/components/ui/switch-field'
import { failureText } from '@/lib/failure'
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
  const isNew = link.id === ''
  const wrong: Problems = tried ? problemsOf(form) : {}
  const edit = (part: Partial<AdminSiteLink>) => setForm((f) => ({ ...f, ...part }))
  const show = (place: SiteLinkPlace, on: boolean) =>
    edit({ places: (['menu', 'signIn'] as const).filter((p) => (p === place ? on : form.places.includes(p))) })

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
      description={link.kind === 'help' ? tf.helpText : link.kind === 'rules' ? tf.rulesText : tf.ownText}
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
        help={own ? tf.addressHelp : link.kind === 'help' ? tf.helpAddressHelp : tf.rulesAddressHelp}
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
      {own && (
        <div role="group" aria-labelledby={placesId} className="flex min-w-0 flex-col gap-3 pt-1">
          <span id={placesId} className="text-sm font-medium">
            {tf.places}
          </span>
          <SwitchField
            label={tf.menu}
            help={tf.menuHelp}
            checked={form.places.includes('menu')}
            onCheckedChange={(on) => show('menu', on)}
          />
          <SwitchField
            label={tf.signIn}
            help={tf.signInHelp}
            checked={form.places.includes('signIn')}
            onCheckedChange={(on) => show('signIn', on)}
          />
          <Reveal open={!!wrong.places}>
            <p role="alert" className="text-xs text-destructive">
              {wrong.places}
            </p>
          </Reveal>
        </div>
      )}
    </FormDialog>
  )
}
