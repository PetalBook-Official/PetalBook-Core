import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Camera, MoreHorizontal, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { applyAvatar, useConnections } from '@/api/hooks'
import type { Avatar as AvatarData, User } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { BrandIcon } from '@/components/brand/BrandIcon'
import { ImagePicker } from '@/components/people/ImagePicker'
import { Avatar } from '@/components/people/Avatar'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { avatarOf } from '@/lib/avatar'
import { tp } from '@/i18n/people'
import { Reveal } from '@/components/ui/motion'

const say = (e: unknown, fallback: string) => (e instanceof ApiError || e instanceof Error ? e.message : fallback)

// What changes the person's picture (accounts mode). The avatar itself is the control: pressing it (by mouse, touch or
// keyboard) opens the file chooser, and hover or focus shows a camera over it. A small menu beside it, only when there is
// something in it, takes the GitHub account's picture (only when they connected it) and goes back to the initials. What
// is of the person's header (their name, an edit button) comes as `children`, in the same row. The new picture is in the
// session and the account at once, so every list that shows them takes it.
export function PictureActions({ user, children }: { user: User; children?: ReactNode }) {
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
      applyAvatar(qc, user.id, r ? r.avatar : avatarOf({ id: user.id, name: user.name, username: user.username }))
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
    applyAvatar(qc, user.id, r.avatar)
    toast.success(w.saved)
  }
  const menuOn = !!github || has
  return (
    <div className="flex flex-col gap-2" data-slot="picture-actions" aria-label={w.title} role="group">
      <ImagePicker
        words={w}
        round
        has={has}
        send={upload}
        disabled={busy !== null}
        row={(open, picking) => (
          <>
            <button
              type="button"
              data-slot="avatar-button"
              aria-label={has ? w.change : w.choose}
              title={has ? w.change : w.choose}
              disabled={busy !== null || picking}
              onClick={open}
              className="group/avatar relative shrink-0 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
            >
              <Avatar id={user.id} name={user.name} username={user.username} avatar={user.avatar} size={64} />
              <span
                aria-hidden="true"
                data-slot="avatar-overlay"
                className="absolute inset-0 grid place-items-center rounded-full bg-black/50 text-white opacity-0 transition-opacity group-hover/avatar:opacity-100 group-focus-visible/avatar:opacity-100"
              >
                <Camera className="size-5" />
              </span>
              {/* On a touch screen there is no hover: a small camera stays on the corner to say it can be pressed. */}
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -bottom-0.5 hidden size-6 place-items-center rounded-full border bg-background text-muted-foreground pointer-coarse:grid"
              >
                <Camera className="size-3.5" />
              </span>
            </button>
            {menuOn && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={w.menu}
                      title={w.menu}
                      disabled={busy !== null}
                    />
                  }
                >
                  <MoreHorizontal aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-auto min-w-44">
                  {github && (
                    <DropdownMenuItem onClick={() => void run('github', w.saved, () => api.takeAvatarFrom(github.id))}>
                      <BrandIcon type="github" />
                      {w.github}
                    </DropdownMenuItem>
                  )}
                  {has && (
                    <DropdownMenuItem onClick={() => void run('remove', w.removed, () => api.removeAvatar())}>
                      <Trash2 aria-hidden="true" />
                      {busy === 'remove' ? w.removing : w.remove}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {children}
          </>
        )}
      />
      <p className="-mt-1 text-xs text-muted-foreground" data-slot="picture-hint">
        {w.hint}
      </p>
      {github && <p className="-mt-1 text-xs text-muted-foreground">{w.githubHelp}</p>}
      <Reveal open={!!problem}>
        <FormMessage>{problem}</FormMessage>
      </Reveal>
    </div>
  )
}
