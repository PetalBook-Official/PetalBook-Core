import type { MissingPart, StorageDueReason } from '../api/types.ts'

export type OwnRepoMessages = {
  // The rule of the site, in the administration.
  rules: {
    notes: string
    assets: string
    assetsHelp: string
    separate: string
    separateOn: string
    separateOff: string
    assetsGrace: string
    assetsDays: string
    assetsCounts: (counts: string) => string
    assetsDaysHelp: string
    preview: string
    noChange: string
    stay: (n: number) => string
    ownAlready: (n: number) => string
    due: (n: number, people: number, organizations: number) => string
    released: (n: number) => string
    lastDay: (day: string) => string
    notesLabel: string
    assetsLabel: string
    assetsDue: (n: number, people: number, organizations: number) => string
    inHistory: string
    refused: {
      noPlatform: string
      noOwnPlace: string
      bucketLocked: string
      spaceLocked: string
      noBucket: string
    }
    affectedAssets: (inGrace: number, overdue: number) => string
  }
  // Who is not done.
  pending: {
    title: string
    none: string
    people: string
    organizations: string
    filter: string
    all: string
    notes: string
    assets: string
    search: string
    searchOrganizations: string
    lacks: (parts: MissingPart[]) => string
    spaces: (n: number) => string
    reason: Record<Exclude<StorageDueReason, ''>, string>
    done: (n: number, total: number) => string
    loadFailed: string
    more: string
    actions: (name: string) => string
    prolong: string
    prolongConfirm: string
    prolongTitle: (name: string) => string
    day: string
    prolongHelp: string
    prolongFailed: string
    prolonged: (spaces: number) => string
    unchanged: string
    present: (day: string) => string
    tooEarly: string
    cancel: string
  }
  // Moving one's own spaces.
  move: {
    home: {
      title: (n: number, assetsOnly: boolean) => string
      left: (days: number, day: string, assetsOnly: boolean) => string
      overdue: (assetsOnly: boolean) => string
      start: string
      moving: string
      done: (done: number, total: number) => string
      failed: (n: number) => string
      view: string
      later: string
      dismiss: string
    }
    title: (assetsOnly: boolean) => string
    movingTitle: string
    account: string
    connectHelp: (platform: string) => string
    connect: (platform: string) => string
    noOwner: string
    accountsFailed: string
    onlyNotes: string
    onlyAssets: string
    cancel: string
    syncSettings: string
    search: string
    all: string
    chosen: (n: number, total: number) => string
    repoName: (space: string) => string
    andAssets: string
    oneWay: string
    later: string
    start: (n: number, assetsOnly: boolean) => string
    startFailed: string
    loadFailed: string
    none: string
    noMatch: string
    more: string
    count: (done: number, total: number) => string
    seconds: (s: number) => string
    limited: (when: string, platform: string) => string
    canClose: string
    keepRepos: (platform: string) => string
    close: string
    waiting: string
    done: string
    canceled: string
    steps: { create: string; upload: string; attachments: string; switch: string }
    bytes: (done: string, total: string) => string
    failed: string
    retry: string
    rename: string
    newName: string
    authorize: string
    skipped: (n: number) => string
    codes: Record<string, string>
    fileSize: (path: string, size: string) => string
  }
  // The attachment repository of a space.
  assets: {
    address: string
    token: string
    way: string
    byAccount: string
    byAddress: string
    platform: string
    repository: string
    onlyOn: (platform: string) => string
    noPlatform: string
    needAccount: (platform: string) => string
    openAccounts: string
    wrongRepository: (platform: string) => string
    sameRepository: string
    atTarget: string
    another: string
    anotherHelp: string
    change: string
    changing: string
    changed: string
    changingTitle: string
    stopped: string
    notEmpty: string
    beingMoved: string
    notEnded: string
    switched: string
    changeFailed: string
    cancel: string
    againTitle: string
    againBody: (count: number | null, size: string) => string
    againKeeps: string
    againNoneTitle: string
    againNone: string
    againReplaced: (count: number | null, size: string) => string
    saved: string
    again: string
    missing: (n: number, more: boolean) => string
    missingHelp: string
    unknownSize: string
    more: string
    takeOff: string
    takeOffTitle: string
    takeOffBody: string
    takeOffConfirm: string
    takenOff: (removed: number, kept: number) => string
    connect: string
    takeOffFailed: string
  }
}
