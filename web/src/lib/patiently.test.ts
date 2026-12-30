import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError, rememberUser } from '@/api/client'
import { patiently } from './patiently'

const refusal = (seconds?: number) => new ApiError(429, 'rate_limited', '请稍后再试。', undefined, seconds)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('asks again once the seconds of a 429 are over, and not before', async () => {
  const ask = vi.fn<() => Promise<string>>().mockRejectedValueOnce(refusal(7)).mockResolvedValue('done')
  const answer = patiently(ask)
  await vi.advanceTimersByTimeAsync(6_900)
  expect(ask).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(200)
  expect(ask).toHaveBeenCalledTimes(2)
  expect(await answer).toBe('done')
})

it('waits a second when the refusal does not say how long', async () => {
  const ask = vi.fn<() => Promise<string>>().mockRejectedValueOnce(refusal()).mockResolvedValue('done')
  const answer = patiently(ask)
  await vi.advanceTimersByTimeAsync(1_000)
  expect(await answer).toBe('done')
})

it('tells every other failure, a wait of hours, and a refusal that does not end', async () => {
  const broken = new ApiError(500, 'internal', 'x')
  await expect(patiently(() => Promise.reject(broken))).rejects.toBe(broken)
  const long = refusal(3600)
  await expect(patiently(() => Promise.reject(long))).rejects.toBe(long)
  const ask = vi.fn(() => Promise.reject(refusal(1)))
  const told = expect(patiently(ask, { tries: 3 })).rejects.toMatchObject({ status: 429 })
  await vi.advanceTimersByTimeAsync(10_000)
  await told
  expect(ask).toHaveBeenCalledTimes(3)
})

it('stops waiting at once when it is called off, and asks no more', async () => {
  const ctl = new AbortController()
  const ask = vi.fn(() => Promise.reject(refusal(60)))
  const told = expect(patiently(ask, { signal: ctl.signal })).rejects.toMatchObject({ name: 'AbortError' })
  await vi.advanceTimersByTimeAsync(1_000)
  ctl.abort()
  await told
  await vi.advanceTimersByTimeAsync(120_000)
  expect(ask).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

it('sends nothing for the next person who signs in', async () => {
  rememberUser('one')
  const ask = vi.fn(() => Promise.reject(refusal(30)))
  const told = expect(patiently(ask)).rejects.toMatchObject({ name: 'AbortError' })
  await vi.advanceTimersByTimeAsync(1_000)
  rememberUser('two')
  await told
  await vi.advanceTimersByTimeAsync(120_000)
  expect(ask).toHaveBeenCalledTimes(1)
})
