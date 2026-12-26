// A 422 content_refused (docs/api.md, "The filter"): what the server says was refused, and where.

import { ApiError } from '@/api/client'
import type { ContentRefused } from '@/api/types'

export function refusalOf(e: unknown): ContentRefused | null {
  if (!(e instanceof ApiError) || e.code !== 'content_refused') return null
  const body = e.body as Partial<ContentRefused> | undefined
  return {
    error: 'content_refused',
    message: e.message,
    field: body?.field ?? 'body',
    words: Array.isArray(body?.words) ? body.words : [],
    places: Array.isArray(body?.places) ? body.places : [],
  }
}
