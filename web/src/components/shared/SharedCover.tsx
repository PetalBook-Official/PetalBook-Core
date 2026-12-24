import { useState } from 'react'
import { sharedHref, type SharedAt } from './sharedDoc'

export function SharedCover({ at, address }: { at: SharedAt; address: string }) {
  const cover = address ? sharedHref(at, address) : null
  const [broken, setBroken] = useState('')
  if (!cover || broken === cover) return null
  return (
    <div className="mb-6 h-40 overflow-hidden rounded-lg bg-muted">
      <img
        src={cover}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBroken(cover)}
        className="size-full object-cover"
      />
    </div>
  )
}
