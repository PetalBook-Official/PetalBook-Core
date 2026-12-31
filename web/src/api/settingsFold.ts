// The server's policy is the layered settings (GET /api/admin/settings, PUT /api/admin/settings/{key}); the pages that
// were once made of their own endpoints (security, storage, the daily text, machine access, tenancy) read and write
// those keys. This module is the one place that knows which key is which: it puts the settings and what is derived
// into the shape a page shows, and turns what a page changes into the writes, one key each.

import type {
  AdminDaily,
  AdminDailyBody,
  AdminStorage,
  AdminStorageBody,
  CaptchaContext,
  CaptchaContextSettings,
  DailyDefault,
  OwnLevel,
  PutAdminStorage,
  PutStorageRules,
  Role,
  SecurityBody,
  SecuritySettings,
  SiteSetting,
  StorageAdvancedDoc,
} from './types'

export const K = {
  tokens: 'features.tokens',
  assetsOwnExempt: 'storage.assets.ownStorageExempt',
  mcp: 'features.mcp',
  tenancy: 'features.tenancy',
  passkeys: 'features.passkeys',
  mode: 'signin.mode',
  ssoOnly: 'signin.ssoOnly',
  passkeyRoles: 'signin.passkeyRoles',
  lockoutEnabled: 'signin.lockout.enabled',
  lockoutMinutes: 'signin.lockout.minutes',
  lockoutScope: 'signin.lockout.scope',
  perMinute: 'signin.perMinute',
  maxFailures: 'signin.maxFailures',
  maxAddressFailures: 'signin.maxAddressFailures',
  windowMinutes: 'signin.windowMinutes',
  idleDays: 'sessions.idleDays',
  maxDays: 'sessions.maxDays',
  captchaProvider: 'captcha.provider',
  captchaContexts: 'captcha.contexts',
  remotesRequire: 'storage.remotes.require',
  remotesScope: 'storage.remotes.scope',
  remotesGraceDays: 'storage.remotes.graceDays',
  assetsSeparate: 'storage.assets.separate',
  assetsScope: 'storage.assets.scope',
  assetsGraceDays: 'storage.assets.graceDays',
  localMaxBytes: 'storage.localSpaces.maxBytes',
  hosts: 'storage.hosts',
  siteBudget: 'storage.siteBudget',
  storageAdvanced: 'storage.advanced',
  dailyDefault: 'daily.default',
  dailyLanguages: 'daily.languages',
  dailyOwn: 'daily.own',
  dailyApi: 'daily.api',
} as const

// One write: the key and its new value.
export interface SettingStep {
  key: string
  value: unknown
}

export function lookup(list: readonly SiteSetting[]) {
  const by = new Map(list.map((s) => [s.key, s]))
  return {
    value: (key: string): unknown => by.get(key)?.site.value,
    flag: (key: string): boolean => by.get(key)?.site.fromFlag === true,
  }
}
type Lookup = ReturnType<typeof lookup>

const asNumber = (v: unknown, or: number): number => (typeof v === 'number' ? v : or)
const asNullable = (v: unknown): number | null => (typeof v === 'number' ? v : null)

// --- machine access and tenancy ---

export const machineOf = (list: readonly SiteSetting[]) => {
  const l = lookup(list)
  return { tokens: l.value(K.tokens) !== false, mcp: l.value(K.mcp) !== false }
}

// --- the security page ---

const CONTEXTS: readonly CaptchaContext[] = ['login', 'invite', 'setup', 'forgot', 'register']
const ONE: CaptchaContextSettings = { on: false, when: 'after_failures', failures: 3 }

export function securityOf(list: readonly SiteSetting[], b: SecurityBody): SecuritySettings {
  const l: Lookup = lookup(list)
  const doc = (l.value(K.captchaContexts) ?? {}) as Partial<Record<CaptchaContext, Partial<CaptchaContextSettings>>>
  const contexts = Object.fromEntries(CONTEXTS.map((c) => [c, { ...ONE, ...doc[c] }])) as Record<
    CaptchaContext,
    CaptchaContextSettings
  >
  return {
    login: {
      mode: l.value(K.mode) as SecuritySettings['login']['mode'],
      effectiveMode: b.login.effectiveMode,
      ssoOnly: l.value(K.ssoOnly) === true,
      ssoOnlyInEffect: b.login.ssoOnlyInEffect,
      ssoAvailable: b.login.ssoAvailable,
    },
    passkeys: {
      enabled: l.value(K.passkeys) !== false,
      available: b.passkeys.available,
      requireRoles: (Array.isArray(l.value(K.passkeyRoles)) ? l.value(K.passkeyRoles) : []) as Role[],
      required: b.passkeys.required,
      requiredWithout: b.passkeys.requiredWithout,
    },
    captcha: {
      provider: l.value(K.captchaProvider) as SecuritySettings['captcha']['provider'],
      siteKey: b.captcha.siteKey,
      hasSecret: b.captcha.hasSecret,
      contexts,
    },
    lockout: {
      enabled: l.value(K.lockoutEnabled) === true,
      minutes: asNumber(l.value(K.lockoutMinutes), 15),
      scope: l.value(K.lockoutScope) as SecuritySettings['lockout']['scope'],
    },
    limits: {
      perMinute: asNumber(l.value(K.perMinute), 60),
      maxFailures: asNumber(l.value(K.maxFailures), 10),
      maxAddressFailures: asNumber(l.value(K.maxAddressFailures), 50),
      windowMinutes: asNumber(l.value(K.windowMinutes), 15),
      sessionIdleDays: asNumber(l.value(K.idleDays), 30),
      sessionMaxDays: asNumber(l.value(K.maxDays), 90),
    },
    passwordAdmins: b.passwordAdmins,
    notices: b.notices,
  }
}

