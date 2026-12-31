// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { homeSearch } from '@/api/fixtures/data/blocks'
import { createFixtureServer } from '@/api/fixtures/server'
import { tbl } from '@/i18n/blocking'
import { installDomShims, mount, type FxMounted } from '@/testing/harness'
import { CsvBody, type CsvImport } from './csvImport'
import { inviteNotes } from './inviteRules'

beforeAll(installDomShims)
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

describe('what is said under the addresses chosen', () => {
  it('follows the server alone: whether it sends mail and whether it takes registrations', () => {
    expect(inviteNotes({ mail: true, registration: true })).toEqual([tbl.members.noteMail])
    expect(inviteNotes({ mail: false, registration: false })).toEqual([tbl.members.noteNoMail, tbl.members.noteNotOpen])
  })
})

describe('a file that goes past the hour’s limit', () => {
  it('says before it is applied how many rows go through, and to import the rest later', async () => {
    const csv = {
      answer: {
        dryRun: true,
        results: [
          { row: 1, user: 'a@example.org', status: 'invited' },
          { row: 2, user: 'b@example.org', status: 'failed', code: 'rate_limited', detail: 'x' },
        ],
        summary: { invited: 1, failed: 1 },
      },
      actionable: 1,
      error: '',
    } as unknown as CsvImport
    m = await mount(<CsvBody csv={csv} help="" />, { fixtures: { mode: 'accounts' } })
    expect(document.body.textContent).toContain(tbl.members.hourAllows(1))
    expect(document.body.textContent).toContain(tbl.members.hourLimit)
  })
})

describe('the people search of the personal home in the mock', () => {
  it('finds nobody by an address, as the server does', () => {
    const fx = createFixtureServer({ mode: 'accounts' })
    const [me] = fx.data.auth.users
    expect(me.emailVerified).toBe(true)
    expect(homeSearch(fx.data, me.id, me.email)).toEqual([])
  })
})
