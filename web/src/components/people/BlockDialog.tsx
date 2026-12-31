// Blocking a person (docs/design/moderation.md, section 6): one dialog that asks, and, when the two still have spaces
// or pages in common, goes on to list them with what can be done about each. Without `person` it takes a whole @username
// instead of asking.

import { useId, useState, type FormEvent } from 'react'
import { CircleMinus, LogOut, UserMinus } from 'lucide-react'
import { toast } from 'sonner'
import { useBlock, type BlockAnswer } from '@/api/blocks'
import { api, ApiError, spaceApi } from '@/api/client'
import { forgetSpace, keys, useSession } from '@/api/hooks'
import { useQueryClient } from '@tanstack/react-query'
import { sharedListKey } from '@/api/pageSharing'
import { FormMessage } from '@/components/auth/Field'
import { useTenant } from '@/components/layout/TenantProvider'
import { LongList, useListView, type ListRow } from '@/components/sharing/People'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { useQuestion } from '@/components/ui/question'
import { failureText } from '@/lib/failure'
import { HOME_TENANT } from '@/lib/currentTenant'
import { tbl } from '@/i18n/blocking'
import { ResponsiveDialog } from './ResponsiveDialog'

export interface Blockee {
  id: string
  name: string
}

export function BlockDialog({ person, onClose }: { person?: Blockee; onClose: () => void }) {
  const words = tbl.dialog
  const block = useBlock()
  const [answer, setAnswer] = useState<BlockAnswer | null>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const form = useId()
  const help = useId()
  const { current, places } = useTenant()
  const org = current === HOME_TENANT ? undefined : places.find((p) => p.id === current)?.name
  const left = answer !== null

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    e?.stopPropagation()
    if (block.isPending) return
    // A block has to show whom it blocked, and so whose an address is: by name only.
    if (!person && !/^@[^\s@]+$/.test(text.trim())) return setError(words.required)
    setError('')
    try {
      const got = await block.mutateAsync(person ? { id: person.id } : { text: text.trim() })
      if (got.shared.length > 0 || got.pages.length > 0) return setAnswer(got)
      toast.success(tbl.toast.blocked(got.block.user.name))
      onClose()
    } catch (err) {
      setError(
        err instanceof ApiError && (err.status === 404 || (!person && err.code === 'invalid'))
          ? words.nobody
          : failureText(err),
      )
    }
  }

  const name = answer?.block.user.name ?? person?.name ?? ''
  return (
    <ResponsiveDialog
      open
      busy={block.isPending}
      onOpenChange={(o) => !o && !block.isPending && onClose()}
      title={left ? tbl.toast.blocked(name) : person ? words.question(person.name) : words.title}
      footer={
        left ? (
          <Button type="button" onClick={onClose}>
            {words.done}
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" disabled={block.isPending} onClick={onClose}>
              {words.cancel}
            </Button>
            {person ? (
              <Button type="button" variant="destructive" busy={block.isPending} onClick={() => void submit()}>
                {words.confirm}
              </Button>
            ) : (
              <Button type="submit" form={form} variant="destructive" busy={block.isPending}>
                {words.confirm}
              </Button>
            )}
          </>
        )
      }
    >
      <div data-slot="block-dialog" className="min-w-0">
        <Reveal open={!left}>
          <div className="flex flex-col gap-3 py-1">
            {person ? (
              <div className="flex flex-col gap-3 text-sm [overflow-wrap:anywhere]">
                {org ? (
                  <>
                    <p>{words.organization(org, person.name)}</p>
                    <p>{words.elsewhere(org, person.name)}</p>
                  </>
                ) : (
                  <p>{words.home(person.name)}</p>
                )}
              </div>
            ) : (
              <form id={form} noValidate onSubmit={(e) => void submit(e)} className="grid gap-1.5">
                <Label htmlFor={`${form}-who`}>{words.field}</Label>
                <Input
                  id={`${form}-who`}
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={words.placeholder}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  aria-describedby={help}
                  aria-invalid={error ? true : undefined}
                />
                <p id={help} className="text-xs text-muted-foreground">
                  {words.help}
                </p>
              </form>
            )}
            <Reveal open={!!error}>
              <FormMessage>{error}</FormMessage>
            </Reveal>
          </div>
        </Reveal>
        <Reveal open={left}>{answer && <Left answer={answer} />}</Reveal>
      </div>
    </ResponsiveDialog>
  )
}

