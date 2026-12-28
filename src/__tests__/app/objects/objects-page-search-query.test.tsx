// What the objects list sends while a search is active. The node reads `q` as a plain substring,
// so the parsed filters have to reach the wire as their own params, not inside `q`.

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'

import type {
  ParsedSearch,
  SearchListType,
} from '@/components/global-search/search-parser'
import {
  parseSearchQuery,
  toListParams,
} from '@/components/global-search/search-parser'

const useList = vi.fn()
const { entityTable } = vi.hoisted(() => ({
  entityTable: vi.fn((_props: Record<string, unknown>) => null),
}))
// The page passes its own list type; the mock maps the parsed search with it, as the real hook does.
let parsed: ParsedSearch | null = null

vi.mock('@/hooks/api/entities', () => ({
  OBJECT_DETAIL_READ: {},
  useObjects: () => ({ useList, usePrefetchDetail: () => vi.fn() }),
}))

vi.mock('@/contexts', () => ({
  useAuth: () => ({ userId: 'u-1', authLoading: false }),
  useListSearch: (type: SearchListType) =>
    parsed ? toListParams(parsed, type) : null,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/objects',
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@/hooks/api/leaves', () => ({ useUnits: () => ({ data: undefined }) }))
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
  useFormatter: () => ({ dateTime: () => '' }),
}))

vi.mock('next/dynamic', () => ({ default: () => () => null }))

vi.mock('@/hooks/ui/use-preference', () => ({
  usePreference: () => ['table', vi.fn(), true],
}))
vi.mock('@/hooks/ui/use-column-visibility', () => ({
  useColumnVisibility: () => [{}, vi.fn()],
}))
vi.mock('@/hooks/ui/use-scope-preference', () => ({
  useScopePreference: () => ['all', vi.fn(), 'all'],
}))
vi.mock('@/hooks/data/use-breadcrumb-trail', () => ({
  useBreadcrumbTrail: () => ({ clearTrail: vi.fn() }),
}))
vi.mock('@/hooks/drafts', () => ({
  useObjectDrafts: () => ({ drafts: [], deleteDraft: vi.fn() }),
}))

vi.mock('@/components/entity-list', async () => {
  const actual = await vi.importActual<
    typeof import('@/components/entity-list')
  >('@/components/entity-list')
  return {
    ...actual,
    EntityTable: entityTable,
    useEntityListFilters: () => ({
      pageSize: 20,
      handlePageSizeChange: vi.fn(),
      showDeleted: false,
      setShowDeleted: vi.fn(),
    }),
  }
})

vi.mock('@/app/objects/components/columns-view', () => ({
  ObjectColumnsView: () => null,
}))
vi.mock('@/app/objects/components/object-bulk-bar', () => ({
  ObjectBulkBar: () => null,
}))
vi.mock('@/app/objects/components/object-row-portals', () => ({
  ObjectRowPortals: () => null,
}))
vi.mock('@/app/objects/components/use-object-list-page', () => ({
  useObjectListPage: () => ({
    columns: [],
    rowSelection: {},
    setRowSelection: vi.fn(),
    selectedObjects: [],
  }),
}))
vi.mock('@/components/onboarding/page-help', () => ({ PageHelp: () => null }))

import ObjectsPage from '@/app/objects/page'

const queryOf = () => useList.mock.calls.at(-1)?.[0]
const tableProps = () => entityTable.mock.calls.at(-1)?.[0] ?? {}

describe('objects page — the list query during a search', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    parsed = null
    useList.mockReturnValue({ data: undefined, isFetching: false })
  })

  it('lists roots only, with no q, when no search is active', () => {
    render(<ObjectsPage />)
    expect(queryOf()).toMatchObject({ parent: '' })
    expect(queryOf().q).toBeUndefined()
  })

  it('tells its table that the node caps the total, and which page it asked for', () => {
    render(<ObjectsPage />)
    expect(tableProps()).toMatchObject({ capped: true, requestedPage: 1 })
  })

  it('sends each filter as its own param and only the free text as q', () => {
    parsed = parseSearchQuery(
      'prop:material=steel createdBy:u-2 deleted:true beton'
    )
    render(<ObjectsPage />)

    expect(queryOf()).toMatchObject({
      property: ['material:steel'],
      createdBy: 'u-2',
      deleted: 'only',
      q: 'beton',
    })
    // A nested match is still a match, so a search is not limited to roots.
    expect(queryOf().parent).toBeUndefined()
  })

  it('sends a parent: filter as the parent param', () => {
    parsed = parseSearchQuery('parent:0192f1d2-7c3a-7b1e-9a4f-123456789abc')
    render(<ObjectsPage />)
    expect(queryOf()).toMatchObject({
      parent: '0192f1d2-7c3a-7b1e-9a4f-123456789abc',
    })
  })

  it('stays the top-level list when no filter of the search applies', () => {
    parsed = parseSearchQuery('prop:a:b=c')
    render(<ObjectsPage />)

    expect(queryOf()).toMatchObject({ parent: '' })
    expect(screen.getByTestId('search-filter-note')).toBeInTheDocument()
    // The empty text follows the same rule as the query.
    expect(tableProps().emptyTitle).toBe('objects.noObjectsTitle')
    expect(tableProps().emptyAction).toBeDefined()
  })

  it('asks for page 1 of a new search, not the page the list was on', () => {
    const { rerender } = render(<ObjectsPage />)
    act(() => (tableProps().onPageChange as (page: number) => void)(3))
    expect(queryOf().page).toBe(3)

    parsed = parseSearchQuery('sdfsdf')
    rerender(<ObjectsPage />)

    expect(queryOf()).toMatchObject({ page: 1, q: 'sdfsdf' })
  })

  it('marks the search words in the names, never the filter tokens', () => {
    parsed = parseSearchQuery('prop:material=steel beton')
    render(<ObjectsPage />)

    expect(tableProps().highlight).toBe('beton')
  })

  it('hands the list error and a retry to the table', () => {
    const error = { status: 422, detail: 'too slow' }
    const refetch = vi.fn()
    useList.mockReturnValue({
      data: undefined,
      isFetching: false,
      error,
      refetch,
    })
    render(<ObjectsPage />)

    expect(tableProps().error).toBe(error)
    act(() => (tableProps().onRetry as () => void)())
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('says an empty search found no results, with no create button', () => {
    parsed = parseSearchQuery('beton')
    render(<ObjectsPage />)

    expect(tableProps().emptyTitle).toBe('search.noResultsTitle')
    expect(tableProps().emptyAction).toBeUndefined()
  })

  it('says which filters it could not apply', () => {
    parsed = parseSearchQuery('prop:a:b=c beton')
    render(<ObjectsPage />)
    expect(screen.getByTestId('search-filter-note')).toBeInTheDocument()
  })
})
