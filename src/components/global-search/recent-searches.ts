const KEY_PREFIX = 'iom-recent-searches'
const MAX_RECENT = 5

/** One list per account: a browser shared by two people must not show one's searches to the other. */
export const recentSearchesKey = (userId: string) => `${KEY_PREFIX}:${userId}`

export function readRecentSearches(userId: string | undefined): string[] {
  if (typeof window === 'undefined' || !userId) return []
  try {
    const stored = localStorage.getItem(recentSearchesKey(userId))
    const parsed: unknown = stored ? JSON.parse(stored) : []
    return Array.isArray(parsed)
      ? parsed.filter((s): s is string => typeof s === 'string')
      : []
  } catch {
    return []
  }
}

export function saveRecentSearch(userId: string | undefined, query: string) {
  if (typeof window === 'undefined' || !userId || !query.trim()) return
  try {
    const rest = readRecentSearches(userId).filter((s) => s !== query)
    localStorage.setItem(
      recentSearchesKey(userId),
      JSON.stringify([query, ...rest].slice(0, MAX_RECENT))
    )
  } catch {
    // Ignore storage errors
  }
}
