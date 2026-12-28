import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, renderHook, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'

import type { EntityDraft } from '@/lib/entity'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useLocale: () => 'en',
  useFormatter: () => ({
    number: (n: number) => String(n),
    list: (items: string[]) => items.join(', '),
  }),
}))

vi.mock('@/hooks/ui/use-preference', () => ({
  useFlagPreference: () => [true, () => {}, true],
  usePreference: () => ['detailed', vi.fn()],
}))

vi.mock('@/hooks/api/leaves', () => ({
  useCountKeys: () => new Set<string>(),
  useFormulas: () => ({
    useList: () => ({ data: { data: [] } }),
    useGet: () => ({ data: undefined }),
    usePreview: () => ({ data: undefined }),
  }),
  useConstants: () => ({
    useList: () => ({ data: { data: [] } }),
    useByIds: () => new Map(),
  }),
}))

vi.mock('@/lib/io2p', () => ({ useIomClient: () => ({}) }))
vi.mock('@/contexts/query-context', () => ({
  useAppConfig: () => ({ maxAttachmentSizeMB: 1024 }),
}))

// The trace display is not under test.
vi.mock('@/components/entity-sheet/fields/value-provenance', async (orig) => ({
  ...(await orig<
    typeof import('@/components/entity-sheet/fields/value-provenance')
  >()),
  ValueProvenanceDisplay: () => <div data-testid="provenance" />,
}))

import { PropertyFields } from '@/components/entity-sheet/fields'

const provenance = {
  formulaId: 'f-1',
  args: [
    { var: 'a', source: { kind: 'property', valueId: 'v-in' } },
    { var: 'b', source: { kind: 'constant', constantId: 'c-1' } },
  ],
}

function renderSaved(inputText: string) {
  const { result } = renderHook(() =>
    useForm<EntityDraft>({
      defaultValues: {
        name: 'Wall',
        description: null,
        address: null,
        parentIds: [],
        properties: [
          {
            key: 'mass',
            label: 'Mass',
            values: [{ id: 'v-in', data: inputText }],
          },
          {
            key: 'double',
            label: 'Double',
            values: [{ id: 'v-out', data: '4' }],
          },
        ],
      },
    })
  )
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PropertyFields
        form={result.current}
        editing
        derivedValues={new Map([['v-out', provenance]]) as never}
      />
    </QueryClientProvider>
  )
}

describe('a saved formula whose input was edited to text', () => {
  const open = () => fireEvent.click(screen.getByTestId('property-toggle-1'))

  it('warns before the formula is opened for editing', () => {
    renderSaved('heavy')
    open()

    expect(screen.getByTestId('formula-input-not-number')).toHaveTextContent(
      '"quantity":"Mass"'
    )
  })

  it('marks the closed property too', () => {
    renderSaved('heavy')

    expect(screen.getByTestId('property-input-warning-1')).toBeInTheDocument()
    expect(screen.queryByTestId('property-input-warning-0')).toBeNull()
  })

  it('says nothing while the input is a number', () => {
    renderSaved('2')
    open()

    expect(screen.queryByTestId('formula-input-not-number')).toBeNull()
    expect(screen.queryByTestId('property-input-warning-1')).toBeNull()
  })

  it.each([',5', '-,5', '\u22125', '1,5', '.5', '10 t'])(
    'does not call %j text',
    (value) => {
      renderSaved(value)
      open()

      expect(screen.queryByTestId('formula-input-not-number')).toBeNull()
    }
  )
})
