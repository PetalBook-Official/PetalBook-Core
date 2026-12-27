import { useId } from 'react'
import type { IpSecretName } from '@/api/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Reveal, Swap } from '@/components/ui/motion'
import { tip } from '@/i18n/ipPlaces'
import { BlockError, BlockPart, Changed } from '../settings/Changed'
import { useBlockMessage } from '../settings/draft'
import { again, partId, type Control } from './control'
import type { SecretMode } from './model'

const tp = tip.panel

// A secret is written and never shown: one that is set says so, with replacing and clearing it; a new one is typed into
// a field that starts empty. One given for another address is asked for again.
export function SecretField({ c, name, label }: { c: Control; name: IpSecretName; label: string }) {
  const id = useId()
  const draft = c.v.secrets[name] ?? { typed: '', mode: 'keep' as SecretMode }
  const isSet = c.state.secrets[name]
  const asked = again(c, name)
  const clearing = draft.mode === 'clear'
  const typing = !clearing && (!isSet || asked || draft.mode === 'replace' || draft.typed !== '')
  const put = (typed: string, mode: SecretMode) => {
    const secrets = { ...c.v.secrets, [name]: { typed, mode } }
    if (typed === '' && mode === 'keep') delete secrets[name]
    c.set({ secrets })
  }
  const field = `secrets.${name}`
  // Where the save said it already, it is not said twice.
  const [refused] = useBlockMessage(partId(field))
  const told = asked && refused?.text !== tp.secretAgain
  return (
    <BlockPart id={partId(field)}>
      <Changed on={c.changed(field)}>
        <div className="grid min-w-0 gap-1.5" data-slot="secret-field" data-name={name}>
          <Swap on={typing ? 'typing' : draft.mode}>
            {typing ? (
              <div className="grid min-w-0 gap-1.5">
                <Label htmlFor={id}>{label}</Label>
                <Input
                  id={id}
                  name={name}
                  type="password"
                  className="min-h-9"
                  autoComplete="new-password"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-secret=""
                  aria-describedby={told ? `${id}-again` : undefined}
                  disabled={c.disabled}
                  value={draft.typed}
                  onChange={(e) => put(e.target.value, draft.mode)}
                />
                <Reveal open={told}>
                  {told && (
                    <p id={`${id}-again`} className="text-xs break-words" data-slot="secret-again">
                      {tp.secretAgain}
                    </p>
                  )}
                </Reveal>
                {isSet && (
                  <div>
                    <Button
                      type="button"
                      variant="outline"
                      className="touch-hit-y"
                      disabled={c.disabled}
                      aria-label={asked ? tp.clearFor(label) : tp.keepFor(label)}
                      onClick={() => put('', asked ? 'clear' : 'keep')}
                    >
                      {asked ? tp.clear : tp.keep}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{label}</span>
                <Badge variant={clearing ? 'outline' : 'secondary'}>{clearing ? tp.willClear : tp.set}</Badge>
                {clearing ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="touch-hit-y"
                    aria-label={asked ? tp.undoClearFor(label) : tp.keepFor(label)}
                    disabled={c.disabled}
                    onClick={() => put('', 'keep')}
                  >
                    {asked ? tp.undoClear : tp.keep}
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      className="touch-hit-y"
                      aria-label={tp.replaceFor(label)}
                      disabled={c.disabled}
                      onClick={() => put('', 'replace')}
                    >
                      {tp.replace}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="touch-hit-y"
                      aria-label={tp.clearFor(label)}
                      disabled={c.disabled}
                      onClick={() => put('', 'clear')}
                    >
                      {tp.clear}
                    </Button>
                  </>
                )}
              </div>
            )}
          </Swap>
        </div>
      </Changed>
      <BlockError id={partId(field)} />
    </BlockPart>
  )
}
