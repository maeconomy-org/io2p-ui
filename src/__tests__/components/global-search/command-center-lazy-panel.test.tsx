import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const chunk = vi.hoisted(() => {
  let arrive = () => {}
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve
  })
  return { arrive: () => arrive(), arrived, requested: vi.fn() }
})
vi.mock('@/components/global-search/filter-panel', async () => {
  chunk.requested()
  await chunk.arrived
  return { FilterPanel: () => <div data-testid="filter-panel" /> }
})
vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ userId: 'u1' }),
}))
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useFormatter: () => ({ dateTime: String }),
  useTranslations: () => (key: string) => key,
}))
vi.mock('@/hooks/api/entities', () => ({
  useObjects: () => ({ useGet: () => ({ data: undefined, isError: false }) }),
}))
vi.mock('@/hooks/api/leaves', () => ({ useUnits: () => ({ data: [] }) }))
vi.mock('@/hooks/ui/use-saved-searches', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSavedSearches: () => ({
    ready: true,
    saved: [],
    unreadable: [],
    save: vi.fn(),
    remove: vi.fn(),
    pending: false,
  }),
}))

import { CommandCenter } from '@/components/global-search/command-center'

describe('the filter panel is loaded with the dialog', () => {
  it('asks for it when the dialog opens, searches without it, and shows it when it arrives', async () => {
    const onSearch = vi.fn()
    const user = userEvent.setup()
    const { rerender } = render(<CommandCenter onSearch={onSearch} />)
    expect(chunk.requested).not.toHaveBeenCalled()

    rerender(<CommandCenter open onSearch={onSearch} />)
    await vi.waitFor(() => expect(chunk.requested).toHaveBeenCalled())

    await user.click(screen.getByTestId('add-filter'))
    expect(screen.queryByTestId('filter-panel')).toBeNull()
    await user.type(screen.getByTestId('command-center-input'), 'beton{Enter}')
    expect(onSearch).toHaveBeenCalledTimes(1)

    chunk.arrive()
    expect(await screen.findByTestId('filter-panel')).toBeInTheDocument()
  })
})
