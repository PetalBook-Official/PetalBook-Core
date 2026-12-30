import { knownPages } from '@/components/editor/PageHead'
import { nameOfText, type UnsentText } from '@/editor/unsentOf'
import { tk } from '@/i18n/kept'
import { copiedPage, type DeviceItem } from '@/lib/deviceCopies'
import { appClients } from '@/lib/tenantClient'
import { shownName, whyHeld } from './reasons'

// The changes of a kept space as the questions list them before anything is deleted (layout/UnsentList).

export interface ChangeLine {
  text: UnsentText
  // Of a page without a title that no list has said the words of: the device is asked, '' when it does not know either.
  look?: () => Promise<string>
}

/** One line for each change. (`raw` is what was done, by which it is told from another change; the name is only shown.) */
export function changeLines(space: string, items: readonly DeviceItem[]): ChangeLine[] {
  const { change } = tk.signOut
  // As the lists have them, in whichever organization the space was opened.
  const ids = items.flatMap((x) => (x.page ? [x.page] : []))
  const known = ids.length ? appClients().map((qc) => knownPages(qc, space, ids)) : []
  return items.map((x) => {
    // (`draft`, and what a later engine may say, is a change.)
    const say = Object.hasOwn(change, x.kind) ? change[x.kind as keyof typeof change] : change.changed
    const page = x.page ? known.map((k) => k.get(x.page!)).find((k) => k?.title !== undefined) : undefined
    const shown = shownName(x.page, x.path, page)
    const text = changeLine(space, x.page ?? `/${x.path ?? ''}`, say(shown.text), {
      raw: `${x.kind} ${x.path ?? ''}`,
      goes: whyHeld(x) ? 'stays' : 'send',
      item: { page: x.page, path: x.path, kind: x.kind },
    })
    const id = x.page
    if (!id || !shown.untitled || page || x.kind === 'deleted') return { text }
    const look = async () => {
      const p = await copiedPage(space, id)
      const as = p?.draft ?? p
      const words = as ? nameOfText(as.meta.title, as.body) : ''
      return words && say(words)
    }
    return { text, look }
  })
}

const changeLine = (
  space: string,
  id: string,
  name: string,
  o: Pick<UnsentText, 'raw' | 'goes' | 'item'>,
): UnsentText => ({
  kind: 'device',
  id: `device:${space}/${id}`,
  ref: '',
  space,
  name,
  ...o,
})
/** What of a space the list of its changes does not name. (`name`: the space's, where the question is not about it alone.) */
export const unnamedLine = (space: string, name?: string): UnsentText =>
  changeLine(space, '', name === undefined ? tk.signOut.otherChanges : tk.signOut.otherChangesIn(name), {
    raw: '',
    goes: 'send',
  })

// So many at a time are asked of the device.
const AT_ONCE = 8
/** Looks up the names that are missing, a few at a time, for as long as `on` says so. One that was found is not asked for
 *  again, and its line has it. */
export async function lookUpNames(
  lines: readonly ChangeLine[],
  on: () => boolean,
  named: (names: Map<string, string>) => void,
): Promise<void> {
  const missing = lines.filter((x) => x.look)
  for (let i = 0; i < missing.length && on(); i += AT_ONCE) {
    const some = missing.slice(i, i + AT_ONCE)
    const names = await Promise.all(some.map(async (x) => [x.text.id, await x.look!()] as const))
    names.forEach(([, name], n) => {
      if (name) Object.assign(some[n], { text: { ...some[n].text, name }, look: undefined })
    })
    if (on()) named(new Map(names.filter(([, name]) => name)))
  }
}
