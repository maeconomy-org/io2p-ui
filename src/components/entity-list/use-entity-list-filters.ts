'use client'

import { useCallback, useState } from 'react'

import { usePageSize } from '@/hooks/ui/use-page-size'

/**
 * A filter setter that also sends the list to page 1. A page number only means something for the
 * filter it was chosen under: page 5 of "All" is past the end of "Mine".
 */
export function usePageResetting<T>(
  set: (value: T) => void,
  onPageReset: () => void
) {
  return useCallback(
    (value: T) => {
      set(value)
      onPageReset()
    },
    [set, onPageReset]
  )
}

/**
 * The filter state every list page feeds into its query: page size and the deleted toggle.
 *
 * Separate from `useEntityListActions` because it runs BEFORE the list query, while everything in
 * the actions hook needs the query's RESULT. One hook holding both would be a circular dependency,
 * so the seam follows the data flow rather than the file.
 */
export function useEntityListFilters(onPageReset: () => void) {
  const [pageSize, handlePageSizeChange] = usePageSize(onPageReset)
  const [showDeleted, setShowDeletedState] = useState(false)
  const setShowDeleted = usePageResetting(setShowDeletedState, onPageReset)

  return { pageSize, showDeleted, setShowDeleted, handlePageSizeChange }
}

export type EntityListFilters = ReturnType<typeof useEntityListFilters>
