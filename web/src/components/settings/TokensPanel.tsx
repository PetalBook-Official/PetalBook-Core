import { useRef, useState, type FormEvent } from 'react'
import { CopyButton } from '@/components/ui/copy-button'
import { Ban, Plus } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { keys, useSession, useSpaces } from '@/api/hooks'
import type { ApiToken, CreatedToken, TokenAccess } from '@/api/types'
import { Field, FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { BoxRowsSkeleton } from '@/components/skeletons'
import { TokenItem } from '@/components/tokens/TokenItem'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { shortcutText } from '@/components/editor/shortcuts'
import { t } from '@/i18n'
import { tk } from '@/i18n/tokens'
import { ttp } from '@/i18n/thirdParty'
import { Feature, useFeature } from '@/lib/features'
import { isOn, useOrgPlace, usePresence } from '@/lib/known'
import { readsOnly } from '@/lib/access'
import GrantsSection from './GrantsSection'
import { McpGuide } from './McpGuide'
import { SettingsSection } from './SettingsParts'
import { CARD_EDGE, SECTION_STACK } from '@/lib/density'
import { Checkbox } from '@/components/ui/checkbox'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { usePrivate } from '@/lib/privateEntry'
import { Reveal, Rows } from '@/components/ui/motion'
import { ScrollDown } from '@/components/ui/scroll-down'

const EXPIRY_CHOICES = [30, 90, 365, 0] as const

// API tokens (accounts mode): make one, see the ones there are, revoke one. The
// secret of a new token is shown here once, from the response that made it.
export default function TokensPanel() {
  // Tokens and MCP are features an administrator may have switched off: what makes a new one is not shown, but the
  // person's own are still listed and can be revoked (those endpoints stay on).
  return (
    <div className={`flex w-full min-w-0 flex-col ${SECTION_STACK}`}>
      <Feature name="thirdParty.access" fallback={<GrantsSection off />}>
        <GrantsSection />
      </Feature>
      <Feature name="tokens.access" fallback={<TokensBlock off />}>
        <TokensBlock />
      </Feature>
      <McpGuide />
    </div>
  )
}

function TokensBlock({ off = false }: { off?: boolean }) {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: keys.tokens, queryFn: ({ signal }) => api.tokens(signal), staleTime: 15_000 })
  const [making, setMaking] = useState(false)
  const [fresh, setFresh] = useState<CreatedToken | null>(null)
  const [revoking, setRevoking] = useState<ApiToken | null>(null)
  const [busy, setBusy] = useState(false)

  const revoke = async () => {
    if (!revoking) return
    setBusy(true)
    try {
      await api.revokeToken(revoking.id)
      toast.success(tk.revoked)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : tk.revokeFailed)
    }
    // Whatever happened, the list may have moved on.
    void qc.invalidateQueries({ queryKey: keys.tokens })
    setRevoking(null)
    setBusy(false)
  }

  // While none can be made, the section is there only for one who has a token.
  const kept = usePresence('tokens.kept', list.data && list.data.tokens.length > 0, useOrgPlace(), list.error)
  // With third-party apps off as well the page would be empty: it says why instead (only its address leads to it).
  const appsOn = isOn(useFeature('thirdParty.access'))
  if (off && !isOn(kept) && appsOn) return null

  return (
    <div className={`grid w-full min-w-0 grid-cols-1 ${SECTION_STACK}`}>
      <SettingsSection
        title={tk.yours}
        help={
          <div className="grid gap-2">
            {!off && <p>{tk.help}</p>}
            <p>{tk.listedHelp}</p>
          </div>
        }
        description={off ? tk.off : undefined}
      >
        <div className="flex w-full min-w-0 flex-col gap-3">
          <Reveal open={!!fresh}>{fresh && <FreshToken created={fresh} onDone={() => setFresh(null)} />}</Reveal>
          <Reveal open={!off && making}>
            {!off && making && (
              <MakeForm
                onCancel={() => setMaking(false)}
                onMade={(c) => {
                  setMaking(false)
                  setFresh(c)
                  void qc.invalidateQueries({ queryKey: keys.tokens })
                }}
              />
            )}
          </Reveal>
          {/* One closes as the other opens. */}
          <Reveal open={!off && !making && !fresh}>
            {!off && !making && !fresh && (
              <div>
                <Button type="button" variant="outline" onClick={() => setMaking(true)}>
                  <Plus aria-hidden="true" />
                  {tk.create}
                </Button>
              </div>
            )}
          </Reveal>
        </div>
        {list.isPending ? (
          <BoxRowsSkeleton />
        ) : list.isError ? (
          <ErrorState
            error={list.error}
            message={t.fmt.labeled(tk.loadFailed, list.error.message)}
            onRetry={() => void list.refetch()}
          />
        ) : (
          <>
            {list.data.tokens.length === 0 && <p className="pb-fade text-sm text-muted-foreground">{tk.none}</p>}
            <Rows className="grid w-full min-w-0 auto-rows-fr grid-cols-[minmax(0,1fr)] rounded-lg border empty:hidden">
              {list.data.tokens.map((token) => (
                <TokenItem
                  key={token.id}
                  token={token}
                  action={
                    token.state === 'active' ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={tk.revokeLabel(token.name)}
                        onClick={() => setRevoking(token)}
                      >
                        <Ban aria-hidden="true" />
                        {tk.revoke}
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            </Rows>
          </>
        )}
      </SettingsSection>
      <AlertDialog open={revoking !== null} onOpenChange={(open) => !open && setRevoking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tk.revokeTitle}</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {revoking ? tk.revokeHelp(revoking.name) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tk.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" busy={busy && tk.revokeConfirm} onClick={() => void revoke()}>
              {tk.revokeConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function MakeForm({ onCancel, onMade }: { onCancel: () => void; onMade: (c: CreatedToken) => void }) {
  const spaces = useSpaces()
  const mine = spaces.data?.spaces ?? []
  // A viewer's tokens read only: the write choice is not offered.
  const readOnly = readsOnly(useSession().data?.user)
  const [name, setName] = useState('')
  const [access, setAccess] = useState<TokenAccess>('read')
  // The personal space is ticked to start with: the most common wish, and a safe one.
  const [picked, setPicked] = useState<Set<string> | null>(null)
  // A space the person may not export is shown, and cannot be chosen.
  const open = mine.filter((s) => s.canExport !== false)
  const chosen = new Set(open.filter((s) => picked?.has(s.id) ?? s.personal).map((s) => s.id))
  const [days, setDays] = useState<number>(90)
  // What the server said of what may be made here, once it refused (tokens.access, tokens.maxDays).
  const [only, setOnly] = useState<{ read?: boolean; days?: number }>({})
  const expiry: number[] = only.days
    ? [...new Set([...EXPIRY_CHOICES.filter((n) => n > 0 && n < only.days!), only.days])]
    : [...EXPIRY_CHOICES]
  const [busy, setBusy] = useState(false)
  const spaceList = useLongList(mine, (s) => s.name)
  const [error, setError] = useState('')
  const [problems, setProblems] = useState<{ name?: string; spaces?: string }>({})
  const messageRef = useRef<HTMLParagraphElement>(null)

  const toggle = (id: string) => {
    const next = new Set(chosen)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setError('')
    const p: typeof problems = {}
    if (name.trim() === '') p.name = tk.nameRequired
    if (chosen.size === 0) p.spaces = tk.spaceRequired
    setProblems(p)
    if (Object.keys(p).length) return
    setBusy(true)
    try {
      // In the order of the list, not of the ticking.
      onMade(
        await api.createToken({
          name: name.trim(),
          access,
          spaces: [...chosen],
          expiresInDays: days,
        }),
      )
      return
    } catch (err) {
      let said = err instanceof ApiError ? (err.code === 'token_limit' ? tk.limit : err.message) : tk.createFailed
      const refusal = err instanceof ApiError ? (err.body as { max?: string; maxDays?: number } | undefined) : undefined
      if (refusal?.max === 'read') {
        said = ttp.mine.readOnlyTokens
        setAccess('read')
        setOnly((o) => ({ ...o, read: true }))
      } else if (refusal?.maxDays) {
        said = ttp.mine.tokenDays(refusal.maxDays)
        setDays(refusal.maxDays)
        setOnly((o) => ({ ...o, days: refusal.maxDays }))
      }
      if (err instanceof ApiError && err.code === 'export_forbidden') {
        // The rule changed since the list was read: name the space, and read the list again.
        const id = (err.body as { space?: string } | undefined)?.space
        const refused = mine.find((s) => s.id === id)
        if (refused) said = tk.notExportable(refused.name)
        void spaces.refetch()
      }
      setError(said)
      setTimeout(() => messageRef.current?.focus(), 0)
    }
    setBusy(false)
  }

  return (
    <form
      className={`flex w-full min-w-0 flex-col gap-4 rounded-lg border p-3 @xl:p-4 ${CARD_EDGE}`}
      onSubmit={(e) => void submit(e)}
      noValidate
      aria-label={tk.createTitle}
    >
      <Field
        label={tk.name}
        error={problems.name}
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={80}
        placeholder={tk.namePlaceholder}
        autoComplete="off"
        required
      />
      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor="token-access">{tk.access}</Label>
        <NativeSelect
          id="token-access"
          value={access}
          onChange={(e) => setAccess(e.target.value as TokenAccess)}
          aria-describedby="token-access-help"
        >
          <option value="read">{tk.accessNames.read}</option>
          {!readOnly && !only.read && <option value="write">{tk.accessNames.write}</option>}
        </NativeSelect>
        <p id="token-access-help" className="text-xs text-muted-foreground">
          {readOnly ? tk.readOnlyAccount : tk.accessHelp}
        </p>
      </div>
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{tk.spaces}</legend>
        {mine.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tk.noSpaces}</p>
        ) : (
          <>
            {spaceList.search && (
              <ListSearch value={spaceList.query} onChange={spaceList.setQuery} label={t.spaces.searchSpaces} />
            )}
            <ScrollDown both className="max-h-60 min-w-0">
              <Rows className="grid min-w-0 gap-1.5">
                {spaceList.shown.map((s) => (
                  <li key={s.id} className="min-w-0">
                    <label className={`${CHECK_LABEL} min-w-0 gap-x-2 text-sm`}>
                      <Checkbox
                        className={CHECK_LINE}
                        checked={chosen.has(s.id)}
                        disabled={s.canExport === false}
                        onChange={() => toggle(s.id)}
                      />
                      <span className="min-w-0 break-words">
                        {s.name}
                        {s.canExport === false && (
                          <span className="block text-xs text-muted-foreground">{tk.noExport}</span>
                        )}
                      </span>
                    </label>
                  </li>
                ))}
              </Rows>
            </ScrollDown>
            <ListEnd none={spaceList.none} next={0} onMore={spaceList.showMore} />
          </>
        )}
        {mine.length > 0 && open.length === 0 && <p className="text-sm text-muted-foreground">{tk.noneExport}</p>}
        <Reveal open={!!problems.spaces}>
          <p className="text-xs text-destructive" role="alert">
            {problems.spaces}
          </p>
        </Reveal>
      </fieldset>
      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor="token-days">{tk.expires}</Label>
        <NativeSelect
          id="token-days"
          value={String(days)}
          onChange={(e) => setDays(Number(e.target.value))}
          aria-describedby={days === 0 ? 'token-days-help' : undefined}
        >
          {expiry.map((n) => (
            <option key={n} value={n}>
              {n === 0 ? tk.never : tk.days(n)}
            </option>
          ))}
        </NativeSelect>
        {days === 0 && (
          <p id="token-days-help" className="text-xs text-muted-foreground">
            {tk.neverHelp}
          </p>
        )}
      </div>
      <Reveal open={!!error}>
        <FormMessage focusRef={messageRef}>{error}</FormMessage>
      </Reveal>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" busy={busy && tk.creating}>
          <Plus aria-hidden="true" />
          {tk.submit}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {tk.cancel}
        </Button>
      </div>
    </form>
  )
}

// The secret, once. It is in the response of the request that made the token
// and nowhere else; closing this drops it.
function FreshToken({ created, onDone }: { created: CreatedToken; onDone: () => void }) {
  usePrivate()
  const input = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)

  const copy = async () => {
    setFailed(false)
    try {
      await navigator.clipboard.writeText(created.secret)
      setCopied(true)
    } catch {
      input.current?.select()
      setFailed(true)
    }
  }

  return (
    <div
      className={`grid w-full min-w-0 gap-2 rounded-lg border border-brand/40 bg-brand/5 p-3 ${CARD_EDGE}`}
      role="group"
      aria-labelledby="fresh-token-title"
    >
      <h3 id="fresh-token-title" className="text-sm font-medium break-words">
        {tk.secretTitle}
      </h3>
      <p className="text-xs break-words text-muted-foreground">{tk.secretHelp}</p>
      <div className="flex min-w-0 flex-wrap gap-2">
        <Input
          ref={input}
          className="w-full min-w-0 flex-1 basis-56 font-mono text-xs"
          readOnly
          value={created.secret}
          data-secret=""
          aria-label={created.token.name}
          onFocus={(e) => e.currentTarget.select()}
        />
        <CopyButton copied={copied} words={tk} onClick={() => void copy()} />
        <Button type="button" variant="ghost" onClick={onDone}>
          {tk.done}
        </Button>
      </div>
      <span role="status" className="text-xs text-destructive">
        {failed ? tk.copyFailed(shortcutText('Mod-c')) : ''}
      </span>
    </div>
  )
}
