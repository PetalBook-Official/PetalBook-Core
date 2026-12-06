import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { applyAvatar, useConnections } from '@/api/hooks'
import type { Avatar as AvatarData, User } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { BrandIcon } from '@/components/brand/BrandIcon'
import { Avatar } from '@/components/people/Avatar'
import { ImagePicker } from '@/components/people/ImagePicker'
import { Button } from '@/components/ui/button'
import { avatarOf } from '@/lib/avatar'
import { tp } from '@/i18n/people'
import { SettingsSection } from './SettingsParts'

const say = (e: unknown, fallback: string) => (e instanceof ApiError || e instanceof Error ? e.message : fallback)

// The person's picture (accounts mode): what is shown now, a way to upload one, to take the one their GitHub account
// has (only when they connected it), and to go back to the initials. The new picture is in the session and the account
// at once, so every list that shows them takes it.
export function PictureSection({ user }: { user: User }) {
  const qc = useQueryClient()
  const providers = useConnections().data?.providers
  const github = providers?.find((p) => p.type === 'github' && p.connection && p.host.toLowerCase() === 'github.com')
  const has = !!user.avatar && 'url' in user.avatar
  const [busy, setBusy] = useState<'github' | 'remove' | null>(null)
  const [problem, setProblem] = useState('')
  const w = tp.picture

  const run = async (kind: 'github' | 'remove', done: string, call: () => Promise<{ avatar: AvatarData } | void>) => {
    setBusy(kind)
    setProblem('')
    try {
      const r = await call()
      // Removing answers nothing: the default is made here, as the server makes it.
      applyAvatar(qc, r ? r.avatar : avatarOf({ id: user.id, name: user.name, username: user.username }))
      toast.success(done)
    } catch (e) {
      setProblem(say(e, w.failed))
    }
    setBusy(null)
  }
  const upload = async (file: File) => {
    const r = await api.setAvatar(file).catch((e: unknown) => {
      throw new Error(say(e, w.failed))
    })
    applyAvatar(qc, r.avatar)
    toast.success(w.saved)
  }
  const big = 'h-11 lg:h-8'
  return (
    <SettingsSection title={w.title} id="picture-heading" description={w.help}>
      <div className="flex items-center gap-4">
        <Avatar id={user.id} name={user.name} username={user.username} avatar={user.avatar} size={64} beside={false} />
        <p className="min-w-0 text-sm text-muted-foreground" data-slot="picture-state">
          {has ? w.pictureNow : w.initialsNow}
        </p>
      </div>
      <ImagePicker
        words={w}
        round
        has={has}
        send={upload}
        disabled={busy !== null}
        extra={
          <>
            {github && (
              <Button
                type="button"
                variant="outline"
                className={big}
                disabled={busy !== null}
                onClick={() => void run('github', w.saved, () => api.takeAvatarFrom(github.id))}
              >
                <BrandIcon type="github" />
                {w.github}
              </Button>
            )}
            {has && (
              <Button
                type="button"
                variant="outline"
                className={big}
                disabled={busy !== null}
                onClick={() => void run('remove', w.removed, () => api.removeAvatar())}
              >
                <Trash2 aria-hidden="true" />
                {busy === 'remove' ? w.removing : w.remove}
              </Button>
            )}
          </>
        }
      />
      {github && <p className="-mt-1 text-xs text-muted-foreground">{w.githubHelp}</p>}
      <FormMessage>{problem}</FormMessage>
    </SettingsSection>
  )
}