// --- the storage page ---

export function storageOf(list: readonly SiteSetting[], b: AdminStorageBody): AdminStorage {
  const l = lookup(list)
  const require = l.value(K.remotesRequire)
  return {
    remotes: {
      require: typeof require === 'string' && require !== '' ? require : 'any',
      scope: (l.value(K.remotesScope) as OwnLevel | undefined) ?? 'suggest',
      graceDays: asNumber(l.value(K.remotesGraceDays), 30),
      from: b.remotes.from,
      since: b.remotes.since,
    },
    assets: {
      separate: l.value(K.assetsSeparate) === true,
      scope: (l.value(K.assetsScope) as OwnLevel | undefined) ?? 'suggest',
      graceDays: asNumber(l.value(K.assetsGraceDays), 30),
      from: b.remotes.assetsFrom,
      since: b.remotes.assetsSince,
    },
    hosts: {
      allowed: Array.isArray(l.value(K.hosts)) ? (l.value(K.hosts) as string[]) : [],
      ...(l.flag(K.hosts) ? { fromFlag: true } : {}),
    },
    localSpaces: { maxBytes: asNullable(l.value(K.localMaxBytes)) },
    git: b.git,
    affected: b.affected,
  }
}

// Whether this level asks spaces for repositories of their own.
export const asksForRepositories = (level: OwnLevel | undefined) => level === 'new' || level === 'all'

// One write of the storage rules, which the server takes whole.
export type StorageStep = SettingStep | { rules: PutStorageRules }

// The writes a change of the storage policy makes: the rules of both levels in one, so that no state on the way is
// refused or gives anybody a last day; the other settings one each.
export function storageWrites(p: PutAdminStorage): StorageStep[] {
  const out: StorageStep[] = []
  const rules: PutStorageRules = {}
  if (p.remotes && Object.keys(p.remotes).length) rules.remotes = p.remotes
  if (p.assets && Object.keys(p.assets).length) rules.assets = p.assets
  if (rules.remotes || rules.assets) out.push({ rules })
  if (p.hosts && 'allowed' in p.hosts) out.push({ key: K.hosts, value: p.hosts.allowed })
  if (p.localSpaces && 'maxBytes' in p.localSpaces) out.push({ key: K.localMaxBytes, value: p.localSpaces.maxBytes })
  return out
}

// --- the storage budget (docs/api.md, "Settings: storage.siteBudget, storage.advanced") ---

// The budget in bytes (null: 80% of the disk) and the advanced document as stored.
export function pressureSettingsOf(list: readonly SiteSetting[]): {
  siteBudget: number | null
  advanced: StorageAdvancedDoc
} {
  const l = lookup(list)
  const adv = l.value(K.storageAdvanced)
  return {
    siteBudget: asNullable(l.value(K.siteBudget)),
    advanced: adv && typeof adv === 'object' && !Array.isArray(adv) ? (adv as StorageAdvancedDoc) : {},
  }
}

// The writes of a change: the budget is a number or null; the advanced document goes as ONE value holding only the
// fields that change (the contract: fields left out keep their values, null restores a field's default). That reading
// of a PUT of an object is the one place to change if the server reads it otherwise.
export function pressureWrites(p: { siteBudget?: number | null; advanced?: StorageAdvancedDoc }): SettingStep[] {
  const out: SettingStep[] = []
  if ('siteBudget' in p) out.push({ key: K.siteBudget, value: p.siteBudget ?? null })
  if (p.advanced && Object.keys(p.advanced).length > 0) out.push({ key: K.storageAdvanced, value: p.advanced })
  return out
}

// --- the daily text's page ---

export function dailyOf(list: readonly SiteSetting[], b: AdminDailyBody): AdminDaily {
  const l = lookup(list)
  const languages = l.value(K.dailyLanguages)
  return {
    ...b,
    default: (l.value(K.dailyDefault) ?? null) as DailyDefault,
    languages: Array.isArray(languages) ? (languages as string[]) : [],
    allow: { own: l.value(K.dailyOwn) !== false, api: l.value(K.dailyApi) !== false },
  }
}

export function dailyWrites(p: {
  default?: DailyDefault
  languages?: string[]
  allow?: { own?: boolean; api?: boolean }
}): SettingStep[] {
  const out: SettingStep[] = []
  if ('default' in p) out.push({ key: K.dailyDefault, value: p.default ?? null })
  if ('languages' in p) out.push({ key: K.dailyLanguages, value: p.languages })
  if (p.allow && 'own' in p.allow) out.push({ key: K.dailyOwn, value: p.allow.own })
  if (p.allow && 'api' in p.allow) out.push({ key: K.dailyApi, value: p.allow.api })
  return out
}
