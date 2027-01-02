import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const chunk = vi.hoisted(() => ({ broken: true }))
const logged = vi.hoisted(() => vi.fn())
vi.mock('@/components/global-search/filter-panel', () => ({
  get FilterPanel() {
    if (chunk.broken) throw new Error('ChunkLoadError')
    return () => <div data-testid="filter-panel" />
  },
}))
vi.mock('@/lib/observability/logger', () => ({
  logger: { error: logged, warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))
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

let CommandCenter: typeof import('@/components/global-search/command-center').CommandCenter

describe('the filter panel cannot be loaded', () => {
  beforeEach(async () => {
    // A panel that one test loads stays loaded in the module.
    vi.resetModules()
    ;({ CommandCenter } =
      await import('@/components/global-search/command-center'))
    chunk.broken = true
    logged.mockClear()
    // React prints every error that a boundary catches.
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('keeps the page and the typed search, says so and logs the error', async () => {
    const onSearch = vi.fn()
    const user = userEvent.setup()
    render(
      <>
        <input aria-label="other form" defaultValue="unsaved" />
        <CommandCenter open onSearch={onSearch} />
      </>
    )
    await user.type(screen.getByTestId('command-center-input'), 'beton')
    await user.click(screen.getByTestId('add-filter'))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'filterPanel.loadFailed'
    )
    expect(screen.getByLabelText('other form')).toHaveValue('unsaved')
    expect(logged).toHaveBeenCalledWith(expect.any(String), {
      err: expect.any(Error),
    })

    await user.type(screen.getByTestId('command-center-input'), '{Enter}')
    expect(onSearch).toHaveBeenCalledTimes(1)
  })

  it('loads the panel again with the retry button, from the keyboard', async () => {
    const user = userEvent.setup()
    render(<CommandCenter open />)
    await user.click(screen.getByTestId('add-filter'))
    const retry = await screen.findByRole('button', { name: 'common.retry' })

    retry.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    chunk.broken = false
    screen.getByRole('button', { name: 'common.retry' }).focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByTestId('filter-panel')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByTestId('add-filter')).toHaveFocus()
  })

  it('tries again when the panel is closed and opened', async () => {
    const user = userEvent.setup()
    render(<CommandCenter open />)
    await user.click(screen.getByTestId('add-filter'))
    await screen.findByRole('alert')

    chunk.broken = false
    await user.click(screen.getByTestId('add-filter'))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByTestId('add-filter'))
    expect(await screen.findByTestId('filter-panel')).toBeInTheDocument()
  })
})
