import { useId, useState } from 'react'
import { CircleAlert, CircleCheck } from 'lucide-react'
import { useTestIpPlaces } from '@/api/admin'
import type { IpPlacesTest } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { apiErrorText } from '@/i18n/apiErrors'
import { tip } from '@/i18n/ipPlaces'
import { useSettingsDraft } from '../settings/draft'
import { Answer } from './Answer'
import type { Control } from './control'
import { problemOf, testInput } from './model'
import { placeOfMessage, refusalOf } from './refusal'

const tp = tip.panel

// "Test": asks the online source once, with what is on the page. The result goes when what was asked with changes.
export function SourceTest({ c }: { c: Control }) {
  const id = useId()
  const test = useTestIpPlaces()
  const store = useSettingsDraft()?.store
  const input = testInput(c.v, c.state)
  const now = JSON.stringify(input)
  const [asked, setAsked] = useState('')
  const [notice, setNotice] = useState('')
  if (asked && asked !== now) {
    setAsked('')
    setNotice('')
  }
  const result = asked === now ? test.data : undefined

  const run = () => {
    store?.clear((x) => x.startsWith('ipPlaces:'))
    setNotice('')
    const problem = problemOf(c.v, c.state, 'test')
    if (problem) return store?.setMessage(placeOfMessage(problem.field), { tone: 'error', text: problem.text })
    setAsked(now)
    test.mutate(input, {
      onError: (e) => {
        const r = refusalOf(e)
        const at = r.field ? placeOfMessage(r.field) : ''
        if (at && !at.endsWith(':other')) store?.setMessage(at, { tone: 'error', text: r.text })
        else setNotice(r.text)
      },
    })
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-2" data-slot="source-test">
      <div>
        <Button
          type="button"
          variant="outline"
          className="touch-hit-y"
          aria-describedby={`${id}-help`}
          busy={test.isPending && tp.test}
          disabled={c.disabled}
          onClick={run}
        >
          {tp.test}
        </Button>
        <p id={`${id}-help`} className="mt-1 text-xs break-words text-muted-foreground">
          {tp.testHelp}
        </p>
      </div>
      <FormNotice>{notice}</FormNotice>
      <Reveal open={!!result}>{result && <Result r={result} />}</Reveal>
    </div>
  )
}

function Result({ r }: { r: IpPlacesTest }) {
  const why = r.error === 'ip_details_empty' ? tp.testEmpty : r.error && apiErrorText(r.error, {})
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2" data-slot="test-result" data-ok={r.ok}>
      {r.ok ? (
        <p className="flex items-center gap-1.5 text-sm font-medium" role="status">
          <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
          {tp.testOk}
        </p>
      ) : (
        <div className="flex items-start gap-1.5 text-sm text-destructive" role="alert">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 break-words">
            <p className="font-medium">{r.status === null ? tp.testFailed : tp.testFailedStatus(r.status)}</p>
            {why && <p>{why}</p>}
          </div>
        </div>
      )}
      {r.details && <Answer d={r.details} />}
      {r.answer && r.answer.length > 0 && <Whole values={r.answer} />}
    </div>
  )
}

function Whole({ values }: { values: NonNullable<IpPlacesTest['answer']> }) {
  const id = useId()
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1">
      <p id={id} className="text-xs font-medium">
        {tp.wholeAnswer}
      </p>
      {/* Reached by the keyboard, so that it can be scrolled. */}
      <dl
        tabIndex={0}
        aria-labelledby={id}
        data-slot="whole-answer"
        className="grid max-h-64 min-w-0 content-start gap-2 overflow-y-auto rounded-md bg-muted/50 p-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {values.map((v) => (
          <div key={v.path} className="grid min-w-0 items-start gap-x-3 sm:grid-cols-2">
            <dt className="min-w-0 break-all text-muted-foreground">{v.path}</dt>
            <dd className="min-w-0 break-all">{v.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
