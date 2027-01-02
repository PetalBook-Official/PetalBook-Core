// The order in which one Save writes sign-in settings, so that no state on the way is one the server refuses or one
// that keeps people out: a switch that makes signing in harder goes after what makes it possible, and before it is gone.

export interface SigninStep {
  // The value typed, or undefined where the setting is not changed.
  typed: (key: string) => unknown
  stored: (key: string) => unknown
}

// The key whose change has to be written before this one's, if that one is changed too.
export function afterOf(key: string, { typed, stored }: SigninStep): string | undefined {
  switch (key) {
    // Single sign-on only is turned off before the mode changes, and on after it.
    case 'signin.mode':
      return typed('signin.ssoOnly') === false ? 'signin.ssoOnly' : undefined
    case 'signin.ssoOnly':
      return typed(key) === true ? 'signin.mode' : undefined
    // Requiring passkeys is lifted before they are switched off, and asked for once they are on.
    case 'features.passkeys':
      return typed(key) === false ? 'signin.passkeyRoles' : undefined
    case 'signin.passkeyRoles':
      return typed('features.passkeys') === true ? 'features.passkeys' : undefined
    // The two lifetimes are checked against each other: the longer one is raised first, and lowered last.
    case 'sessions.idleDays':
    case 'sessions.maxDays': {
      const max = typed('sessions.maxDays')
      const raised = max === undefined || Number(max) >= Number(stored('sessions.maxDays'))
      if (key === 'sessions.idleDays') return raised ? 'sessions.maxDays' : undefined
      return raised ? undefined : 'sessions.idleDays'
    }
    default:
      return undefined
  }
}
