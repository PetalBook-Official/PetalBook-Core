// As much of IndexedDB as the note of a subscription's owner needs (lib/pushSubscription, public/push-worker.js): one
// database, one store, put, delete and get, answered a tick later as the real one does.

export function fakeIdb(kept = new Map<string, unknown>()) {
  const later = <T extends object>(request: T & { onsuccess?: () => void }) => {
    setTimeout(() => request.onsuccess?.())
    return request
  }
  const store = {
    put: (value: unknown, key: string) => void kept.set(key, value),
    delete: (key: string) => void kept.delete(key),
    get: (key: string) => later({ result: kept.get(key) } as { result: unknown; onsuccess?: () => void }),
  }
  const db = { createObjectStore: () => store, transaction: () => ({ objectStore: () => store }), close: () => {} }
  return { kept, indexedDB: { open: () => later({ result: db } as { result: typeof db; onsuccess?: () => void }) } }
}
