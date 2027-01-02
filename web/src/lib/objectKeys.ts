// Keys for the rows of a list whose items have no id of their own: each object has one for as long as it lives, and the
// copy that a change makes of it takes it over (`keepKey`), so a row stays the same one while it is edited and moved.
const keys = new WeakMap<object, string>()
let next = 1

export function objectKey(o: object): string {
  let key = keys.get(o)
  if (!key) keys.set(o, (key = `k${next++}`))
  return key
}
export function keepKey<T extends object>(from: object, to: T): T {
  keys.set(to, objectKey(from))
  return to
}