// What the two still have in common: each row's action turns it into nothing, and it leaves.
function Left({ answer }: { answer: BlockAnswer }) {
  const words = tbl.left
  const qc = useQueryClient()
  const me = useSession().data?.user?.id ?? ''
  const { ask, question } = useQuestion()
  const view = useListView()
  const pageView = useListView()
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const spacesTitle = useId()
  const pagesTitle = useId()
  const { id: other, name } = answer.block.user

  // `how` with the key says which button asked.
  const act = async (how: string, key: string, run: () => Promise<unknown>, said: string) => {
    setBusy(`${how}:${key}`)
    try {
      await run()
      toast.success(said)
      setGone((now) => new Set(now).add(key))
      void qc.invalidateQueries({ queryKey: keys.spaces })
      void qc.invalidateQueries({ queryKey: sharedListKey })
    } catch (e) {
      toast.error(`${words.failed}: ${failureText(e)}`)
    }
    setBusy(null)
  }

  const spaces = answer.shared.filter((s) => !gone.has(s.id))
  const pages = answer.pages.filter((p) => !gone.has(`${p.space}/${p.page}`))
  const spaceRows: ListRow[] = spaces.map((s) => ({
    key: s.id,
    words: [s.name],
    node: (
      <div className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
        <span className="min-w-0 flex-1 basis-32 text-sm [overflow-wrap:anywhere]">{s.name}</span>
        <span className="ml-auto flex shrink-0 flex-wrap justify-end gap-2">
          {s.canLeave && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="touch-hit-y"
              busy={busy === `leave:${s.id}` && words.leave}
              disabled={busy !== null}
              onClick={async () => {
                if (
                  !(await ask({
                    title: words.leaveTitle,
                    text: words.leaveText(s.name),
                    discard: words.leave,
                    keep: words.keep,
                  }))
                )
                  return
                await act(
                  'leave',
                  s.id,
                  async () => {
                    await spaceApi(s.id).removeMember(me)
                    forgetSpace(s.id)
                  },
                  words.leftSpace,
                )
              }}
            >
              <LogOut aria-hidden="true" />
              {words.leave}
            </Button>
          )}
          {s.canRemove && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="touch-hit-y"
              busy={busy === `remove:${s.id}` && words.removeFromSpace}
              disabled={busy !== null}
              onClick={async () => {
                if (
                  !(await ask({
                    title: words.removeTitle(name),
                    text: words.removeText(name, s.name),
                    discard: words.removeFromSpace,
                    keep: words.keep,
                  }))
                )
                  return
                // The space stays the person's own: its row goes, as the two share it no longer.
                await act('remove', s.id, () => spaceApi(s.id).removeMember(other), words.removedFromSpace(name))
              }}
            >
              <UserMinus aria-hidden="true" />
              {words.removeFromSpace}
            </Button>
          )}
        </span>
      </div>
    ),
  }))
  const pageRows: ListRow[] = pages.map((p) => ({
    key: `${p.space}/${p.page}`,
    words: [p.title],
    node: (
      <div className="flex w-full min-w-0 items-center gap-3 py-1.5">
        <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{p.title || words.untitled}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 touch-hit-y"
          busy={busy === `page:${p.space}/${p.page}` && words.removePage}
          disabled={busy !== null}
          onClick={() =>
            void act('page', `${p.space}/${p.page}`, () => api.leaveSharedPage(p.space, p.page), words.removedPage)
          }
        >
          <CircleMinus aria-hidden="true" />
          {words.removePage}
        </Button>
      </div>
    ),
  }))
  return (
    <div className="flex flex-col gap-4 py-1" data-slot="block-left">
      {question}
      <Reveal open={spaces.length > 0}>
        <section className="grid min-w-0 gap-1">
          <h3 id={spacesTitle} className="text-sm font-medium [overflow-wrap:anywhere]">
            {words.spaces(name)}
          </h3>
          <LongList
            rows={spaceRows}
            view={view}
            search={words.search}
            none={words.noMatch}
            all={words.viewAll}
            labelledBy={spacesTitle}
          />
        </section>
      </Reveal>
      <Reveal open={pages.length > 0}>
        <section className="grid min-w-0 gap-1">
          <h3 id={pagesTitle} className="text-sm font-medium [overflow-wrap:anywhere]">
            {words.pages(name)}
          </h3>
          <LongList
            rows={pageRows}
            view={pageView}
            search={words.search}
            none={words.noMatch}
            all={words.viewAll}
            labelledBy={pagesTitle}
          />
        </section>
      </Reveal>
    </div>
  )
}
