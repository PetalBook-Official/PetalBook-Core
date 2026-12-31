import { useIpPlaces, useSaveIpPlaces } from '@/api/admin'
import type { IpPlacesState, IpSecretName } from '@/api/types'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SECTION_STACK } from '@/lib/density'
import { t } from '@/i18n'
import { tip } from '@/i18n/ipPlaces'
import { BlockError, BlockPart } from './settings/Changed'
import { SettingsDraft, useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'
import { DatabaseSource } from './ipPlaces/DatabaseSource'
import { OnlineSource } from './ipPlaces/OnlineSource'
import { partId, type Control } from './ipPlaces/control'
import { changedFields, initialValues, problemOf, saveInput, type Values } from './ipPlaces/model'
import { placeOfMessage, refusalOf } from './ipPlaces/refusal'

const tp = tip.panel

// The places of addresses (docs/api.md, "Places of addresses"), a tab of the audit log for the site: the database, and
// the details online. Saved with the page's bar, in one request; "Update now" and "Test" are actions of their own.
export function IpPlacesPanel() {
  const state = useIpPlaces()
  if (state.isPending) return <SectionSkeleton />
  if (state.isError)
    return (
      <ErrorState
        error={state.error}
        message={t.fmt.labeled(tp.loadFailed, state.error.message)}
        onRetry={() => void state.refetch()}
      />
    )
  return (
    <SettingsDraft className={`grid w-full max-w-3xl min-w-0 grid-cols-1 ${SECTION_STACK}`} slot="ip-places">
      <Form state={state.data} />
    </SettingsDraft>
  )
}

function Form({ state }: { state: IpPlacesState }) {
  const save = useSaveIpPlaces()
  const store = useSettingsDraft()?.store
  const form = useFormValues<Values>(initialValues(state.settings))
  const v = form.values
  const input = saveInput(v, state)
  const parts = changedFields(input, state.settings)

  const { saving } = useDraftBlock(
    parts.map(partId),
    () => {
      const problem = problemOf(v, state, 'save')
      return async () => {
        store?.clear((x) => x.startsWith('ipPlaces:'))
        const refuse = (field: string, text: string) => {
          store?.setMessage(placeOfMessage(field), { tone: 'error', text })
          return false
        }
        if (problem) return refuse(problem.field, problem.text)
        try {
          await save.mutateAsync(input)
        } catch (e) {
          const r = refusalOf(e)
          return refuse(r.field, r.field ? r.text : t.fmt.labeled(tp.saveFailed, r.text))
        }
        form.drop(taken(v))
        // What was typed for a source that is not chosen stays in the draft; what was sent is the server's now.
        const secrets = { ...v.secrets }
        for (const name of Object.keys(input.secrets) as IpSecretName[]) delete secrets[name]
        form.set({ secrets })
        return true
      }
    },
    form.reset,
  )

  const c: Control = {
    v,
    state,
    set: form.set,
    disabled: saving,
    changed: (field) => parts.includes(field),
  }
  return (
    <>
      <DatabaseSource c={c} />
      <OnlineSource c={c} />
      {/* A refusal that names no field on the page. */}
      <BlockPart id={partId('other')}>
        <BlockError id={partId('other')} />
      </BlockPart>
    </>
  )
}

// The fields of the draft that a save sent.
function taken(v: Values): (keyof Values)[] {
  const out: (keyof Values)[] = ['source', 'automatic', 'mail', 'on', 'provider', 'account']
  if (v.source === 'url') out.push('dbAddress', 'dbHeader', 'dbSent', 'dbCredit')
  if (v.source === 'own') out.push('dbCredit')
  if (v.provider === 'custom') out.push('address', 'header', 'sent', 'credit', 'fields')
  return out
}
