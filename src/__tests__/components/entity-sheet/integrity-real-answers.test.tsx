/**
 * The sheets and the SDK's verify code over answers captured from io2p-core: a detail read and
 * the proof of the same version, for an object (files, a cover, deleted items, three formulas) and
 * a process. A field that core adds or changes must be captured here again.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import type { ReactElement } from 'react'
import type { ObjectDTO, ProcessDTO } from 'io2p-client'

import captured from '@/__tests__/components/integrity/fixtures/core-answers.json'
import { shownDifferences } from '@/components/integrity/compare-shown'
import en from '@/messages/en.json'

const node = vi.hoisted(() => ({
  objects: { get: vi.fn(), proof: vi.fn() } as Record<string, unknown>,
  processes: { get: vi.fn(), proof: vi.fn() } as Record<string, unknown>,
}))
vi.mock('@/lib/io2p', () => {
  const waiting = (known: Record<string, unknown> = {}) =>
    new Proxy(known, {
      get: (target, key: string) =>
        target[key] ?? (() => new Promise(() => {})),
    })
  const client = new Proxy(
    {
      objects: waiting(node.objects),
      processes: waiting(node.processes),
    } as Record<string, unknown>,
    { get: (target, key: string) => target[key] ?? waiting() }
  )
  return { useIomClient: () => client }
})
vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ userId: 'user-1' }),
}))
vi.mock('@/contexts/query-context', () => ({
  useAppConfig: () => ({ maxAttachmentSizeMB: 1024 }),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/objects',
}))

import { EntitySheet } from '@/components/entity-sheet/entity-sheet'
import { ProcessSheet } from '@/components/entity-sheet/process-sheet'

const objectSheet = (
  <EntitySheet
    open
    onOpenChange={vi.fn()}
    entityId={captured.object.detail.id}
  />
)
const processSheet = (
  <ProcessSheet
    open
    onOpenChange={vi.fn()}
    processId={captured.process.detail.id}
  />
)

function open(sheet: ReactElement) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {sheet}
      </NextIntlClientProvider>
    </QueryClientProvider>
  )
}

/** The captured answer with one part of it changed by the node. */
function altered<T>(detail: T, change: (detail: T) => void): T {
  const copy = structuredClone(detail)
  change(copy)
  return copy
}

const verify = () => fireEvent.click(screen.getByTestId('integrity-verify'))
const badge = () => screen.getByTestId('integrity-badge')

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

describe('real answers of the node', () => {
  it.each(['object', 'process'] as const)(
    'hold the same data in the %s and in its proof',
    (kind) => {
      const { detail, proof } = captured[kind]
      expect(
        shownDifferences(
          detail as unknown as ObjectDTO | ProcessDTO,
          proof.view
        )
      ).toEqual([])
    }
  )

  it.each([
    {
      name: 'a typed value of an object',
      kind: 'object' as const,
      answers: node.objects,
      sheet: objectSheet,
      lie: altered(captured.object.detail, (d) => {
        d.properties[0].values[1].data = '900 kg'
      }),
      drawnFalse: /^2 t.*900 kg/,
      drawnTrue: /^2 t.*500 kg/,
    },
    {
      name: 'the number of a formula result',
      kind: 'object' as const,
      answers: node.objects,
      sheet: objectSheet,
      lie: altered(captured.object.detail, (d) => {
        Object.assign(d.properties[1].values[0], { num: 5 })
      }),
      drawnFalse: '5 kg',
      drawnTrue: '2,500 kg',
    },
    {
      name: 'a typed value of a process',
      kind: 'process' as const,
      answers: node.processes,
      sheet: processSheet,
      lie: altered(captured.process.detail, (d) => {
        d.properties[0].values[0].data = '9 kW'
      }),
      drawnFalse: '9 kW',
      drawnTrue: '3 kW',
    },
  ])(
    'are verified only while the true data is drawn: $name',
    async ({ kind, answers, sheet, lie, drawnFalse, drawnTrue }) => {
      const { detail, proof } = captured[kind]
      vi.mocked(answers.get as () => Promise<unknown>)
        .mockResolvedValueOnce(lie)
        .mockResolvedValue(detail)
      vi.mocked(answers.proof as () => Promise<unknown>).mockResolvedValue(
        proof
      )
      open(sheet)

      expect(await screen.findByText(drawnFalse)).toBeInTheDocument()
      fireEvent.click(badge())
      verify()
      expect(await screen.findByTestId('integrity-result')).toHaveTextContent(
        'Do not trust it. Different: properties.'
      )

      fireEvent.click(screen.getByTestId('integrity-reload'))
      expect(await screen.findByText(drawnTrue)).toBeInTheDocument()
      expect(screen.queryByText(drawnFalse)).not.toBeInTheDocument()
      expect(badge()).not.toHaveTextContent('Verified')

      verify()
      await waitFor(() => expect(badge()).toHaveTextContent('Verified'))
    }
  )
})
