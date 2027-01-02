import { describe, it, expect, beforeEach } from 'vitest'

import {
  readRecentSearches,
  recentSearchesKey,
  saveRecentSearch,
} from '@/components/global-search/recent-searches'

beforeEach(() => localStorage.clear())

describe('recent searches', () => {
  it('keeps a list for each user', () => {
    saveRecentSearch('a', 'beton')
    saveRecentSearch('b', 'hout')

    expect(readRecentSearches('a')).toEqual(['beton'])
    expect(readRecentSearches('b')).toEqual(['hout'])
  })

  it('shows nothing and saves nothing without a user', () => {
    saveRecentSearch(undefined, 'beton')

    expect(readRecentSearches(undefined)).toEqual([])
    expect(localStorage.length).toBe(0)
  })

  it('keeps the newest five, without a repeat', () => {
    for (const q of ['1', '2', '3', '4', '5', '6', '3'])
      saveRecentSearch('a', q)

    expect(readRecentSearches('a')).toEqual(['3', '6', '5', '4', '2'])
  })

  it('ignores a blank search and damaged storage', () => {
    saveRecentSearch('a', '   ')
    expect(readRecentSearches('a')).toEqual([])

    localStorage.setItem(recentSearchesKey('a'), '{"x":1}')
    expect(readRecentSearches('a')).toEqual([])
    localStorage.setItem(recentSearchesKey('a'), 'not json')
    expect(readRecentSearches('a')).toEqual([])
  })
})
