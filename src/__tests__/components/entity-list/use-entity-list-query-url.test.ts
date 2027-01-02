import { describe, it, expect, beforeEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'

import { useEntityListQuery } from '@/components/entity-list/use-entity-list-query'

// What the router reports. It lags behind `history.replaceState`, which is the case that matters.
let reported = ''
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(reported),
}))

const report = () => {
  reported = window.location.search
}
/** A navigation made by someone else: the address changes and the router reports it. */
const navigate = (url: string) => {
  window.history.replaceState(null, '', url)
  report()
}

const render = (resetPageOn?: unknown) =>
  renderHook(
    ({ key }: { key?: unknown }) =>
      useEntityListQuery({}, { pageInUrl: true, resetPageOn: key }),
    { initialProps: { key: resetPageOn } }
  )

beforeEach(() => navigate('/objects'))

describe('useEntityListQuery with the page in the URL', () => {
  it('opens on the page the URL names', () => {
    navigate('/objects?page=3')
    expect(render().result.current.query.page).toBe(3)
  })

  it.each(['abc', '0', '-2', '1.5', '', '99999999', '2e3'])(
    'opens on page 1 for the invalid value %j',
    (value) => {
      navigate(`/objects?page=${value}`)
      expect(render().result.current.query.page).toBe(1)
    }
  )

  it('writes a page change to the URL without adding a history entry', () => {
    const length = window.history.length
    const { result } = render()

    act(() => result.current.setPage(4))

    expect(window.location.search).toBe('?page=4')
    expect(window.history.length).toBe(length)
  })

  it('keeps the other parameters and the hash', () => {
    navigate('/objects?ref=abc&q=x#top')
    const { result } = render()

    act(() => result.current.setPage(2))

    expect(window.location.search).toBe('?ref=abc&q=x&page=2')
    expect(window.location.hash).toBe('#top')
  })

  it('drops the parameter on page 1', () => {
    navigate('/objects?page=3&ref=abc')
    const { result } = render()

    act(() => result.current.setPage(1))

    expect(window.location.search).toBe('?ref=abc')
  })

  it('drops the parameter when a sort change sends the list to page 1', () => {
    navigate('/objects?page=3')
    const { result } = render()

    act(() => result.current.setSort('-name'))

    expect(window.location.search).toBe('')
    expect(result.current.query.page).toBe(1)
  })

  it('drops the parameter when the search changes', () => {
    navigate('/objects?page=3')
    const { result, rerender } = render('a')

    rerender({ key: 'b' })

    expect(result.current.query.page).toBe(1)
    expect(window.location.search).toBe('')
  })

  it('follows a change of the URL made elsewhere', () => {
    const { result, rerender } = render()

    navigate('/objects?page=5')
    rerender({ key: undefined })

    expect(result.current.query.page).toBe(5)
  })

  it('does not jump back while an earlier write is still being reported', () => {
    const { result, rerender } = render()

    act(() => result.current.setPage(3))
    act(() => result.current.setPage(4))
    reported = '?page=3'
    rerender({ key: undefined })

    expect(result.current.query.page).toBe(4)

    report()
    rerender({ key: undefined })
    expect(result.current.query.page).toBe(4)
  })
})

describe('useEntityListQuery without the option', () => {
  it('leaves the URL alone', () => {
    navigate('/objects?page=3')
    const { result } = renderHook(() => useEntityListQuery())

    act(() => result.current.setPage(2))

    expect(result.current.query.page).toBe(2)
    expect(window.location.search).toBe('?page=3')
  })
})
