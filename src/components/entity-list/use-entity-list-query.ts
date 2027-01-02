'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'

import { DEFAULT_TABLE_PAGE_SIZE } from '@/constants'

export type EntitySort =
  'name' | '-name' | 'createdAt' | '-createdAt' | 'updatedAt' | '-updatedAt'
export type EntityScope = 'mine' | 'shared' | 'public' | 'all'
export type EntityDeleted = 'exclude' | 'include' | 'only'

// Common list-query params shared by every entity resource (subset of io2p's ListObjectsQuery,
// so it's assignable where a resource query is expected).
export interface EntityListQuery {
  page: number
  size: number
  sort?: EntitySort
  q?: string
  scope?: EntityScope
  deleted?: EntityDeleted
}

export interface EntityListQueryDefaults {
  size?: number
  sort?: EntitySort
  scope?: EntityScope
}

const PAGE_PARAM = 'page'
// A request for a page this far out is a typo or a probe, not a list anyone reads to the end.
const MAX_URL_PAGE = 100_000

/** The page a query string names. Anything that is not a plain positive whole number is page 1. */
function pageFromSearch(search: string): number {
  const raw = new URLSearchParams(search).get(PAGE_PARAM)
  if (!raw || !/^\d+$/.test(raw)) return 1
  const page = Number(raw)
  return page >= 1 && page <= MAX_URL_PAGE ? page : 1
}

/** `replace`, not a push: Back leaves the list instead of stepping through its pages. */
function writePageToUrl(page: number) {
  const url = new URL(window.location.href)
  if (page <= 1) url.searchParams.delete(PAGE_PARAM)
  else url.searchParams.set(PAGE_PARAM, String(page))
  window.history.replaceState(null, '', url)
}

export function useEntityListQuery(
  defaults: EntityListQueryDefaults = {},
  {
    resetPageOn,
    pageInUrl = false,
  }: {
    /** A value from outside this query (the navbar search): a new one sends the list to page 1. */
    resetPageOn?: unknown
    /** Keep the page in `?page=`, read on load and written on every change. */
    pageInUrl?: boolean
  } = {}
) {
  // Called whether or not the option is on, as hooks must be. Null outside the app router.
  const reportedSearch = useSearchParams()?.toString() ?? ''
  const reportedPage = pageFromSearch(reportedSearch)

  const [query, setQuery] = useState<EntityListQuery>(() => ({
    page: pageInUrl ? reportedPage : 1,
    size: defaults.size ?? DEFAULT_TABLE_PAGE_SIZE,
    sort: defaults.sort,
    scope: defaults.scope,
  }))

  // The router reports a write a moment after `replaceState`. Pages written and not yet reported
  // are told apart from a change made by someone else, or the list would jump back a page.
  const ownWrites = useRef(new Set<number>())
  const pageRef = useRef(query.page)
  pageRef.current = query.page

  useEffect(() => {
    if (!pageInUrl) return
    if (pageFromSearch(window.location.search) === query.page) return
    ownWrites.current.add(query.page)
    writePageToUrl(query.page)
  }, [pageInUrl, query.page])

  useEffect(() => {
    if (!pageInUrl) return
    if (reportedPage === pageRef.current) {
      ownWrites.current.clear()
      return
    }
    if (ownWrites.current.has(reportedPage)) return
    setQuery((q) => ({ ...q, page: reportedPage }))
  }, [pageInUrl, reportedPage])

  // Set during render, not in an effect, so no request goes out for the old page with the new
  // search: searching from page 2 asked for page 2 of the results, which was empty.
  const [pageResetKey, setPageResetKey] = useState(resetPageOn)
  if (!Object.is(pageResetKey, resetPageOn)) {
    setPageResetKey(resetPageOn)
    setQuery((q) => (q.page === 1 ? q : { ...q, page: 1 }))
  }

  // Any change other than paging resets to page 1.
  const setPage = useCallback(
    (page: number) => setQuery((q) => ({ ...q, page })),
    []
  )
  const setSort = useCallback(
    (sort?: EntitySort) => setQuery((q) => ({ ...q, sort, page: 1 })),
    []
  )
  const setScope = useCallback(
    (scope?: EntityScope) => setQuery((q) => ({ ...q, scope, page: 1 })),
    []
  )
  const setDeleted = useCallback(
    (deleted?: EntityDeleted) => setQuery((q) => ({ ...q, deleted, page: 1 })),
    []
  )

  return { query, setPage, setSort, setScope, setDeleted }
}
