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

/** The host of the node for a file name: `:` is not allowed in one on Windows. */
export function nodeFileLabel(url: string, page: string): string {
  try {
    return new URL(url || page, page).host.replace(/[^a-z0-9.-]+/gi, '_')
  } catch {
    return 'unknown-node'
  }
}
