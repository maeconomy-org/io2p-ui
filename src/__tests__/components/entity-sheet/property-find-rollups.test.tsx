import { describe, it, expect, vi } from 'vitest'
import { render, renderHook, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import type { EntityRollupEntry } from 'io2p-client'

import { PropertyFields } from '@/components/entity-sheet/fields'
import type { EntityDraft } from '@/lib/entity'

vi.mock('@/lib/io2p', () => ({
  useIomClient: () => ({ files: { get: vi.fn(), preview: vi.fn() } }),
}))
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useLocale: () => 'en',
  useFormatter: () => ({ number: (n: number) => String(n) }),
}))
vi.mock('@/hooks/ui/use-preference', () => ({
  usePreference: () => ['detailed', vi.fn()],
}))
vi.mock('@/contexts/query-context', () => ({
  useAppConfig: () => ({ maxAttachmentSizeMB: 1024 }),
}))

const massEntry = (over: Partial<EntityRollupEntry>): EntityRollupEntry =>
  ({
    ruleId: 'rule-mass',
    propertyKey: 'mass',
    buckets: [
      {
        dimension: 'mass',
        unit: 'kg',
        num: 2400,
        contributorCount: 1,
        unitCount: 1,
      },
    ],
    skippedCount: 0,
    stale: false,
    computedAt: 1,
    ...over,
  }) as EntityRollupEntry

function renderObject(find: string, entry: EntityRollupEntry) {
  const { result } = renderHook(() =>
    useForm<EntityDraft>({
      defaultValues: {
        name: 'Wall',
        description: null,
        address: null,
        parentIds: [],
        properties: [
          {
            id: 'p1',
            key: 'mass',
            label: 'Mass',
            values: [{ id: 'v1', data: '2400 kg', num: 2400, unit: 'kg' }],
          },
          {
            id: 'p2',
            key: 'supplier',
            label: 'Supplier',
            values: [{ id: 'v2', data: 'Van der Berg' }],
          },
        ],
      },
    })
  )
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PropertyFields
        form={result.current}
        editing={false}
        derivedValues={new Map()}
        rollups={new Map([[entry.ruleId, entry]])}
        find={find}
      />
    </QueryClientProvider>
  )
}

describe('the find box and the subtree totals', () => {
  it('does not make a total card appear for a leaf', () => {
    const leaf = massEntry({ descendantCount: 0 })

    renderObject('', leaf)
    expect(screen.queryByTestId('rollup-card')).toBeNull()
  })

  it('does not make the card of a hidden leaf property appear', () => {
    renderObject('berg', massEntry({ descendantCount: 0 }))

    expect(screen.queryByTestId('rollup-card')).toBeNull()
    expect(screen.getByText('Supplier')).toBeInTheDocument()
  })

  it('shows the total of an object with children when nothing is searched', () => {
    const withChildren = massEntry({
      descendantCount: 3,
      buckets: [
        {
          dimension: 'mass',
          unit: 'kg',
          num: 9600,
          contributorCount: 4,
          unitCount: 4,
        },
      ],
    })

    renderObject('', withChildren)
    expect(screen.getByTestId('rollup-card')).toBeInTheDocument()
  })

  it('keeps the total, with its own and below split, of a property that matches', () => {
    const withChildren = massEntry({
      descendantCount: 3,
      buckets: [
        {
          dimension: 'mass',
          unit: 'kg',
          num: 9600,
          contributorCount: 4,
          unitCount: 4,
        },
      ],
    })

    renderObject('mass', withChildren)
    expect(screen.getByTestId('rollup-card')).toBeInTheDocument()
  })

  it('hides that total while another property is searched', () => {
    const withChildren = massEntry({
      descendantCount: 3,
      buckets: [
        {
          dimension: 'mass',
          unit: 'kg',
          num: 9600,
          contributorCount: 4,
          unitCount: 4,
        },
      ],
    })

    renderObject('berg', withChildren)
    expect(screen.queryByTestId('rollup-card')).toBeNull()
  })
})
