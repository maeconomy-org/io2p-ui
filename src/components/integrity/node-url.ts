/**
 * One spelling for one node: `https://Node/api/` and `https://node:443/api` are the same node, and
 * two spellings would remember two histories. `page` resolves a relative or an empty URL.
 */
export function normalNodeUrl(url: string, page: string): string {
  try {
    const { origin, pathname } = new URL(url || page, page)
    return origin + pathname.replace(/\/+$/, '')
  } catch {
    return url
  }
}
