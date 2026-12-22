import { SPACE_KEYS, groupKeys } from '@/lib/roleKeys'
import { tr } from '@/i18n/roles'
import { CARD_EDGE } from '@/lib/density'

// What a built-in role includes, read only: the organization's permissions by area, each in plain words with a
// sentence on what it allows; a space's permissions as the four a space has.
export function PermissionAreas({ keys, level }: { keys: readonly string[]; level: 'tenant' | 'space' }) {
  if (level === 'space') {
    const held = SPACE_KEYS.filter((k) => keys.includes(k.key))
    return (
      <ul className="grid min-w-0 grid-cols-1 divide-y divide-border/60 rounded-lg border" data-slot="role-permissions">
        {held.map(({ key, permission }) => (
          <li key={key} className={`min-w-0 px-3 py-2 text-sm ${CARD_EDGE}`} data-key={key}>
            <span className="block font-medium">{tr.perm[permission]}</span>
            <span className="block break-words text-xs text-muted-foreground">{tr.permHelp[permission]}</span>
          </li>
        ))}
      </ul>
    )
  }
  const groups = groupKeys(keys)
  if (groups.length === 0) return <p className="text-sm text-muted-foreground">{tr.builtInNothing}</p>
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4" data-slot="role-permissions">
      {groups.map((g) => (
        <section key={g.area} className="grid min-w-0 grid-cols-1 gap-1" data-area={g.area}>
          <h4 className="text-xs font-semibold tracking-wide text-muted-foreground">{g.label}</h4>
          <ul className="grid min-w-0 grid-cols-1 divide-y divide-border/60 rounded-lg border">
            {g.keys.map((k) => (
              <li key={k.name} className={`min-w-0 px-3 py-2 text-sm ${CARD_EDGE}`} data-key={k.name}>
                <span className="block break-words font-medium">{k.label}</span>
                <span className="block break-words text-xs text-muted-foreground">{k.text}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
