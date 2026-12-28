import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, renderHook, screen } from '@testing-library/react'
import { useForm } from 'react-hook-form'

import type { EntityDraft } from '@/lib/entity'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useLocale: () => 'en',
}))

// The read view is not under test: only what it is handed.
vi.mock('@/components/entity-sheet/fields/property-read-view', () => ({
  PropertyReadView: ({
    properties,
    visible,
  }: {
    properties: Array<{ key: string }>
    visible?: ReadonlySet<{ key: string }>
  }) => (
    <div>
      <ul data-testid="shown">
        {properties
          .filter((p) => !visible || visible.has(p))
          .map((p) => (
            <li key={p.key}>{p.key}</li>
          ))}
      </ul>
      <p data-testid="all">{properties.length}</p>
    </div>
  ),
}))

import { PropertyFields } from '@/components/entity-sheet/fields/property-fields'
import { PropertyFind } from '@/components/entity-sheet/fields/property-find-box'

const properties: EntityDraft['properties'] = [
  { key: 'weight', label: 'Weight', values: [{ data: '10 t' }] },
  { key: 'supplier', label: 'Supplier', values: [{ data: 'Van der Berg' }] },
]

function renderFields(find?: string) {
  const { result } = renderHook(() =>
    useForm<EntityDraft>({
      defaultValues: {
        name: 'Shelf',
        description: null,
        address: null,
        parentIds: [],
        properties,
      },
    })
  )
  return render(
    <PropertyFields
      form={result.current}
      editing={false}
      derivedValues={new Map()}
      find={find}
    />
  )
}

describe('PropertyFields read view with a find text', () => {
  it('shows every property without one', () => {
    renderFields()
    expect(screen.getByTestId('shown').textContent).toBe('weightsupplier')
  })

  it('shows only the properties that match', () => {
    renderFields('berg')
    expect(screen.getByTestId('shown').textContent).toBe('supplier')
  })

  it('hands the read view every property, so totals and formula inputs still read them all', () => {
    renderFields('berg')
    expect(screen.getByTestId('all').textContent).toBe('2')
  })

  it('shows nothing, not an empty-state, when nothing matches', () => {
    renderFields('zzz')
    expect(screen.queryByTestId('shown')).toBeNull()
  })
})

describe('PropertyFind', () => {
  const ui = (value: string, shown: number, total = 5) => (
    <PropertyFind
      value={value}
      onChange={vi.fn()}
      shown={shown}
      total={total}
    />
  )

  it('has a label a screen reader can find', () => {
    render(ui('', 5))
    expect(screen.getByLabelText('objects.find.label')).toBeInTheDocument()
  })

  it('reports the typed text', () => {
    const onChange = vi.fn()
    render(<PropertyFind value="" onChange={onChange} shown={5} total={5} />)

    fireEvent.change(screen.getByLabelText('objects.find.label'), {
      target: { value: 'berg' },
    })

    expect(onChange).toHaveBeenCalledWith('berg')
  })

  it('says how many properties match, and says so when none do', () => {
    const { rerender } = render(ui('berg', 2))
    expect(screen.getByRole('status')).toHaveTextContent(
      'objects.find.count:{"shown":2,"total":5}'
    )

    rerender(ui('berg', 0))
    expect(screen.getByRole('status')).toHaveTextContent('objects.find.none')
  })

  it('says nothing while nothing is typed', () => {
    render(ui('', 5))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})
