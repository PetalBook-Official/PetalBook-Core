import { useOwnToast } from '@/lib/ownToast'
import { useQuestion, type Question } from '@/components/ui/question'
import { failureText } from '@/lib/failure'
import { ttp } from '@/i18n/thirdParty'
import { t } from '@/i18n'

// The actions of a list that end something: each is asked about first, with a button that names it. `question` is drawn
// inside the dialog that asks, when there is one. `changed` reads the lists again, however it went.
export function useActs(changed: () => unknown) {
  const { ask, question } = useQuestion()
  const own = useOwnToast()
  const act = async (q: Question, run: () => Promise<unknown>, done: string | ((answer: unknown) => string)) => {
    if (!(await ask({ keep: ttp.cancel, ...q }))) return
    try {
      const answer = await run()
      own.success(typeof done === 'string' ? done : done(answer))
    } catch (e) {
      own.error(t.fmt.labeled(ttp.failed, failureText(e)))
    }
    await changed()
  }
  return { act, question }
}
