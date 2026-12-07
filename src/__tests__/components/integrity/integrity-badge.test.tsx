import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

import { IntegrityBadge } from '@/components/integrity/integrity-badge'
import type { IntegrityCheck } from '@/components/integrity/verify-integrity'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}))

const mutate = vi.fn()
const hook = {
  mutate,
  isPending: false,
  isError: false,
  data: undefined as IntegrityCheck | undefined,
}
const useVerifyIntegrity = vi.fn((..._args: unknown[]) => hook)
vi.mock('@/hooks/api/integrity', () => ({
  useVerifyIntegrity: (...args: unknown[]) => useVerifyIntegrity(...args),
}))

function open(
  integrity: React.ComponentProps<typeof IntegrityBadge>['integrity']
) {
  render(<IntegrityBadge kind="object" id="obj-1" integrity={integrity} />)
  fireEvent.click(screen.getByTestId('integrity-badge'))
}

describe('IntegrityBadge', () => {
  beforeEach(() => {
    Object.assign(hook, { isPending: false, isError: false, data: undefined })
    mutate.mockReset()
    useVerifyIntegrity.mockClear()
  })

  it.each(['pending', 'sealed', 'checkpointed'] as const)(
    'shows the %s status',
    (status) => {
      render(<IntegrityBadge kind="object" id="obj-1" integrity={{ status }} />)
      expect(screen.getByTestId('integrity-badge')).toHaveTextContent(
        `status.${status}`
      )
    }
  )

  it('offers Verify only for a checkpointed version', () => {
    open({ status: 'sealed', proven: { version: 2, checkpoint: 4 } })
    expect(screen.getByText('explain.sealed')).toBeInTheDocument()
    expect(
      screen.getByText('proven:{"version":2,"checkpoint":4}')
    ).toBeInTheDocument()
    expect(screen.queryByTestId('integrity-verify')).not.toBeInTheDocument()
    expect(useVerifyIntegrity).not.toHaveBeenCalled()
  })

  it('runs the check for this entity on Verify', () => {
    open({ status: 'checkpointed', proven: { version: 3, checkpoint: 5 } })
    fireEvent.click(screen.getByTestId('integrity-verify'))
    expect(useVerifyIntegrity).toHaveBeenCalledWith('object', 'obj-1')
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it.each([
    [
      { outcome: 'verified', checkpoint: { n: 5 }, firstUse: true },
      'result.pinned:{"checkpoint":5}',
    ],
    [
      { outcome: 'verified', checkpoint: { n: 5 }, firstUse: false },
      'result.verified:{"checkpoint":5}',
    ],
    [
      { outcome: 'state-pending', checkpoint: { n: 5 } },
      'result.statePending:{"checkpoint":5}',
    ],
    [{ outcome: 'not-checkpointed' }, 'result.notCheckpointed'],
    [
      { outcome: 'failed', reason: 'proof-mismatch' },
      'result.failed:{"reason":"proof-mismatch"}',
    ],
  ])('shows the result %j', (data, text) => {
    hook.data = data as IntegrityCheck
    open({ status: 'checkpointed' })
    expect(screen.getByTestId('integrity-result')).toHaveTextContent(text)
  })

  it('shows a load error', () => {
    hook.isError = true
    open({ status: 'checkpointed' })
    expect(screen.getByTestId('integrity-result')).toHaveTextContent(
      'result.error'
    )
  })
})
