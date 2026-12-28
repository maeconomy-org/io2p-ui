import { describe, it, expect, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'

vi.mock('@/hooks/ui/use-page-size', () => ({
  usePageSize: () => [20, vi.fn()],
}))

import {
  useEntityListFilters,
  usePageResetting,
} from '@/components/entity-list/use-entity-list-filters'

describe('useEntityListFilters', () => {
  it('sends the list to page 1 when the deleted filter changes', () => {
    const onPageReset = vi.fn()
    const { result } = renderHook(() => useEntityListFilters(onPageReset))

    act(() => result.current.setShowDeleted(true))

    expect(result.current.showDeleted).toBe(true)
    expect(onPageReset).toHaveBeenCalledTimes(1)
  })
})

describe('usePageResetting', () => {
  it('applies the change and then sends the list to page 1', () => {
    const calls: string[] = []
    const setter = vi.fn((value: string) => calls.push(`set:${value}`))
    const reset = vi.fn(() => calls.push('reset'))
    const { result } = renderHook(() => usePageResetting(setter, reset))

    act(() => result.current('mine'))

    expect(calls).toEqual(['set:mine', 'reset'])
  })

  it('keeps one function while its inputs stay the same', () => {
    const setter = vi.fn()
    const reset = vi.fn()
    const { result, rerender } = renderHook(() =>
      usePageResetting(setter, reset)
    )
    const first = result.current

    rerender()

    expect(result.current).toBe(first)
  })
})
