import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'

const preview = vi.hoisted(() => ({
  data: undefined as unknown,
  isFetching: false,
  bodies: [] as unknown[],
}))

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useFormatter: () => ({
    number: (n: number) => String(n),
    list: (items: string[]) => items.join(', '),
  }),
}))

vi.mock('@/hooks/api/leaves', () => ({
  useFormulas: () => ({
    usePreview: (body: unknown) => {
      if (body !== undefined) preview.bodies.push(body)
      return { data: preview.data, isFetching: preview.isFetching }
    },
  }),
}))

import { FormulaTryOut } from '@/app/formulas/components/formula-try-out'

const settle = () => act(() => vi.advanceTimersByTimeAsync(500))
const lastBody = () => preview.bodies.at(-1)

beforeEach(() => {
  vi.useFakeTimers()
  preview.data = undefined
  preview.isFetching = false
  preview.bodies = []
})
afterEach(() => vi.useRealTimers())

describe('FormulaTryOut', () => {
  it('shows nothing and asks nothing for an expression that does not parse', async () => {
    render(<FormulaTryOut expression="a +" unit="" />)
    await settle()

    expect(screen.queryByTestId('formula-try-out')).toBeNull()
    expect(preview.bodies).toEqual([])
  })

  it('shows nothing for an empty expression', async () => {
    render(<FormulaTryOut expression="  " unit="" />)
    await settle()

    expect(screen.queryByTestId('formula-try-out')).toBeNull()
  })

  it('offers one sample field per variable and asks with a sample of 1 each', async () => {
    render(<FormulaTryOut expression="a * b" unit="t" />)
    await settle()

    expect(screen.getByTestId('formula-try-a')).toHaveValue('1')
    expect(screen.getByTestId('formula-try-b')).toHaveValue('1')
    expect(lastBody()).toEqual({
      expression: 'a * b',
      unit: 't',
      args: [
        { var: 'a', num: 1 },
        { var: 'b', num: 1 },
      ],
    })
  })

  it('leaves the unit out when none is declared', async () => {
    render(<FormulaTryOut expression="a" unit="" />)
    await settle()

    expect(lastBody()).toEqual({
      expression: 'a',
      args: [{ var: 'a', num: 1 }],
    })
  })

  it('asks again with the sample the user typed', async () => {
    render(<FormulaTryOut expression="a * 2" unit="" />)
    fireEvent.change(screen.getByTestId('formula-try-a'), {
      target: { value: '2,5' },
    })
    await settle()

    expect(lastBody()).toEqual({
      expression: 'a * 2',
      args: [{ var: 'a', num: 2.5 }],
    })
  })

  it('asks nothing while a sample is not a number, and says so', async () => {
    render(<FormulaTryOut expression="a * 2" unit="" />)
    await settle()
    const distinct = () =>
      new Set(preview.bodies.map((b) => JSON.stringify(b))).size
    const before = distinct()
    fireEvent.change(screen.getByTestId('formula-try-a'), {
      target: { value: 'x' },
    })
    await settle()

    expect(distinct()).toBe(before)
    expect(screen.getByText('formulas.tryOut.needNumbers')).toBeInTheDocument()
    expect(screen.getByTestId('formula-try-a')).toHaveAttribute(
      'aria-invalid',
      'true'
    )
  })

  it('shows the result the node worked out, without working it out itself', async () => {
    preview.data = { num: 6, data: '6 t', unit: 't', warnings: [] }
    render(<FormulaTryOut expression="a * 6" unit="t" />)
    await settle()

    expect(screen.getByTestId('formula-try-result')).toHaveTextContent('6 t')
  })

  it('shows the node refusal as a sentence', async () => {
    preview.data = {
      error: { code: 'div-by-zero', detail: 'x' },
      warnings: [],
    }
    render(<FormulaTryOut expression="1 / a" unit="" />)
    await settle()

    expect(screen.getByTestId('formula-try-error')).toHaveTextContent(
      'objects.properties.calcError.div-by-zero'
    )
    expect(screen.queryByTestId('formula-try-result')).toBeNull()
  })

  it('shows each warning of the node', async () => {
    preview.data = {
      num: 1,
      data: '1',
      warnings: [{ code: 'declare-unit', detail: 'declare a unit' }],
    }
    render(<FormulaTryOut expression="a" unit="" />)
    await settle()

    expect(
      screen.getByTestId('formula-warning-declare-unit')
    ).toBeInTheDocument()
  })

  it('keeps the "Why?" button out of the live region and reads the line there as text', async () => {
    preview.data = {
      num: 1000,
      data: '1000 t',
      warnings: [
        { code: 'hand-conversion', literal: 1000, unit: 't', detail: 'x' },
      ],
    }
    render(<FormulaTryOut expression="a * 1000" unit="t" />)
    await settle()

    const region = screen.getByRole('status')
    expect(within(region).queryByRole('button')).toBeNull()
    const line = screen.getByTestId('formula-warning-hand-conversion')
    expect(region).toHaveTextContent(
      line.querySelector('[id]')?.textContent ?? 'missing'
    )
    expect(
      within(line).getByRole('button', { name: /why/i })
    ).toBeInTheDocument()
  })

  it('works for a formula with no variables', async () => {
    render(<FormulaTryOut expression="2 * 3" unit="" />)
    await settle()

    expect(lastBody()).toEqual({ expression: '2 * 3', args: [] })
  })
})
