// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { usePutSetting } from '@/api/admin'
import { keys } from '@/api/hooks'
import { tenantClient } from '@/lib/tenantClient'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

beforeAll(installDomShims)

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const read = [
  keys.spaces,
  [...keys.openSpaces, ''],
  keys.openedSpace('sp'),
  keys.sharing('sp'),
  keys.members('sp'),
] as const

describe('saving a sharing setting', () => {
  it.each([undefined, '01ORG'])('drops what it changes, in the organization too (%s)', async (tenant) => {
    let save: (() => Promise<unknown>) | undefined
    function Saves() {
      const put = usePutSetting()
      const qc = useQueryClient()
      useEffect(() => {
        save = () => put.mutateAsync({ tenant, key: 'sharing.maxOpen', value: 'members' })
      }, [put, qc])
      return null
    }
    m = await mount(<Saves />, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const d = fx.data
        d.admin.tenants.push({ ...d.admin.tenants[0], id: '01ORG', slug: 'acme', name: 'Acme', default: false })
        return ['/']
      },
    })
    const org = tenantClient(m.qc, null, '01ORG')
    for (const c of [m.qc, org]) for (const key of read) c.setQueryData(key, {})
    await settle(() => save !== undefined, 'ready')
    await act(async () => void (await save!()))
    for (const c of [m.qc, org])
      for (const key of read) expect([key, c.getQueryState(key)?.isInvalidated]).toEqual([key, true])
  })
})
