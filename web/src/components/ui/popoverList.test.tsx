// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { PickOrType } from '@/components/admin/announcements/PickOrType'
import { keepsHeight } from '@/testing/listShrinks'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { SearchFilterChip } from './filter-chip'
import { Popover, PopoverContent } from './popover'

beforeAll(installDomShims)

let page: FxMounted | undefined
afterEach(async () => {
  await page?.unmount()
  page = undefined
})

const many = Array.from({ length: 30 }, (_, i) => ({ value: `${i}`, label: `Choice ${i}` }))
const nothing = () => {}
const list = () => document.querySelector('[data-slot="popover-content"] :is([role="group"], [role="listbox"])')!

// In a low window the popover as a whole would scroll, and take away what stands over its list.
describe('the list of a popover is what gets shorter', () => {
  const versions = (options: typeof many) => (
    <Popover open>
      <PopoverContent>
        <p>over it</p>
        <PickOrType
          label="Versions"
          options={options}
          value=""
          onPick={nothing}
          type="Another"
          field="Version"
          ok={() => true}
          invalid="No"
          keep="k"
        />
      </PopoverContent>
    </Popover>
  )

  it('where one is picked or typed', async () => {
    page = await mount(versions(many), { fixtures: true })
    expect(keepsHeight(list())).toEqual([])
  })

  it('but for a few choices, which are all seen, and the field in their place', async () => {
    page = await mount(versions(many.slice(0, 2)), { fixtures: true })
    expect(keepsHeight(list())).not.toEqual([])
    await click(document.querySelector('[data-pick-type]'))
    expect(document.querySelector('[data-slot="pick-type"]')!.parentElement!.classList).toContain('shrink-0')
  })

  it('under the search of a filter', async () => {
    page = await mount(
      <SearchFilterChip
        label="Kind"
        value=""
        shown=""
        options={many}
        onChange={nothing}
        allLabel="All"
        searchLabel="Search"
        noMatch="None"
      />,
      { fixtures: true },
    )
    await click(document.querySelector('[data-slot="popover-trigger"]'))
    await settle(() => list() !== null, 'the choices')
    expect(keepsHeight(list())).toEqual([])
  })
})
