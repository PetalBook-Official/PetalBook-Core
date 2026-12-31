// @vitest-environment jsdom
import { Route, Routes } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { foreignSpace } from '@/api/fixtures/data/scenes'
import type { SpaceData } from '@/api/fixtures/data/model'
import { draftRef, sharedDraftId } from '@/editor/draftStore'
import { tps } from '@/i18n/pageSharing'
import SharedRoute from '@/pages/shared/SharedRoute'
import { byText, click, installDomShims, locationText, mount, settle, type FxMounted } from '@/testing/harness'
import { keptMarkdown } from './GoneDraft'

// A shared page that is gone while the person's text of it was not saved.

beforeAll(installDomShims)
beforeAll(() => import('./GoneDraft').then(() => undefined))
beforeEach(() => localStorage.clear())
let app: FxMounted | undefined
afterEach(async () => {
  await app?.unmount()
  app = undefined
})

const GONE = '01GONEPAGE'
let space: SpaceData

async function open({ local = '' } = {}) {
  app = await mount(
    <Routes>
      <Route path="/shared/:space/:id" element={<SharedRoute />} />
      <Route path="/s/:space/p/:id" element={<div data-slot="made" />} />
    </Routes>,
    {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        space = foreignSpace(fx, '手册')
        space.orphans = {
          [GONE]: {
            version: 'v1',
            baseRev: 'old',
            meta: {},
            body: '见[清单](hidden:a1)\n\n![平面图](/assets/plan.png)',
            updated: Date.now(),
            first: Date.now(),
          },
        }
        if (local) {
          const ref = draftRef(fx.data.auth.signedIn!, space.info.id, sharedDraftId(GONE))
          localStorage.setItem(
            `pb.draft.${ref}`,
            JSON.stringify({
              v: 1,
              id: ref,
              baseRev: 'old',
              fields: { title: '', subtitle: '', source: [], tags: [] },
              bodyText: local,
              savedAt: Date.now(),
              token: 'tk',
              held: 'v1',
            }),
          )
        }
        return [`/shared/${space.info.id}/${GONE}`]
      },
    },
  )
  await settle(() => document.querySelector('[data-slot="kept-text"]') !== null, 'the text')
}
const mine = () => app!.fx.data.spaces.find((s) => s.info.personal)!

describe('a shared page that is gone', () => {
  it('keeps the words of its links and says that a picture is gone', () => {
    const text = keptMarkdown('见[清单](hidden:a1)和[表](/assets/a.pdf)\n\n![平面图](/assets/plan.png)')
    expect(text).not.toMatch(/hidden:|\/assets\//)
    expect(text).toContain('见清单和表')
    expect(text).toContain(tps.reader.lostPicture('平面图'))
  })

  it.each(['', '此设备上更新的文字'])('offers the text to the inbox of the own space (local "%s")', async (local) => {
    await open({ local })
    expect(document.body.textContent).toContain(tps.reader.untitled)
    expect(document.body.textContent).not.toContain('hidden:')
    await click(byText('button', tps.reader.saveToInbox))
    await settle(() => document.querySelector('[data-slot="made"]') !== null, 'the new page')
    expect(space.orphans![GONE]).toBeUndefined()
    const made = mine().pages.find((p) => locationText().includes(p.id))!
    expect(made.folder).toBe(mine().info.inbox)
    expect(made.body).toContain(local || '见清单')
    expect(made.meta.title).toBeUndefined()
  })
})
