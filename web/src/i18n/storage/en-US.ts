export const storageEn = {
  // The administration's page for the site's storage policy.
  admin: {
    section: 'Storage',
    title: 'Storage',
    intro: 'Content that is not on a remote is never deleted.',
    loadFailed: 'Could not load the storage settings',
    where: 'Where content is stored',
    unset: 'Not filled in',
    save: 'Save the storage rules',
    saveFailed: 'Could not save',
    git: (version: string, partial: boolean) =>
      `Git ${version}. ${partial ? 'It supports partial clones.' : 'It is older than 2.44 and does not support partial clones; idle spaces can still be evicted.'}`,
    remotes: {
      title: 'Where notes and attachments are stored',
      help: 'A rule the site enforces wins, then the organization’s; otherwise the user chooses.',
      require: 'Platform',
      requireOptions: {
        any: 'Any allowed host',
        provider: (name: string) => `${name} only`,
      },
      requireHelp:
        'Which repositories count. Under one platform only, a space must sync to it through a connection, and the platform has to be set up under Connections below.',
      scope: 'Requirement',
      scopeOptions: {
        off: 'Unified storage',
        suggest: 'Recommend your own repository',
        new: 'New spaces use their own repository',
        all: 'All spaces use their own repository',
      },
      scopeHelp: {
        off: 'The server stores every space. A repository can still be connected by anyone who wants one.',
        suggest: 'Connecting a repository of one’s own is offered first, and can be skipped.',
        new: 'Spaces made from now on need their own repository. Existing spaces stay as they are.',
        all: 'Existing spaces also need their own repository, within the grace period.',
      },
      graceDays: 'Grace period (days)',
      graceHelp:
        'How long a space that is asked has to connect a repository. After it the space is read only; nothing is deleted.',
      since: (when: string) => `The requirement took its present form on ${when}.`,
      grace: 'Grace period',
      days: (n: string) => (n === '1' ? '1 day' : `${n} days`),
      unit: 'days',
      requireAny: 'Any',
      existing: 'Existing spaces',
      inGraceShort: (n: number) => `${n} in grace period`,
      overdueShort: (n: number) => `${n} overdue`,
      exemptShort: (n: number) => `${n} exempt`,
      and: ', ',
      affected: (inGrace: number, overdue: number, exempt: number) =>
        `${inGrace} in their grace period, ${overdue} past their deadline, ${exempt} exempt.`,
      overdueWarning: (n: number) => `${n} space(s) would be read only now.`,
    },
    hosts: {
      title: 'Allowed hosts',
      help: 'The hosts a space’s remote repository may be on, one per line; * allows any.',
      label: 'Hosts',
      any: 'Any host',
      more: (host: string, n: number) => `${host} and ${n - 1} more`,
      fromFlag: 'The server was started with --remote-host, which wins. Remove the flag to set the hosts here.',
      invalid: 'Give at least one host name, without a scheme or a path.',
    },
    local: {
      title: 'Spaces without a remote',
      help: 'A space that is only on this server is the only copy of its pages, so it is never removed; it can only be limited.',
      max: 'Largest size',
      none: 'No limit',
      maxBytes: 'Largest size (MiB)',
      maxHelp:
        'An upload or import that would take such a space over this is refused. Saving text is never refused. Leave empty for no limit; at least 1 MiB.',
      invalid: 'Give a whole number of MiB, at least 1, or leave it empty.',
    },
    cache: {
      title: 'Spaces that follow a remote',
      help: 'The server keeps the current text and the index of these spaces; old versions are fetched when someone asks for them. What is reclaimed when the disk fills is set by the storage budget.',
      automatic:
        'Whether a clone is partial is decided for each host by the server, with nothing to set here. The “Usage” tab lists the hosts and how each one syncs.',
      invalid: 'Check the numbers: whole numbers, within the ranges shown.',
    },
    assets: {
      title: 'Attachment repositories',
      help: "Attachments go to a second repository, named <name>-assets, so the space's own stays small. Where they go, as a default or a rule, is set under Storage & sync → Settings, in “Where attachments go”.",
      ownExemptTitle: 'Spaces on their own storage are exempt',
      ownExemptHelp:
        "On (the default): a space whose owner stores it on their own storage is exempt from the site's rule for where attachments go, so its owner decides. Off: the site's default or lock applies to those spaces too. The site may allow, restrict or lock this per organization.",
      ownExemptLabel: 'Exempt spaces on their own storage from the attachments rule',
    },
    errors: {
      failed: 'Could not save the settings.',
      codes: {
        provider_not_configured:
          'No platform is set up yet, or the chosen one is not, so repositories cannot be required. Set it up under Connections first.',
        conflict:
          'The storage mode setting leaves no place for repositories of one’s own, so they cannot be required. Allow one under Storage & sync → Settings first.',
      },
    },
  },
  // What each space shows in the administration's list.
  spaces: {
    cache: 'Copy on the server',
    caches: {
      local: 'Local only',
      full: 'Full clone',
      partial: 'Partial clone',
      evicted: 'Evicted',
      archived: 'Archived',
      restoring: 'Restoring',
    },
    cacheHelp: {
      local: 'Only on this server: never partially cloned or evicted.',
      full: 'Every version of every file is on the server.',
      partial: 'The current text and every commit; older versions are fetched on demand.',
      evicted: 'Only the index is on the server; the next use fetches the clone again.',
      archived: "Only the space's record is on the server; opening it fetches the text again.",
      restoring: 'Being fetched from the remote right now.',
    },
    filter: 'Show',
    filterAll: 'All spaces',
    filterOverdue: 'Past their deadline for a remote',
    lastUsed: (when: string) => `Last used ${when}`,
    neverUsed: 'Never used',
    sizes: (clone: string, index: string) => `Clone ${clone}, index ${index}`,
    assetsOnDisk: 'Attachments on the PetalBook server',
    assetsIn: (cached: string) => `Attachments in their own repository, ${cached} cached`,
    pinned: 'Pinned',
    exempt: 'Exempt',
    pin: 'Keep on the server (pin)',
    unpin: 'Stop keeping on the server',
    pinHelp: 'A pinned space is never evicted and its clone is made whole.',
    exemptOn: 'Leave out of the remote requirement',
    exemptOff: 'Apply the remote requirement',
    kept: 'Kept',
    keep: 'Keep from archiving',
    unkeep: 'Allow archiving',
    keepHelp:
      'A kept space is never archived by the storage pressure controller; its index counts toward the organization’s storage allocation.',
    keepDone: 'Kept from archiving.',
    unkeepDone: 'Archiving is allowed.',
    archive: 'Archive now…',
    archiveTitle: (name: string) => `Archive “${name}”?`,
    archiveHelp:
      'Its files and index are removed from the server after checking that its remote has everything; only its record stays. Members, permissions, favorites and drafts are untouched, and nothing is changed on the remote. The next time someone opens it, or when you choose Restore now, it is fetched again; until then it cannot be searched and opening it takes a while.',
    archiveConfirm: 'Archive',
    archivedDone: 'Archived.',
    archivedAt: (when: string) => `Archived ${when}`,
    restore: 'Restore now',
    restoreDone: 'Restore started.',
    restoreFailed: 'Could not start the restore.',
    restoreEta: (eta: number) => `about ${eta} s`,
    evict: 'Evict now…',
    evictTitle: (name: string) => `Evict “${name}”?`,
    evictHelp:
      'Its files are removed from the server after checking that its remote has everything. Its index and records stay, and the next use fetches the clone again. Nothing is changed on the remote.',
    evictConfirm: 'Evict',
    evictedDone: 'Evicted.',
    pinnedDone: 'Pinned.',
    unpinnedDone: 'Unpinned.',
    exemptDone: 'Exemption changed.',
    changeFailed: 'Could not change this space’s storage.',
    errors: {
      busy: 'It was not evicted:',
      conflict:
        'It cannot be evicted: a space without a remote is the only copy of its pages, and a pinned one is kept.',
      unavailable:
        'The remote cannot be reached, and a space is not evicted without checking that the remote has everything.',
      archiveBusy: 'It was not archived:',
      archiveBusyPlain: 'This space cannot be archived right now.',
    },
    deadline: (when: string, overdue: boolean) => (overdue ? `Read only since ${when}` : `Needs a remote by ${when}`),
  },
  users: {
    remoteExempt: 'Remote exempt',
    remoteExemptHelp: 'The storage policy does not ask the spaces this user owns for a remote.',
    exemptDone: 'Saved.',
  },
  status: {
    title: 'Storage',
    spaces: 'Spaces by copy',
    spacesValue: (local: number, full: number, partial: number, evicted: number, archived: number, restoring: number) =>
      `${local} local, ${full} full, ${partial} partial, ${evicted} evicted${archived > 0 ? `, ${archived} archived` : ''}${restoring > 0 ? `, ${restoring} restoring` : ''}`,
    clones: 'Clones',
    indexes: 'Indexes',
    assetCache: 'Attachment cache',
    assetCacheValue: (used: string, budget: string) => `${used} of ${budget}`,
    budget: 'Site storage budget',
    noBudget: '80% of the disk',
    restoresWaiting: 'Restores waiting',
    remotes: 'Remote requirement',
    remotesValue: (inGrace: number, overdue: number) =>
      `${inGrace} in their grace period, ${overdue} past their deadline`,
  },
  // The attachment repository, in a space's settings.
  assets: {
    title: 'Attachments',
    where: {
      disk: 'PetalBook server',
      other: 'Stored separately',
      space: 'Stored with the notes',
      repository: 'Separate repository',
      bucket: "Site's bucket",
    },
    removed: 'Restorable attachments',
    removedSize: (files: number, size: string) => `${files === 1 ? '1 file' : `${files} files`}, ${size}`,
    notCounted: 'Not counted in the usage',
    moving: 'Moving',
    unread: 'Could not be read',
    progressLabel: 'Progress of the attachments',
    onServer:
      'After you connect your own repository to this space, its attachments can be kept in a separate repository.',
    introDisk:
      'The attachments of this space are on the PetalBook server. Once a second Git repository is connected, they move there automatically. The space stays usable throughout, and links in pages do not change.',
    intro:
      'Keep this space’s attachments in a second Git repository. The space’s own repository then holds only text and stays small; attachments are fetched when someone opens them and kept in a cache of limited size. Links in pages do not change.',
    address: 'Repository address',
    token: 'Token',
    connect: 'Connect',
    connecting: 'Connecting…',
    connected: 'Attachment repository connected.',
    connectFailed: 'Could not connect the attachment repository',
    disconnect: 'Disconnect',
    disconnectTitle: 'Disconnect the attachment repository?',
    disconnectHelp:
      'The repository can be disconnected only while it holds no attachments, or once they have all been moved back. The attachments then stay where they are.',
    disconnected: 'Disconnected.',
    disconnectFailed: 'Could not disconnect',
    state: { ok: 'Reachable', offline: 'Cannot be reached', rewritten: 'History rewritten', error: 'Needs attention' },
    offlineBody:
      'Text is read and written as usual and cached attachments are shown; others show a placeholder and uploads wait.',
    keepsOld: 'The attachments that were already in the space stay in the space’s repository until you move them.',
    move: 'Move existing attachments',
    moveHelp:
      'Copies the files of assets/ to the attachment repository, checks that they are there, then removes assets/ from the space’s repository (its history keeps them). The space stays usable meanwhile.',
    moveHelpDisk:
      'Copies the attachments from the PetalBook server to the attachment repository, verifies that all of them arrived, and then removes them from the server. The space stays usable throughout.',
    moveStart: 'Move attachments',
    moveStarted: 'Moving the attachments.',
    moveFailed: 'Could not start the move',
    moveNothing: 'There are no attachments in the space to move.',
    progress: (done: number, total: number) => `${done} of ${total} files`,
    states: {
      copying: 'Copying to the attachment repository',
      switching: 'Switching to the attachment repository',
      done: 'Moved',
      failed: 'The move failed',
    },
    statesBack: {
      copying: 'Copying to the PetalBook server',
      switching: 'Switching to the PetalBook server',
      done: 'Moved back',
      failed: 'The move back failed',
    },
    // Waiting for the platform or the network; it goes on by itself.
    waiting: (when: string) => `The repository cannot be reached for now. It continues automatically at ${when}`,
    waitingSoon: 'The repository cannot be reached for now. It continues automatically in a moment',
    moveBack: 'Move attachments back to the PetalBook server',
    moveBackHelp:
      'Copies the files of the attachment repository to the PetalBook server, and the space reads them from there afterward. The attachment repository stays connected and unchanged until you disconnect it. The space stays usable throughout.',
    moveBackStart: 'Move attachments back',
    moveBackStarted: 'Moving the attachments back.',
    moveBackFailed: 'Could not start the move back',
    // Counted apart from the moves of the space itself.
    cooldown: (when: string) => `The attachments were moved recently. They may be moved again after ${when}.`,
    moveBackTitle: 'Move the attachments back to the PetalBook server?',
    moveBackConfirmHelp:
      'The attachments then take storage on the server and count toward its usage. Nothing is deleted from the attachment repository.',
    moveBackNothing: 'There are no attachments to move back.',
    moveBackDone:
      'The attachments are on the PetalBook server again. You can disconnect the attachment repository now.',
    moveBackCancel: 'Cancel',
    retry: 'Try again',
    large: {
      hint: (size: string) => `The space takes up ${size}. Attachments can be stored separately`,
      body: (size: string) =>
        `This space takes ${size} on the server. While its attachments are in the space’s own repository, every current attachment sits on the server’s disk; in an attachment repository or the site’s bucket the server keeps only a cache of limited size.`,
      toRepository: 'You can move the attachments to the attachment repository (below).',
      toEither: 'You can connect an attachment repository, or move the attachments to the site’s bucket (below).',
      toConnect: 'You can connect an attachment repository (below).',
    },
    newSpace: 'Sync attachments to a place of their own',
    newSpaceBucket: 'Keep attachments in the site’s bucket',
    newSpaceBucketHelp:
      'No second repository is made; attachments go to the site’s bucket, and the server keeps only a cache of limited size.',
    newSpaceSpace: 'Keep attachments in the space’s own repository',
    newSpaceWhere: 'Where attachments go',
    locked: 'Set by the administrators.',
    newSpaceHelp: 'Creates a second one, <name>-assets, next to it, so the space itself stays small and fast.',
    placeholder: 'This attachment is not on the server and cannot be fetched right now.',
    bucket: {
      badge: 'In the site’s bucket',
      help: 'The site keeps attachments in an S3-compatible bucket. They are read through the server, after the permission check, and kept in a cache of limited size; links in pages do not change.',
      move: 'Move the attachments to the site’s bucket',
      moveHelp:
        'Copies the files of assets/ to the bucket, checks that they are all there, then takes assets/ out of the space’s repository (the history keeps them). The space works as usual while this runs.',
      moveStart: 'Move to the bucket',
      moveTitle: 'Move the attachments to the site’s bucket?',
      moveConfirmHelp:
        'New attachments go to the bucket from now on. You can move them back into the space later, which makes the space’s repository as large as it was.',
      moveStarted: 'Moving the attachments to the bucket.',
      moveFailed: 'Could not start the move',
      moveNothing: 'The space has no attachments to move.',
      states: {
        copying: 'Copying to the bucket',
        switching: 'Taking the attachments out of the space’s repository',
        done: 'Moved',
        failed: 'The move failed',
      },
      statesBack: {
        copying: 'Copying into the space’s repository',
        switching: 'Switching to the space’s repository',
        done: 'Moved back',
        failed: 'Moving back failed',
      },
      back: 'Move attachments back into the space',
      backTitle: 'Move the attachments back into the space?',
      backHelp:
        'Copies the files from the bucket into assets/ of the space’s repository, after which the space reads them from there. The bucket is left as it is. The space works as usual while this runs.',
      backConfirmHelp:
        'The space’s repository grows by the size of the attachments, as it was before they moved. Nothing is deleted from the bucket.',
      backDone: 'The attachments are back in the space. You can move them to the bucket again.',
      offline:
        'The bucket does not answer: attachments that are not in the cache show a placeholder, and uploads wait.',
    },
  },
  // What the people who use a space see.
  notice: {
    grace: (day: string) => `No repository: read-only after ${day}.`,
    overdue: 'Read-only until a repository is connected.',
    // For who may not connect it.
    graceAsk: (day: string) => `Read-only after ${day} unless the owner connects a repository.`,
    overdueAsk: 'Read-only until the owner connects a repository.',
    connect: 'Connect',
    dismiss: 'Dismiss',
  },
  // The space a member opens while it is archived or being restored.
  restoring: {
    title: 'Restoring this space',
    eta: (eta: number) => `Restoring, about ${eta} s`,
    unknown: 'Restoring…',
    help: 'This space was not used for a while and its content is being fetched from the remote. It opens by itself when it is ready.',
    archivedHint: 'Archived',
    failed: 'Could not open this space.',
    retry: 'Try again',
  },
  // What the server answers that needs a sentence of its own.
  errors: {
    remoteRequired: (deadline?: string) =>
      deadline
        ? `This space is read only: it had to follow a remote repository by ${deadline}.`
        : 'This server requires a space to follow a remote repository.',
    notCached:
      'This version is not on the server yet and the remote repository cannot be reached right now. Try again in a moment.',
    fetching: 'This version is being fetched from the remote repository. Try again in a moment.',
    restoring: (phase: string) =>
      `This space was not used for a while and is being fetched again (${phase}). Try again in a moment.`,
    phases: {
      waiting: 'waiting for its turn',
      fetching: 'fetching',
      checkout: 'checking out',
      light: 'reading titles and folders',
      indexing: 'reading the files',
    },
    // A space waiting for its turn (a restore, or a rebuild of its index) or whose index is being rebuilt.
    preparing: {
      waiting: 'Waiting to prepare this space…',
      rebuilding: 'Preparing this space: its index is being built…',
    },
    spaceFull:
      'This would take the space over the size limit the administrator set for spaces that are not on a remote repository. Saving text still works.',
  },
}
