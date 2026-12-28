// A page number only means something for the filter it was chosen under.

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render } from '@testing-library/react'

const { useList, resource, entityTable, filterMenu } = vi.hoisted(() => {
  const useList = vi.fn()
  const entityTable = vi.fn((_props: Record<string, unknown>) => null)
  const filterMenu = vi.fn(
    (_props: {
      sections: Array<{ key: string; onChange: (v: string[]) => void }>
    }) => null
  )
  const mutation = () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isPending: false,
  })
  const resource = () =>
    new Proxy({}, { get: (_, key) => (key === 'useList' ? useList : mutation) })
  return { useList, resource, entityTable, filterMenu }
})

vi.mock('@/hooks/api/entities', () => ({ useTemplates: resource }))
vi.mock('@/hooks/api/leaves', () => ({ useFormulas: resource }))
vi.mock('@/contexts', () => ({
  useAuth: () => ({ userId: 'u-1', authLoading: false }),
  useListSearch: () => null,
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/templates',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useFormatter: () => ({ dateTime: () => '', number: String }),
}))
vi.mock('next/dynamic', () => ({ default: () => () => null }))
vi.mock('@/hooks/ui/use-preference', () => ({
  usePreference: () => ['table', vi.fn(), true],
}))
vi.mock('@/hooks/ui/use-scope-preference', () => ({
  useScopePreference: () => ['all', vi.fn(), 'all'],
}))
vi.mock('@/components/onboarding/page-help', () => ({ PageHelp: () => null }))
vi.mock('@/components/filters', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/filters')>()),
  FilterMenu: filterMenu,
}))
vi.mock('@/components/entity-list', async () => {
  const actual = await vi.importActual<
    typeof import('@/components/entity-list')
  >('@/components/entity-list')
  return {
    ...actual,
    EntityTable: entityTable,
    useEntityListFilters: (onPageReset: () => void) => ({
      pageSize: 20,
      handlePageSizeChange: vi.fn(),
      showDeleted: false,
      setShowDeleted: (_: boolean) => onPageReset(),
    }),
  }
})

import TemplatesPage from '@/app/templates/page'

const page = () => useList.mock.calls.at(-1)?.[0].page
const goToPage = (n: number) =>
  act(() =>
    (
      entityTable.mock.calls.at(-1)?.[0] as {
        onPageChange: (page: number) => void
      }
    ).onPageChange(n)
  )
const change = (key: string, values: string[]) =>
  act(() =>
    filterMenu.mock.calls
      .at(-1)?.[0]
      .sections.find((s) => s.key === key)
      ?.onChange(values)
  )

beforeEach(() => {
  vi.clearAllMocks()
  window.history.replaceState(null, '', '/templates')
  useList.mockReturnValue({ data: undefined, isFetching: false })
})

describe('the templates page filters', () => {
  it.each(['type', 'owner', 'scope'])(
    'go back to page 1 when the %s filter changes',
    (key) => {
      render(<TemplatesPage />)
      goToPage(5)
      expect(page()).toBe(5)

      change(key, key === 'type' ? ['object'] : ['mine'])

      expect(page()).toBe(1)
    }
  )
})
