import { useState } from 'react'
import { LogOut } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { adminApi } from '@/api/admin'
import { keys } from '@/api/hooks'
import type { PersonSession, User } from '@/api/types'
import { FormMessage, FormNotice } from '@/components/auth/Field'
import { PersonCard, CardBody } from './PersonCard'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { PanelSkeleton } from '@/components/skeletons'
import { SessionList } from '@/components/sessions/SessionList'
import { sessionName, SessionRow } from '@/components/sessions/SessionRow'

export function methodText(method: string): string {
  const m = tc.person.sessions.methods
  if (method.startsWith('sso:')) return tc.person.sessions.sso(method.slice(4))
  return method === 'password' ||
    method === 'passkey' ||
    method === 'invite' ||
    method === 'registration' ||
    method === 'setup'
    ? m[method]
    : m.unknown
}

// A site administrator's look at where a person is signed in: end one device or all of them.
export function PersonSessions({ u }: { u: User }) {
  const qc = useQueryClient()
  const key = [...keys.users, 'sessions', u.id]
  const list = useQuery({ queryKey: key, queryFn: ({ signal }) => adminApi.userSessions(u.id, signal) })
  const [ending, setEnding] = useState<PersonSession | 'all' | null>(null)
  const [error, setError] = useState('')
  const end = useMutation({
    mutationFn: async (what: PersonSession | 'all') =>
      what === 'all' ? adminApi.endUserSessions(u.id) : adminApi.endUserSession(u.id, what.id),
    onSuccess: (r) => {
      toast.success(r && 'ended' in r ? tc.person.sessions.endedAll(r.ended) : tc.person.sessions.ended)
      void qc.invalidateQueries({ queryKey: key })
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : tc.person.sessions.failed),
    onSettled: () => setEnding(null),
  })
  const sessions = list.data?.sessions ?? []
  const nameOf = (s: PersonSession) => sessionName(s, tc.person.sessions.unknownDevice)
  return (
    <PersonCard
      title={tc.person.sessions.title}
      id="person-sessions"
      description={tc.person.sessions.help}
      action={
        sessions.length > 0 && (
          <Button type="button" variant="destructive" size="sm" onClick={() => setEnding('all')}>
            <LogOut aria-hidden="true" />
            {tc.person.sessions.endAll}
          </Button>
        )
      }
    >
      {list.isPending ? (
        <CardBody>
          <PanelSkeleton rows={1} />
        </CardBody>
      ) : list.isError ? (
        <CardBody>
          <FormMessage>{t.fmt.labeled(tc.person.sessions.failed, list.error.message)}</FormMessage>
        </CardBody>
      ) : (
        <>
          {sessions.length === 0 && (
            <CardBody>
              <p className="pb-fade text-sm text-muted-foreground">{tc.person.sessions.none}</p>
            </CardBody>
          )}
          <SessionList
            items={sessions}
            textOf={(s) => `${nameOf(s)} ${s.userAgent}`}
            slot="sessions"
            render={(s) => (
              <SessionRow
                key={s.id}
                id={s.id}
                name={nameOf(s)}
                title={s.userAgent}
                badges={
                  <>
                    {s.current && <Badge>{tc.person.sessions.thisDevice}</Badge>}
                    {s.held && <Badge variant="outline">{tc.person.sessions.held}</Badge>}
                  </>
                }
                detail={`${methodText(s.method)} · ${tc.person.sessions.started} ${absoluteTime(s.created)} · ${tc.person.sessions.lastUsed} ${absoluteTime(s.lastUsed)}`}
                endLabel={tc.person.sessions.end}
                endFor={tc.person.sessions.endFor(nameOf(s))}
                onEnd={() => setEnding(s)}
              />
            )}
          />
        </>
      )}
      {error && (
        <CardBody>
          <FormNotice>{error}</FormNotice>
        </CardBody>
      )}
      <AlertDialog open={ending !== null} onOpenChange={(open) => !open && setEnding(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ending === 'all' ? tc.person.sessions.endAllTitle : tc.person.sessions.end}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {ending === 'all'
                ? sessions.some((s) => s.current)
                  ? tc.person.sessions.endAllOwnHelp(sessions.length)
                  : tc.person.sessions.endAllHelp(sessions.length, u.name)
                : ending
                  ? `${tc.person.sessions.endFor(nameOf(ending))}${ending.current ? `. ${tc.person.sessions.endThisHelp}` : ''}`
                  : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.settings.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              busy={end.isPending && (ending === 'all' ? tc.person.sessions.endAll : tc.person.sessions.end)}
              onClick={() => {
                setError('')
                if (ending) end.mutate(ending)
              }}
            >
              {ending === 'all' ? tc.person.sessions.endAll : tc.person.sessions.end}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PersonCard>
  )
}
