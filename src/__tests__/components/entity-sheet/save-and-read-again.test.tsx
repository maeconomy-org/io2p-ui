/** A form and the read that fills it, together: only the node is not real here. */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { PreconditionFailedError } from 'io2p-client'

const node = vi.hoisted(() => {
  const resource = () => ({ get: vi.fn(), update: vi.fn() })
  return { objects: resource(), processes: resource() }
})

vi.mock('@/lib/io2p', () => ({ useIomClient: () => node }))
vi.mock('@/contexts/upload-queue-context', () => ({
  useOptionalUploadQueue: () => null,
}))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { useEntityForm } from '@/components/entity-sheet/hooks/use-entity-form'
import { useProcessForm } from '@/components/entity-sheet/hooks/use-process-form'
import { useObjects, useProcesses } from '@/hooks/api/entities'

const flow = (id: string) => [{ id, ref: 'obj-1', properties: [] }]
const answer = (currentVersion: number, name: string) => ({
  id: 'id-1',
  name,
  currentVersion,
  properties: [],
  parents: [],
  inputs: flow('in-1'),
  outputs: flow('out-1'),
})

function useObjectSheet() {
  const { data, dataUpdatedAt } = useObjects().useGet('id-1')
  return useEntityForm(data, { readAt: dataUpdatedAt })
}
function useProcessSheet() {
  const { data, dataUpdatedAt } = useProcesses().useGet('id-1')
  return useProcessForm(data, { readAt: dataUpdatedAt })
}
type Sheet = { current: ReturnType<typeof useObjectSheet> }

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
}

const nameIn = (sheet: Sheet) => sheet.current.form.getValues('name')
const type = (sheet: Sheet, name: string) =>
  act(() => sheet.current.form.setValue('name', name, { shouldDirty: true }))
const save = (sheet: Sheet) =>
  act(async () => {
    await sheet.current.submit()
  })

describe.each([
  ['object', node.objects, useObjectSheet],
  [
    'process',
    node.processes,
    useProcessSheet as unknown as typeof useObjectSheet,
  ],
] as const)('a save of the %s form', (_kind, resource, useSheet) => {
  beforeEach(() => {
    vi.resetAllMocks()
    resource.get.mockResolvedValueOnce(answer(3, 'Wall'))
  })

  async function open(): Promise<Sheet> {
    const { result } = renderHook(useSheet, { wrapper })
    await waitFor(() => expect(nameIn(result)).toBe('Wall'))
    return result
  }

  it('can be done again on the new version after a conflict', async () => {
    resource.update.mockRejectedValueOnce(
      new PreconditionFailedError({
        type: 'about:blank',
        title: 'Precondition Failed',
        status: 412,
      })
    )
    resource.get.mockResolvedValue(answer(4, 'Theirs'))
    const sheet = await open()
    type(sheet, 'My edit')
    await save(sheet)
    await waitFor(() => expect(resource.get).toHaveBeenCalledTimes(2))
    expect(nameIn(sheet)).toBe('My edit')

    act(() => sheet.current.form.reset())
    await waitFor(() => expect(nameIn(sheet)).toBe('Theirs'))

    type(sheet, 'My edit')
    await save(sheet)
    expect(resource.update).toHaveBeenLastCalledWith(
      'id-1',
      { name: 'My edit' },
      { ifMatch: 4 }
    )
  })
})
