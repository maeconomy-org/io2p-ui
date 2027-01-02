import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

let userId: string | undefined = 'a'
vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ userId }),
}))

import { useBreadcrumbTrail } from '@/hooks/data/use-breadcrumb-trail'

beforeEach(() => {
  localStorage.clear()
  userId = 'a'
})

describe('useBreadcrumbTrail', () => {
  it('keeps one trail for each user', () => {
    const first = renderHook(() => useBreadcrumbTrail(undefined))
    act(() => first.result.current.pushAncestor({ uuid: 'o1', name: 'Secret' }))
    expect(first.result.current.ancestors).toEqual([
      { uuid: 'o1', name: 'Secret' },
    ])
    first.unmount()

    userId = 'b'
    const second = renderHook(() => useBreadcrumbTrail(undefined))

    expect(second.result.current.ancestors).toEqual([])
  })

  it('finds the first user trail again for that user', () => {
    const first = renderHook(() => useBreadcrumbTrail(undefined))
    act(() => first.result.current.pushAncestor({ uuid: 'o1', name: 'Mine' }))
    first.unmount()

    const again = renderHook(() => useBreadcrumbTrail(undefined))

    expect(again.result.current.ancestors).toHaveLength(1)
  })

  it('shows and stores nothing while the user is not known', () => {
    userId = undefined
    const { result } = renderHook(() => useBreadcrumbTrail(undefined))

    act(() => result.current.pushAncestor({ uuid: 'o1', name: 'Nobody' }))

    expect(result.current.ancestors).toEqual([])
    expect(localStorage.length).toBe(0)
  })

  it('trims and clears the trail of the current user only', () => {
    const { result } = renderHook(() => useBreadcrumbTrail(undefined))
    act(() => result.current.pushAncestor({ uuid: 'o1', name: 'One' }))
    act(() => result.current.pushAncestor({ uuid: 'o2', name: 'Two' }))

    act(() => result.current.navigateToAncestor('o2'))
    expect(result.current.ancestors.map((a) => a.uuid)).toEqual(['o1'])

    act(() => result.current.clearTrail())
    expect(result.current.ancestors).toEqual([])
  })
})
