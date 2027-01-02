import { useEffect, useRef, useState } from 'react'
import { LogOut, MonitorSmartphone } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { keys } from '@/api/hooks'
import type { AccountSession } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { useSignOut } from '@/components/layout/useSignOut'
import { SessionList } from '@/components/sessions/SessionList'
import { sessionName } from '@/components/sessions/SessionRow'
import { PanelSkeleton } from '@/components/skeletons'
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
import { t } from '@/i18n'
import { tcl } from '@/i18n/clients'
import { absoluteTime, relativeTime } from '@/lib/time'
import { SettingsBlock, SettingsLine, SettingsSection } from './SettingsParts'

const words = tcl.devices

// Where the person is signed in (docs/api.md, "Client information"): end one device, or every one but this.
export function SignedInDevices() {
  const qc = useQueryClient()
  const signOut = useSignOut()
  // The settings may be closed while the page behind them still asks about what signing out would lose.
  const leaving = useRef<AbortController | null>(null)
  useEffect(() => () => leaving.current?.abort(), [])
  const key = [...keys.account, 'sessions']
  const list = useQuery({ queryKey: key, queryFn: ({ signal }) => api.accountSessions(signal) })
  const [ending, setEnding] = useState<AccountSession | 'others' | null>(null)
  // What the dialog last asked about, still drawn while it closes.
  const [asked, setAsked] = useState<AccountSession | 'others' | null>(null)
  if (ending && ending !== asked) setAsked(ending)
  const [error, setError] = useState('')
  const end = useMutation({
    mutationFn: async (what: AccountSession | 'others') => {
      if (what === 'others') return (await api.endOtherAccountSessions()).ended
      // This device leaves as it does by the menu's "Sign out".
      if (what.current) await signOut({ signal: (leaving.current = new AbortController()).signal })
      else await api.endAccountSession(what.id)
      return what.current ? null : 1
    },
    onSuccess: (ended, what) => {
      if (ended === null) return
      toast.success(what === 'others' ? words.endedOthers(ended) : words.ended)
      void qc.invalidateQueries({ queryKey: key })
    },
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : words.endFailed)
      // Gone already: the list is read again.
      void qc.invalidateQueries({ queryKey: key })
    },
  })
  // This device first.
  const sessions = [...(list.data?.sessions ?? [])].sort((a, b) => Number(!!b.current) - Number(!!a.current))
  const others = sessions.filter((s) => !s.current).length
  const nameOf = (s: AccountSession) => sessionName(s, words.unknown)
  return (
    <SettingsSection
      title={words.title}
      id="devices-title"
      help={words.help}
      icon={<MonitorSmartphone className="size-4" />}
    >
      {list.isPending ? (
        <PanelSkeleton rows={2} />
      ) : list.isError ? (
        <ErrorState
          error={list.error}
          message={t.fmt.labeled(words.failed, list.error.message)}
          onRetry={() => void list.refetch()}
        />
      ) : (
        <SettingsBlock>
          <SessionList
            items={sessions}
            textOf={(s) => `${nameOf(s)} ${s.userAgent}`}
            slot="devices"
            // (The list's own spacing is for a box of the administration.)
            className="min-w-0"
            render={(s) => (
              <li key={s.id} data-session={s.id}>
                <SettingsLine
                  wide="title"
                  title={nameOf(s)}
                  value={s.current ? words.current : relativeTime(s.lastUsed)}
                  panel={
                    <>
                      <p className="text-xs text-muted-foreground">
                        {words.signedIn} {absoluteTime(s.created)}
                        <br />
                        {words.lastUsed} {absoluteTime(s.lastUsed)}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        className="self-start"
                        aria-label={words.endFor(nameOf(s))}
                        onClick={() => {
                          setError('')
                          setEnding(s)
                        }}
                      >
                        <LogOut aria-hidden="true" />
                        {words.end}
                      </Button>
                    </>
                  }
                />
              </li>
            )}
          />
        </SettingsBlock>
      )}
      {others > 0 && (
        <Button
          type="button"
          variant="destructive"
          className="self-start"
          onClick={() => {
            setError('')
            setEnding('others')
          }}
        >
          <LogOut aria-hidden="true" />
          {words.endOthers}
        </Button>
      )}
      <FormNotice>{error}</FormNotice>
      <AlertDialog open={ending !== null} onOpenChange={(open) => !open && setEnding(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {asked === 'others' ? words.endOthersTitle : asked ? words.endTitle(nameOf(asked)) : ''}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {asked === 'others' ? words.endOthersHelp(others) : asked?.current ? words.endThisHelp : words.endHelp}
              {/* The exact times, which the row gives only roughly. */}
              {asked && asked !== 'others' && (
                <span className="mt-2 block">
                  {words.signedIn} {absoluteTime(asked.created)} · {words.lastUsed} {absoluteTime(asked.lastUsed)}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.settings.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (ending) end.mutate(ending)
                setEnding(null)
              }}
            >
              {asked === 'others' ? words.endOthers : words.end}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}
