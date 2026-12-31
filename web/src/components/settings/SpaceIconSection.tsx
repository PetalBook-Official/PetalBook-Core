import { useState } from 'react'
import { SmilePlus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useSpaceIcon } from '@/api/hooks'
import type { IconColor, SpaceInfo } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { IconPicker } from '@/components/icons/IconPicker'
import { ImagePicker } from '@/components/people/ImagePicker'
import { SpaceMark } from '@/components/spaces/SpaceMark'
import { Button } from '@/components/ui/button'
import { useRefusal } from '@/components/layout/useSpaceState'
import { isIconColor } from '@/lib/icons/colors'
import { isIconName } from '@/lib/icons/useIcons'
import { t } from '@/i18n'
import { tp } from '@/i18n/people'
import { SettingsSection } from './SettingsParts'
import { Reveal, Swap } from '@/components/ui/motion'

const say = (e: unknown, fallback: string) => (e instanceof ApiError || e instanceof Error ? e.message : fallback)

// The space's icon, for those who manage it: what it is now, an emoji or a Lucide icon (the picker of folders; a Lucide
// icon has one of the eight colors too, an emoji has none), an image (checked before it goes, cropped to a square from its center by the server), or back to none.
// Each is a commit to the space, so it is kept with its files; the list, the switcher and the sidebar take the new icon
// at once (api/hooks useSpaceIcon). Without the manage permission it is only shown.
export function SpaceIconSection({ space, readOnly }: { space: SpaceInfo; readOnly: boolean }) {
  const icon = useSpaceIcon(space.id)
  const [picking, setPicking] = useState(false)
  const [problem, setProblem] = useRefusal()
  const w = tp.spaceIcon
  const current = space.icon ?? null
  const kind = !current ? null : 'url' in current ? 'image' : 'emoji' in current ? 'emoji' : 'icon'
  const busy = icon.set.isPending || icon.upload.isPending || icon.remove.isPending

  const upload = async (file: File) => {
    await icon.upload.mutateAsync(file).catch((e: unknown) => {
      throw new Error(say(e, w.failed))
    })
    toast.success(w.saved)
  }
  const remove = async () => {
    setProblem('')
    try {
      await icon.remove.mutateAsync()
      toast.success(w.removed)
    } catch (e) {
      setProblem(say(e, w.failed))
    }
  }
  const saveText = async (text: string, color: IconColor | '') => {
    if (text === '') {
      await icon.remove.mutateAsync().catch((e: unknown) => {
        throw new Error(say(e, w.failed))
      })
      toast.success(w.removed)
      return
    }
    await icon.set
      .mutateAsync(isIconName(text) ? (color ? { icon: text, color } : { icon: text }) : { emoji: text })
      .catch((e: unknown) => {
        throw new Error(say(e, w.failed))
      })
    toast.success(w.saved)
  }

  return (
    <SettingsSection title={w.title} id="space-icon-title" help={w.help}>
      <div className="flex flex-wrap items-center gap-3">
        {/* The mark says what the icon is; in words only to a screen reader. */}
        <div data-slot="space-icon-state">
          <Swap on={JSON.stringify(current)} className="flex">
            <span className="flex size-16 shrink-0 items-center justify-center rounded-xl border bg-muted/40">
              <SpaceMark icon={current} className="size-10" />
            </span>
            <p className="sr-only">
              {kind === 'image' ? w.imageNow : kind === 'emoji' ? w.emojiNow : kind === 'icon' ? w.iconNow : w.none}
            </p>
          </Swap>
        </div>
        {readOnly ? (
          <p className="text-sm text-muted-foreground">{w.readOnly}</p>
        ) : (
          <div className="min-w-0 flex-1 basis-48">
            <ImagePicker
              terse
              words={w}
              round={false}
              has={kind === 'image'}
              send={upload}
              disabled={busy}
              lost={t.settingsUi.notSaved(space.name)}
              extra={
                <>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => setPicking(true)}>
                    <SmilePlus aria-hidden="true" />
                    {kind === 'emoji' || kind === 'icon' ? w.pickChange : w.pick}
                  </Button>
                  {current && (
                    <Button
                      type="button"
                      variant="outline"
                      busy={icon.remove.isPending && w.removing}
                      disabled={busy}
                      onClick={() => void remove()}
                    >
                      <Trash2 aria-hidden="true" />
                      {w.remove}
                    </Button>
                  )}
                </>
              }
            />
            <IconPicker
              open={picking}
              onOpenChange={setPicking}
              title={w.pickTitle}
              colorsOnlyForNames
              description={w.pickHelp(space.name)}
              icon={current && !('url' in current) ? ('emoji' in current ? current.emoji : current.icon) : ''}
              color={current && 'color' in current && isIconColor(current.color) ? current.color : ''}
              onSave={saveText}
            />
          </div>
        )}
      </div>
      <Reveal open={!!problem}>
        <FormMessage>{problem}</FormMessage>
      </Reveal>
    </SettingsSection>
  )
}
