import { describe, expect, it } from 'vitest'
import { setupEn } from './setup/en-US'
import { setupZhCN } from './setup/zh-CN'
import { siteStorageEn } from './siteStorage/en-US'
import { siteStorageZhCN } from './siteStorage/zh-CN'

// What the App is asked for on GitHub (docs/api.md, "The GitHub App"): repositories are made with Repository creation, and
// Administration is only for deleting them. A repository says which space it is of; it carries no topic.
describe('what the texts ask for on GitHub', () => {
  it.each([
    ['en-US', setupEn.github.manual.body, /Repository creation \(read and write\)/, /only if .*delete/],
    ['zh-CN', setupZhCN.github.manual.body, /Repository creation（读写）/, /只有.*删除.*Administration/],
  ])('is Repository creation, and Administration only for deleting: %s', (_, body, creation, only) => {
    expect(body).toMatch(creation)
    expect(body).toMatch(only)
  })

  it.each([
    ['en-US', siteStorageEn.rebuild.dialogBody],
    ['zh-CN', siteStorageZhCN.rebuild.dialogBody],
  ])('is no topic for the rebuild: %s', (_, body) => {
    expect(body).not.toMatch(/topic|petalbook/i)
  })
})
