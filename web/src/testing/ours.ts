// An answer for a stubbed `fetch` that is the server's: every one of its answers says so (docs/api.md, "Answers that
// never came"), and one that does not is a network's or a proxy's, which is no answer.
export const ours = (body?: BodyInit | null, init: ResponseInit = {}): Response => {
  const headers = new Headers(init.headers)
  headers.set('PetalBook-API', '1')
  headers.set('PetalBook-Instance', 'test')
  return new Response(body, { ...init, headers })
}
